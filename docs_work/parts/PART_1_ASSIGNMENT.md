# Part 1: Understanding the Assignment

> Requirements analysis. Section 13 lists the ambiguities and how each was settled.

## 0. One-paragraph version

A truck driver gives origin, destination, departure time, and load weight. The app gets three candidate routes, walks along each one, and asks: "When my truck reaches this spot, what will the weather be, and is that safe for this load?" Each spot gets a risk level. Levels are rolled up into per-route statistics, and routes are ranked by a fixed priority order. The map shows everything, plus a heatmap with a 0–48 hour forecast slider.

Core idea: **weather is a function of place AND time.** The truck is at a different place at every moment, so we ask for the weather at mile N at the time the truck gets there.

---

## 1. Inputs: origin/destination, departure time, load weight

- **Meaning:** Free-text places become coordinates (*geocoding*). Departure time anchors every ETA. Load weight feeds the risk rules.
- **Why:** Departure time and load weight make this truck-specific and time-specific.
- **Behind the scenes:** Geocoding → `(lat, lon)`. Departure time needs an explicit timezone (user thinks in origin-local time; forecasts are UTC; routes can cross zones). Weight is pounds.
- **Concepts:** Geocoding, UTC vs local time, input validation (past dates, absurd weights, unresolvable addresses).

## 2. "Generate 3 route options using a routing API"

- Routing APIs return paths; many support *alternatives*.
- **We may not get 3** (short trips, sparse networks). Handle gracefully.
- **Alternatives may be near-duplicates** (95% shared path).
- We need from each route: geometry, total distance/duration, ideally per-segment durations.
- Truck routing differs from car routing (low bridges, weight limits). Not every provider/free tier offers a truck profile. To be verified in Part 2.

## 3. Route geometry and coordinates

- **Coordinates:** lat (−90..90), lon (−180..180).
- **Route geometry / polyline:** ordered list of coordinates; thousands of tiny straight segments.
- **GeoJSON:** `LineString` coordinates are **`[longitude, latitude]`** (lon first!). Mixing this up puts routes in the ocean.
- **Encoded polylines:** compressed string form (e.g. Google polyline algorithm); decode before use.
- **Distance:** Earth is a sphere; use the **haversine formula** (great-circle distance).

## 4. Checkpoints every 10 / 25 / 50 miles

- **Why:** can't query weather for every point; sample at intervals. Trade-off between resolution and API cost/latency.
- **How:**
  1. Walk the polyline summing haversine distance → cumulative distance per vertex.
  2. For targets 0, N, 2N… find the two bracketing vertices.
  3. Linearly interpolate to land exactly on the target.
  4. Always include origin and destination (last interval is usually shorter).
- *Example:* vertices at 23.8 mi and 26.1 mi, target 25 → fraction (25−23.8)/(26.1−23.8) ≈ 0.52.
- **Caveat:** polyline-computed distance ≠ routing API's reported distance (small drift).

## 5. ETA at each checkpoint

```
ETA(checkpoint) = departure_time + travel_time_to_that_point
```

- Why it matters: a storm at mile 300 at 3 PM is irrelevant if the truck passes at 9 AM.
- Simple approach: scale total duration proportionally to distance. Better: use per-step durations from the routing API, interpolate within the segment.
- **Limitations:** no traffic, no hours-of-service rest breaks, no speed limiters. Far-end ETAs on long trips are very uncertain.

## 6. Weather sampling; forecast vs current

- For each `(checkpoint location, ETA)`, fetch the forecast for that place at the hour nearest the ETA.
- *Current weather* is useless for future departures. *Forecast* = hourly time series per location.
- Needed variables: wind (mph), rain (in/hr), snow (in/hr). Providers often return metric or water-equivalent values → unit conversion is a bug source.
- Forecast horizon is limited; reliability decays with lead time.
- Many checkpoints × 3 routes = hundreds of locations → rate limits matter.

## 7. Risk classification

Levels: **Low (0) < Moderate (1) < High (2) < Severe (3) < No Travel (4)**

| Condition | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind (mph) | <25 | 25–34 | 35–44 | 45–54 | ≥55 |
| Rain (in/hr) | <0.10 | 0.10–0.25 | 0.25–0.50 | 0.50–1.00 | >1.00 |
| Snow (in/hr) | <0.5 | 0.5–1.0 | 1.0–2.0 | 2.0–3.0 | >3.0 |

