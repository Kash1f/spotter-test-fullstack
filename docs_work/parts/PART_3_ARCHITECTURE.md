# Part 3: Architecture, Risks and Structure

> The decisions in section 6 were accepted and are implemented. The build is described in `PART_4_DEVELOPMENT.md`.

## 1. Architecture at a glance

```
React (Vite, TS)  ──HTTPS/JSON──►  Django + DRF  ──►  Mapbox (geocode, directions)
  form, map, slider                 thin views            Open-Meteo (forecast)
  heatmap rendering                 services + pure domain
```

**No trip data is stored.** Every request computes a result from inputs and external APIs; there are no users and no saved trips. The only stored data is a request log (counts, timings and status codes, never addresses or places) in PostgreSQL, shown on a staff-only page (D58, D59). Weather responses and the rate-limit counters use Django's cache: in process memory by default, or a shared Redis cache when `REDIS_URL` is set (as in Docker).

### Frontend responsibilities
- Input form + validation (UX-level only; backend revalidates)
- Display: routes, checkpoints, risk colors, summaries, recommendation
- Heatmap and slider: **entirely client-side** once data is loaded
- Loading, error, and empty states

### Backend responsibilities
- Hide API tokens (the Mapbox token for routing stays server-side)
- Validate input (DRF serializers)
- Orchestrate: geocode → routes → checkpoints → ETAs → weather → risk → ranking
- All business rules live here, in pure functions

### Communication
- `GET  /api/geocode/?q=...` → place suggestions
- `POST /api/analyze/` → `{origin, destination, departure_time (ISO, with tz), load_lb, interval_miles}` → routes, checkpoints, metrics, recommendation, heatmap data
- `GET  /api/health/`

One main call returns everything needed to render, including all 49 hours of heatmap data, so the slider needs no further requests.

## 2. Backend layering (and why)

```
views.py          parse request, call service, return response  (no logic)
serializers.py    validate/shape input and output
services/
  trip_analyzer.py   orchestrates the pipeline (the only place that wires I/O + domain)
  factory.py         builds the real clients from settings (Phase 3)
  errors.py          our own error types (built in Phase 2)
  (also in trips/: api_errors.py error-to-HTTP mapping, throttles.py rate limits; Phase 3)
  clients/
    http.py          shared session, timeout, retry, token-safe errors (Phase 2)
    mapbox.py        geocode + directions, normalizes to our dataclasses
    open_meteo.py    batched forecast fetch + cache, normalizes to dataclasses
domain/  (PURE: no Django, no network)
  weather_lookup.py ETA -> nearest forecast hour (Phase 2)
  simplify.py   Douglas-Peucker line simplification for display geometry (Phase 3)
  geo.py        haversine, cumulative distance, interpolation
  checkpoints.py checkpoint generation (distance + ETA)
  risk.py       threshold tables, load rules, max-of-hazards
  metrics.py    mile-weighted severe/high/avg
  ranking.py    lexicographic recommendation
  models.py     dataclasses (DTOs): Route, Place, Checkpoint, WeatherSample, CheckpointRisk, RouteMetrics
```

**Why this split:** the core business logic lives in `domain/`. Pure functions are testable with plain asserts, with no mocks, DB, or network. Clients isolate vendor-specific JSON so swapping Mapbox for another router touches one file. Views stay thin so request-handling and business rules never mix.

**Is a service layer overkill?** For two endpoints, a simpler alternative is to put everything in the view. We keep one orchestrator (`trip_analyzer.py`) because the pipeline has ~8 steps and we want it testable with fake clients. We do *not* add repositories, factories, or abstract base classes.

## 3. Key algorithm decisions

| Topic | Decision | Alternative rejected |
|---|---|---|
| Checkpoints | Walk polyline with cumulative haversine, linear interpolation, include origin/destination | Straight-line spacing (ignores road shape) |
| Distance scaling | Scale haversine cumulative distance to the API's reported total so ETAs align | Trust raw haversine (drifts) |
| ETA | Per-coordinate durations from Mapbox `annotations`, interpolated; fall back to proportional scaling if absent | Constant average speed |
| Weather fetch | Batched multi-location Open-Meteo call, `timezone=GMT`, mph/inch units; pick the hour nearest ETA | One call per checkpoint (rate limits, latency) |
| Risk | Per-hazard band lookup → max → load-rule escalation (wind only, raise only) | Weighted score (spec defines bands, not weights) |
| Boundaries | Half-open `[lo, hi)` bands; strict `>` where spec says so (see Part 1 §13) | Inclusive both ends (ambiguous overlap) |
| Miles per checkpoint | Each checkpoint owns half the gap to each neighbour | Equal weight per checkpoint |
| Ranking | Tuple key `(no_travel_mi, severe_mi, high_mi, avg_risk, duration)`, miles compared in 1-mile buckets and average risk in 0.05 buckets | Weighted sum |
| Missing forecast | Checkpoint marked `unknown`, excluded from miles, surfaced in UI | Treat as Low |
| Heatmap data | Server computes per-point risk for each of 49 hours (load rules included) → `risk_by_hour: [0..4]*49` | Send raw weather and classify on the client (duplicates business logic) |
| Heatmap rendering | MapLibre heatmap layer; slider changes the weight expression's hour index; **no network** | Refetch on slider move |

