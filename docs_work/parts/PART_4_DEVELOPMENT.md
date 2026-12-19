# Part 4: Development Log

The build, phase by phase. Each phase lists what was built, how it was checked, and what was **not** checked. Nothing is described as working unless it was tested.

## 1. Phases

| Phase | Objective | Output | Status |
|---|---|---|---|
| 0 | Scaffold: git, `.gitignore`, `.env.example`, Django + Vite skeletons, health check | Running empty apps | Done |
| 1 | Pure domain logic with unit tests: geo, checkpoints, ETA, risk, metrics, ranking | Tested core, no network | Done |
| 2 | API clients for Mapbox and Open-Meteo: mocked unit tests plus separate real smoke tests | Verified integrations | Done |
| 3 | Orchestrator and DRF endpoints, validation, error mapping | Working `POST /api/analyze/` | Done |
| 4 | Frontend shell: form, API layer, results panel, loading and error states | Usable UI, no map | Done |
| 5 | Map: routes, checkpoints, risk shapes, popups, recommendation | Map complete | Done |
| 6 | Heatmap and 0-48 h forecast slider | Smooth, local interaction | Done |
| 7 | Hardening: error messages, input limits, accessibility, real-browser checks, load time | Hardened app | Done |
| 8 | Docker and Redis, then hosting and final documentation | Runs with one command | Docker and Redis done; hosting and final documentation open |

## 2. Decisions already made (apply to every phase)
- Routing and geocoding: **Mapbox**. Weather: **Open-Meteo**. Map: **MapLibre GL**.
- Frontend in **TypeScript**. Backend stores no trip data (a request log was added later, D58).
- Ranking: strict lexicographic with a small tolerance, with **No Travel miles as the first criterion**.
- Checkpoint interval is a **user-selectable** setting (10 / 25 / 50 miles, default 25).
- Slider hour 0 means the **departure hour** (changed in Phase 6, was "now"); the label shows the clock time.
- The browser's timezone is sent with the departure time.
- Boundary convention: half-open bands `[lower, upper)`; the spec's strict `>` for rain and snow No Travel is honoured.

Full reasoning: `../TECHNICAL_DECISIONS.md` and `PART_3_ARCHITECTURE.md`.

## 3. Open items to verify with real calls (from Part 2)
- [ ] A 500+ mile Mapbox request returns 3 distinct routes (Dallas to Denver returned 2; try other pairs)
- [x] `annotations=duration,distance` is returned together with `geometries=geojson` (verified in Phase 2)
- [x] Open-Meteo: 100 locations per request, list response shape, rain and showers are separate arrays (verified). [ ] How it counts against rate limits (undocumented)
- [x] Mapbox token works for directions and geocoding (Phase 2); signup requirements not recorded
- [ ] Mapbox `max_weight` changes the routes (accepted, effect not compared)
- [x] A free map tile source for MapLibre: OpenFreeMap (checked, works without a key)
- [ ] Hosting options for Django and the static React build

## 4. Phase 0 summary
Django + DRF backend (stateless, env-driven settings, `GET /api/health/`, one test) and a Vite + React + TypeScript client (dev proxy, typed `getJson` wrapper, placeholder page that checks the backend). Verified: Django check, 1 backend test, client build and lint, health endpoint reached directly and through the Vite proxy. Not verified: rendering in a browser and `npm test`.

## 5. Phase 1 summary
Pure domain layer in `server/trips/domain/`: geo (haversine, interpolation), checkpoint generation with ETAs, risk classification with load rules, mile-weighted route metrics, and lexicographic ranking. Verified: 88 backend tests pass; two deliberate mutations (boundary direction, missing distance rescale) were caught by the tests. Not verified: real Mapbox-shaped routes or timing on very long routes.