Classify each hazard independently, take the **maximum**. Hazards don't average out.

## 8. Load rules

- Wind ≥ 55 mph → No Travel, any load.
- Wind 45–54 mph AND load > 30,000 lb → No Travel.
- Wind 35–44 mph AND load > 40,000 lb → Severe.

Rules apply to **wind only** and can only **raise** a level.

*Example:* wind 40 mph, rain 0.12, snow 0 → wind High, rain Moderate, snow Low. Load 35,000 → **High**. Load 45,000 → **Severe**.

*Note:* in reality, light/empty trailers are more vulnerable to crosswind overturning; the spec goes the other way. We implement the spec and document this simplification.

## 9. Route-level metrics

Each checkpoint "owns" the stretch halfway to its neighbours.

100-mile route, 25-mile spacing:

| Checkpoint (mi) | 0 | 25 | 50 | 75 | 100 |
|---|---|---|---|---|---|
| Level | Low | Mod | High | Severe | Mod |
| Miles owned | 12.5 | 25 | 25 | 25 | 12.5 |

- Severe miles = 25; High miles = 25
- Mile-weighted average risk = (0×12.5 + 1×37.5 + 2×25 + 3×25) / 100 = **1.625**

## 10. Recommendation: lexicographic ranking

Compare tuples, lowest wins:

```
key = (severe_miles, high_miles, avg_risk, travel_time)
```

| Route | Severe mi | High mi | Avg | Time |
|---|---|---|---|---|
| A | 0 | 30 | 1.2 | 6 h |
| B | 0 | 25 | 1.5 | 7 h |
| C | 10 | 0 | 0.5 | 4 h |

Winner: **B**. Trade-off: tiny differences dominate; criteria 3 and 4 rarely fire with float miles. Conflicts mildly with "balancing risk and travel time".

## 11. Heatmap and 0–48 h slider

- **Checkpoint markers:** discrete, evaluated at *that truck's ETA*.
- **Heatmap:** continuous intensity layer over the corridor, a *synchronized snapshot* at one forecast hour.
- **Slider:** selects forecast hour 0–48. One forecast request per location returns all hours, so scrubbing should be a local, instant operation with no new API calls.

## 12. How the pieces fit

```
user input → geocode → 3 routes (geometry + durations)
  → per route: checkpoints (distance) → ETAs (time)
  → forecast at (location, ETA) → classify each hazard → max → apply load rules
  → per-route metrics (severe mi, high mi, avg risk, time)
  → lexicographic sort → recommended route
  → frontend: routes, markers, summaries, + heatmap with forecast-hour slider
```

Business logic (checkpoints → ranking) is pure computation with no I/O: the most important part to unit-test.

## 13. Ambiguities and decisions

### A. Material ambiguities and how they were settled

| # | Question | Recommendation | Decision |
|---|---|---|---|
| 1 | "No Travel" in ranking (spec only lists Severe/High) | Add No Travel miles as criterion 0; flag unsafe routes | **Adopted:** No Travel miles are criterion 0; if even the best route has some, the UI says so |
| 2 | Interval 10/25/50: user-selectable or all three? | User dropdown, default 25 | **Adopted:** selectable, default 25 |
| 3 | Slider hour 0 = now or departure? | Hours from now; show clock time in label | **Changed during the build:** hour 0 is the departure hour, so the heatmap at hour 0 matches the first checkpoint's forecast; the label shows the clock time |
| 4 | "Balance risk and time" vs strict lexicographic | Strict lexicographic + small tolerance so time can break ties | **Adopted:** miles are compared in 1-mile buckets and average risk in 0.05 buckets |

### B. Minor (assumed; documented)

5. **Boundaries:** half-open intervals `[lower, upper)`; spec's strict ">" for rain/snow No Travel honoured (rain exactly 1.00 → Severe, snow exactly 3.0 → Severe).
6. **Wind:** sustained speed unless gust is easier from the API.
7. **Load thresholds:** strict ">" (exactly 30,000 lb not affected).
8. **Beyond forecast horizon:** mark checkpoint "unknown", never silently Low.
9. **Fewer than 3 routes:** show what we got, with a notice.
10. **Out of scope:** hours-of-service, traffic, truck restrictions. Documented as limitations.
