# Part 2: External API Research

> Research notes (written 2026-12-18, updated as items were verified). ✅ = read from official documentation or checked with a real call. ❓ = not verified. Nothing here is guessed.

## 1. What we need from external services

| Need | Why |
|---|---|
| Geocoding | text → lat/lon for origin and destination |
| Routing with alternatives | 3 routes, with geometry AND per-segment duration for ETAs |
| Hourly weather forecast | wind (mph), rain (in/hr), snow (in/hr) at many coordinates, many hours |
| Map tiles/renderer | display routes, markers, heatmap |

## 2. Routing candidates

### Mapbox Directions API
- ✅ `alternatives=true` returns **at most 2 alternatives** → primary + 2 = **3 routes**. Available for `driving`, `driving-traffic`, `cycling`. Alternatives are "tried", so fewer may come back.
- ✅ Profiles: `driving-traffic`, `driving`, `walking`, `cycling`. **No dedicated truck/HGV profile** in the docs we read. Driving profiles accept `max_height`, `max_width`, `max_weight` (metric tons, 0–100), with coverage "may vary by region".
- ✅ `annotations=distance,duration,speed` (needs `overview=full`) gives per-coordinate-pair distance (m) and duration (s). This is exactly what accurate ETAs need.
- ✅ `geometries=geojson` returns a LineString (lon,lat order). `polyline`/`polyline6` also available.
- ✅ Limits: 25 coordinates per request, 300 requests/min per token.
- ✅ Free tier: up to 100,000 Directions requests/month; Geocoding (temporary, default) up to 100,000/month.
- ❓ Whether a credit card is required to sign up (pricing page doesn't say).
- ❓ Separate Mapbox truck routing product (not on pages read).

### OpenRouteService (ORS)
- ✅ Has a real **`driving-hgv`** profile with restrictions (`weight` in tons, `height`, `width`, `length`, `axleload`, `hazmat`).
- ✅ Hosted API restrictions: route waypoints 50, driving distance 6,000 km, **but "Distance (alternative & round trip): 100 km" and "Alternative route count: 3".**
- ⚠️ **Dealbreaker for us:** alternatives only work for routes up to **100 km (~62 miles)**. Truck trips we care about are hundreds of miles.
- ❓ Free-tier daily/minute quotas, `alternative_routes` parameter ranges, auth header: not stated on fetched pages. (A forum post suggests `target_count`, `share_factor`, `weight_factor`; unverified.)
- ✅ Responses can be GeoJSON (`/v2/directions/{profile}/geojson`).

### Not evaluated
Google Routes, HERE, GraphHopper, public OSRM were **not researched**. We don't need them unless Mapbox fails our integration test.

### Routing verdict
| | Mapbox | ORS |
|---|---|---|
| 3 routes on long trips | ✅ (up to 2 alts) | ❌ capped at 100 km |
| Per-segment durations | ✅ annotations | ✅ (segments/steps) |
| Truck profile | ❌ car profile + `max_weight` hint | ✅ `driving-hgv` |
| Free tier | 100k/mo | ❓ |

**Recommendation: Mapbox Directions** because the 3-route requirement on long hauls is a hard spec requirement, while the truck profile is a nice-to-have. We document the car-profile limitation honestly. *To confirm with a real request before building on it* (Phase 2 integration test): that a ~500-mile trip actually returns 3 distinct routes. **Result (Phase 2):** Dallas to Denver returned 2 routes, so 3 is not guaranteed; see section 8.

## 3. Weather candidates

### Open-Meteo (`https://api.open-meteo.com/v1/forecast`)
- ✅ Free, no API key for non-commercial use. Attribution required (CC BY 4.0).
- ✅ Free limits: 600/min, 5,000/hour, 10,000/day, 300,000/month.
- ✅ **Non-commercial only.** Fine for a demonstration app; must be stated in README. Commercial use needs a paid plan.
- ✅ Multi-location: `latitude=a,b,c&longitude=x,y,z`, response becomes a list of structures. ❓ Max locations per request and how multi-location counts against the quota are **not stated** → we keep requests modest, chunk them, cache, and measure.
- ✅ Hourly variables: `wind_speed_10m` (instant), `wind_gusts_10m` (max of preceding hour), `rain` (preceding-hour sum), `snowfall` (preceding-hour sum), `precipitation` (rain+showers+snow).
- ✅ Unit params: `wind_speed_unit=mph`, `precipitation_unit=inch` → **directly matches the spec's mph and in/hr**. A preceding-hour sum in inches *is* in/hr.
- ✅ `snowfall` is snow **depth** (cm/inch), not water equivalent (docs: 7 cm snow ≈ 10 mm water). The spec's "in/hr snow" reads as depth rate, so this fits.
- ✅ `forecast_days` 0–16 (default 7), `forecast_hours`, `start_hour/end_hour`; `timezone=GMT` default; ISO 8601 timestamps. We'll request `timezone=GMT` (UTC) explicitly.
- ❓ Whether `rain` includes convective "showers" (there's a separate `showers` variable). Must check in test; may need `rain + showers`.
- ❓ Model grid resolution/accuracy for wind gusts vs sustained.

### Others (not researched in depth)
National Weather Service (US-only), OpenWeatherMap, Tomorrow.io: not verified this session. Open-Meteo already satisfies every requirement with no key.

**Recommendation: Open-Meteo**, using sustained `wind_speed_10m` (per assumption #6, see Part 1) and showing gusts only if cheap.

## 4. Geocoding candidates
- ✅ **Mapbox Geocoding**: 100k/mo free (temporary results), 1000 req/min. Reuses our Mapbox token. Autocomplete is permitted.
- ✅ **Nominatim (public)**: max 1 req/sec for the whole app, custom User-Agent, attribution, **no client-side autocomplete**, no bulk. Workable for a demo but fragile.
- **Recommendation: Mapbox Geocoding**, one account and one token for geocoding + routing.

## 5. Map rendering (not yet verified)
- Heatmap needs a renderer with a native heatmap layer. MapLibre GL JS / Mapbox GL JS both have one (from our existing knowledge; to be confirmed when we build).
- ✅ **Resolved:** the app uses MapLibre GL with the free OpenFreeMap "Positron" style (no key; an HTTP request to the style returned 200). The service is offered as is; if its tiles fail, the app falls back to a plain background and still draws the routes.

## 6. Hosting (not yet researched)
Not decided yet. The app runs locally and in Docker (`docker compose up --build`); a hosting choice is still open.

## 7. Credentials needed
1. A **Mapbox access token** (create at mapbox.com). It goes in `server/.env` as `MAPBOX_ACCESS_TOKEN` and is never committed.
2. Open-Meteo needs none.

## 8. Open items to verify with real calls
- [ ] 500+ mile Mapbox request returns 3 distinct routes. **Checked, not confirmed:** Dallas to Denver (about 820 mi, tried twice) and Denver to Sacramento (about 1,120 mi) each returned 2 routes, not 3. Mapbox returns *up to* 3, so the UI handles 1 to 3 and says when fewer come back.
- [x] `annotations=duration,distance` present with `geometries=geojson`: **verified** (Phase 2). Segment durations match the geometry and sum to the route duration within 2%.
- [x] Open-Meteo: **verified** (Phase 2 and earlier probes). 100 locations per request is safe (400 failed); several locations return a list, one returns a bare object; `rain` and `showers` are separate (we sum them); units come back as `mp/h` and `inch`; forecast start range is about 3 months back to 15 days ahead.
- [x] Mapbox token works with directions and geocoding on the free tier (Phase 2). Signup requirements (card) not recorded.
- [x] Free map tile source: OpenFreeMap (see section 5)
- [ ] Mapbox `max_weight` actually changes routes (accepted by the API, effect not compared)
- [ ] How Open-Meteo counts multi-location requests against its rate limits (undocumented)