## 6. Phase 2 summary
Provider clients in `server/trips/services/clients/` (Mapbox geocoding and directions, Open-Meteo hourly weather, shared HTTP helper that never leaks the token), our own error types, `Place` model, and `weather_lookup.py` (ETA to forecast hour). Verified: 166 default tests pass with no network; 6 real smoke tests pass (Mapbox and Open-Meteo); three mutation checks were caught; the token appears in no project file except `server/.env`. Real finding: Dallas to Denver returned 2 routes, not 3. Not verified: `max_weight` effect, 3 routes on any trip.

## 7. Phase 3 summary
Orchestrator (`services/trip_analyzer.py`), `POST /api/analyze/` and `GET /api/geocode/`, request validation (timezone required), one error body with a status mapping, rate limits, and server-side geometry simplification. Verified: 233 default tests pass; five mutation checks caught; a real end-to-end call (Dallas to Denver, one Mapbox request) returned 2 routes in a 36 KB response with full weather coverage. Not verified: a real hazardous-weather case, a trip with 3 routes, performance on very long trips.

## 8. Phase 4 summary
Frontend shell built from a design mock-up: trip form (place combobox, date, time, load, interval), results panel (idle, loading, error, recommended card with reason, other routes, unscored miles, "no route is clear", backend warnings), responsive layout, risk shapes, placeholders for the map and slider. Verified: 120 tests pass, build and lint clean, five mutation checks caught, the Vite proxy returns the real 400 error body. Not verified at that stage: rendering in a real browser (done in Phase 5).

## 9. Phase 5 summary
Real map (MapLibre GL, OpenFreeMap tiles): route lines styled by rank, one symbol layer of risk-shaped checkpoints, route badges, endpoints, a checkpoint card (popup on wide screens, inline on narrow), a checkpoint list for keyboard users, selection shared across the map and panels, a dev-only demo mode. Verified: 152 tests, layer definitions validated with MapLibre's style spec, 7 mutation checks, headless Chrome screenshots of desktop, phone and production build. Found and fixed: the MapLibre worker file was missing in dev and production; `column-reverse` hid the map on phones. Not verified: real hazardous forecast, real mouse/touch clicks on the map, screen readers.

## 10. Phase 6 summary
Heatmap and slider: the backend classifies each checkpoint for 49 hours (`risk_by_hour`) in the same single weather call with a longer window; the frontend shows a native MapLibre heatmap layer driven by the chosen hour, a clock-labelled slider with a summary, and a Heatmap toggle. Verified: 247 backend and 175 frontend tests, 8 mutation checks (7 caught, 1 unreachable defensive clamp survived), real forecast fixture (calm), desktop and phone screenshots with demo data. Not verified: a real hazardous forecast, real touch/mouse dragging, screen readers, slider performance with hundreds of points.

## 11. Phase 7 summary
Hardening: a clear message when the backend is unreachable, departure-window validation, the recommendation sentence moved to the API (`reason`), a contract test against a real response, a fix for hazard markers being drawn under calm ones, an axe accessibility pass (0 violations after two fixes), a 17-check real-browser run (mouse, keyboard, touch), load-time and tile-failure checks, and one real Mapbox call (Denver to Sacramento, 2 routes) whose real forecast holds Severe hours. Dropped on purpose: a route cache for weather-only retry (provider terms). Not verified: a click directly on the map canvas, a screen reader, a 3-route trip, the effect of `max_weight`.

## 12. Phase 8 (part 1) summary
Docker: `docker compose up --build` runs redis, the Django API (gunicorn, non-root) and the React app behind nginx on port 8080 (nginx forwards `/api/`). Redis is the shared cache for weather and rate-limit counters, with a failure-tolerant wrapper and circuit breaker. Verified on real containers: shared limit across 2 workers (60 allowed, then 429), a real analyze call (2 routes, weather cached in Redis), Redis-outage behaviour, no secrets in images. Not verified: another host, a browser session on port 8080, hosting and HTTPS.

## 13. Notes
- Phase 1 was implemented twice: the first version was discarded and rebuilt from scratch (with one change: bucket rounding rounds halves up).
- The Mapbox token lives only in `server/.env` (never committed). The free quota is limited, so real Mapbox calls are kept minimal (2 per smoke-test run).