## 4. Risks and mitigations

| Risk | Mitigation | Limitation |
|---|---|---|
| Fewer than 3 distinct routes | Show what we get with a notice; dedupe near-identical routes | Can't force alternatives |
| No truck profile (Mapbox) | Pass `max_weight`; document honestly | Routes may use truck-restricted roads |
| Polyline vs reported distance drift | Scale to reported total | Small residual error |
| ETA accuracy on long trips | Use annotations; document no traffic/HOS | Far-end ETAs are uncertain |
| Weather request volume (e.g. 1000 mi @10 mi × 3 routes ≈ 300 pts) | Single batched call per chunk, cache by rounded coordinate | Multi-location quota counting is undocumented; we measure |
| ETA beyond forecast horizon | `unknown` state | Long trips show gaps |
| Unit/definition mismatch (snow depth vs water, sustained vs gust) | Request explicit units; test conversions; document | Model-based, not observed |
| Heatmap performance | Few hundred points, expression-driven hour switch, no refetch | Heavy corridors may need point thinning |
| Timezone bugs | All internal times UTC-aware; convert only at the UI edge | Requires a user timezone input (see decisions) |
| External API failure | Typed errors mapped to one error body (422 no route, 503 unavailable, 502 rejected or unexpected); a checkpoint without a forecast stays "unknown" | No retry queue |

## 5. Project structure

```
spotter-test/
├── README.md                 # setup and how to run
├── docker-compose.yml        # redis + backend + frontend (nginx), app on http://localhost:8080
├── docs_work/                # this documentation
│   ├── TECHNICAL_DECISIONS.md
│   └── parts/                # assignment analysis, API research, architecture, development log
├── server/                   # Django + DRF
│   ├── manage.py, requirements.txt, Dockerfile, .env.example
│   ├── config/               # settings, urls, cache configuration
│   └── trips/                # views, serializers, services/, domain/, tests/
└── client/                   # React + Vite + TypeScript
    ├── Dockerfile, nginx.conf, .env.example
    ├── e2e/                  # real-browser interaction check (npm run e2e)
    └── src/                  # api/, components/, hooks/, lib/, types/
```

## 6. Architectural decisions (accepted)

| # | Decision | Alternative considered | Why |
|---|---|---|---|
| 1 | **Mapbox** for geocoding and directions | OpenRouteService | ORS limits alternative routes to 100 km; the app needs 3 routes on long hauls. Mapbox returns up to 2 alternatives and per-segment durations |
| 2 | **Open-Meteo** for weather | NWS, OpenWeatherMap, Tomorrow.io (not researched in depth) | No key, spec units available directly (mph, in/hr), multi-location requests, hourly data. Non-commercial use only. The per-request location limit is not documented; testing showed 100 locations per request is safe (400 failed), so we chunk at 100 |
| 3 | **TypeScript** on the frontend | Plain JavaScript | The API-to-map data shapes are intricate; compile-time checks catch mismatches |
| 4 | **No trip data stored** (a database holds only the request log, D58) | Saving trips | Nothing about a trip needs to persist |
| 5 | **No Travel miles as ranking criterion 0** | Rank on the spec's four criteria only | A route with impassable stretches must never beat one without |
| 6 | **Checkpoint interval is user-selectable** (10/25/50, default 25) | Fixed interval; all three at once | Lets the user trade resolution against API load |
| 7 | **Slider hour 0 = the departure hour**; label shows clock time | Hour 0 = now | Changed during the build: with hour 0 at departure, the heatmap at hour 0 matches the first checkpoint's forecast exactly |
| 8 | **Strict lexicographic ranking with a small tolerance** | Weighted score | The spec gives priorities, not weights; tolerance lets lower criteria break near-ties |
| 9 | **Departure time sent with the browser's timezone**; ETAs shown in the viewer's timezone | Infer the origin's timezone | Simple and unambiguous; origin timezone inference needs another lookup |
| 10 | **MapLibre GL** for map and heatmap | Mapbox GL JS | Open-source renderer with a native heatmap layer (used and tested in this project), with free OpenFreeMap tiles and no key |

Implementation details of these decisions are in `../TECHNICAL_DECISIONS.md`. The build is described in `PART_4_DEVELOPMENT.md`.
