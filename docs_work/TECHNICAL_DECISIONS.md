# Technical Decisions Log

Living document. Each entry reflects what is **actually implemented**. Format: Context → Decision → Alternatives → Why → Trade-offs.

---

## D1. No trip data is stored; the database holds only a request log
- **Context:** The app takes an input, calls external APIs, computes and returns. Nothing about a trip needs to persist (no users, no saved trips).
- **Decision:** Trip inputs and results are never stored. The only database use is the request log (D58): timings, counts and status codes, with no addresses or place names. Weather responses are cached in a shared Redis cache when `REDIS_URL` is set (D51), otherwise in process memory (`LocMemCache`).
- **Alternatives:** Saving trips or caching weather in the database.
- **Why:** Nothing about a trip needs to persist, and storing trips would add privacy exposure, migrations and failure modes with no benefit for the requirements. The request log is kept separate so the API can be observed without storing anything about the people or trips.
- **Trade-offs:** Without Redis the cache lives in each worker's memory and is lost on restart. Saved trips or history would need new tables and a privacy decision.

## D2. Django + DRF backend, React + Vite + TypeScript frontend
- **Context:** The brief mandates React + Django.
- **Decision:** DRF for validation (serializers) and JSON views; Vite for the frontend; TypeScript because the API → map data shapes are intricate.
- **Alternatives:** Plain Django views (no DRF); Create React App (deprecated); JS instead of TS.
- **Why:** DRF serializers give input validation and clear error shapes. Vite is the current standard React toolchain. TS catches shape mismatches at compile time.
- **Trade-offs:** DRF is a dependency we use mostly for serializers/views.

## D3. Dev proxy instead of CORS in development
- **Decision:** Vite proxies `/api` → `http://localhost:8000`. The client reads `VITE_API_BASE_URL` (default `/api`). `django-cors-headers` is still configured for production, where the front and back are on different origins.
- **Why:** The browser sees one origin locally, so no CORS issues while developing.

## D4. Configuration only via environment variables
- **Decision:** `config/settings.py` reads everything from env (`python-dotenv` loads `server/.env` in dev). With `DJANGO_DEBUG` off, a missing `DJANGO_SECRET_KEY` raises at startup; with it on, an obviously insecure dev key is allowed.
- **Why:** No secrets in the repo; production fails loudly instead of running with a weak key.
- **Committed:** only `.env.example` files. `.gitignore` excludes `.env*`.

## D5. No WhiteNoise / static serving
- **Decision:** Removed WhiteNoise after initial setup.
- **Why:** The API serves no static files; the React build is hosted separately. Fewer dependencies.

## D6. Pure domain layer (`server/trips/domain/`)
- **Context:** The business rules are the core of the application and the easiest part to get subtly wrong.
- **Decision:** Rules live in framework-free modules (`geo`, `checkpoints`, `risk`, `metrics`, `ranking`) operating on plain dataclasses (`models.py`). No Django, no network, no clock. Internal units: miles, seconds, UTC-aware datetimes.
- **Alternatives:** Logic inside views or serializers; Django models as the data carriers.
- **Why:** Testable with plain asserts and no mocks (the 87 domain tests run in about 0.3 s). I/O (Mapbox, Open-Meteo) will be isolated in clients that convert vendor JSON into these dataclasses, so unit conversion (meters to miles, km/h, mm) happens at one edge.
- **Trade-offs:** A conversion step between API data and domain objects; worth it for isolation.

## D7. Checkpoint generation
- **Decision:** Cumulative haversine distance along the polyline, rescaled so the last vertex equals the router's reported distance; targets at 0, N, 2N, ... then the destination; position and time are interpolated with the same fraction inside the bracketing segment (`bisect_right` finds it). A total that is an exact multiple of N produces no duplicate end checkpoint.
- **Alternatives:** Straight-line spacing between origin and destination (ignores the road); no rescaling (checkpoint miles drift from the router's total).
- **Evidence:** removing the rescale line makes 4 checkpoint tests fail.
- **Trade-offs:** Linear lat/lon interpolation is only accurate over short segments (fine for road polylines) and ignores the antimeridian (irrelevant for US routes).

## D8. ETA
- **Decision:** `eta = departure (converted to UTC) + elapsed`. Elapsed comes from per-segment durations when the router provides them; otherwise total duration proportional to distance. Naive datetimes are rejected.
- **Why:** A slow urban stretch followed by a fast highway should not be averaged out. `test_eta_uses_segment_durations_when_speeds_differ` shows the difference.
- **Limitations:** No traffic, no hours-of-service breaks. When segment durations are given, their sum is the elapsed time at the destination even if it differs from the router's total duration.

## D9. Risk classification
- **Decision:** Each hazard is classified by a threshold table (`bisect_right` over inclusive lower bounds, plus a No Travel cutoff). Boundaries are half-open `[lower, upper)`, so a value on an edge takes the higher level (wind 25 is Moderate, rain 0.25 is High). The spec's strict `>` for rain/snow No Travel is honoured (rain exactly 1.00 and snow exactly 3.0 are Severe). Overall level = worst hazard (`max`), not an average.
- **Load rules:** applied to the wind level only; they can only raise it (High with load > 40,000 lb becomes Severe; Severe with load > 30,000 lb becomes No Travel). Thresholds are strict `>`. `CheckpointRisk.load_escalated` records when a rule changed the outcome so the UI can explain it.
- **Evidence:** swapping `bisect_right` for `bisect_left` makes 9 risk tests fail.
- **Note:** wind of 54.5 mph falls in the spec's gap between "45-54" and ">=55"; the half-open convention makes it Severe.

## D10. Route metrics
- **Decision:** A checkpoint owns the road halfway to each neighbour (`owned_miles`). Severe/High/No Travel miles are sums of owned miles; average risk is mile-weighted on the 0-4 scale. Checkpoints without a forecast are reported as `unknown_miles` and excluded from the average. They are never treated as Low.
- **Alternative:** Each checkpoint counts equally. Rejected because a short final interval would be over-weighted.

## D11. Recommendation ranking
- **Decision:** Strict lexicographic key: (No Travel miles, Severe miles, High miles, average risk, duration). No Travel is added as criterion 0 (the spec omits it; a route with impassable miles must never beat one without). Miles are bucketed to 1 mile and average risk to 0.05 before comparison, so floating-point noise cannot decide the winner and the last two criteria can actually break ties.
- **Alternatives:** Weighted score (the spec gives priorities, not weights); pairwise "within tolerance" comparison (not transitive, so sorting would be ill-defined).
- **Detail:** buckets use `floor(x / size + 0.5)` so halves always round up (Python's `round` rounds halves to even, which would make 0.5 and 1.5 behave inconsistently).
- **Trade-offs:** Values straddling a bucket edge (0.49 vs 0.51 miles) can land in different buckets. A route with no weather at all ranks last on average risk, but a mostly-unknown route can still win on the earlier criteria, so `unknown_miles` must be surfaced in the API and UI (open item for Phase 3).

## D12. Provider clients behind our own types and errors
- **Decision:** `services/clients/` holds one client per provider. Each converts vendor JSON into domain objects (`Route`, `Place`, `WeatherSample`) and raises only our errors (`services/errors.py`). The domain layer never sees vendor formats.
- **Why:** swapping a provider changes one file; the 88 domain tests stay valid; clients are tested with a fake session and no network.
- **Security:** Mapbox puts the token in the URL, and `requests` errors print the URL. The shared helper catches those and raises fixed messages outside the `except` block (so the original is not attached either). Tests assert the token never appears in any error, including when the provider echoes it.

## D13. Weather mapping
- **Decision:** rain = `rain + showers`; wind = sustained `wind_speed_10m` in mph; snow = `snowfall` in inches; all hourly, UTC. An hour with any null value is left out and counts as unknown. The client **verifies the units** (`mp/h`, `inch`) and refuses the response otherwise.
- **ETA to hour:** nearest whole UTC hour, :30 rounds up (`weather_lookup.py`). A missing hour returns `None`, never a default.
- **Why:** wrong units would silently shift every risk level; unknown must never look like Low.

## D14. Weather request shape and cache
- **Decision:** points rounded to 2 decimals (about 1 km), de-duplicated, sent in chunks of at most 100 (400 failed in testing). The time window is the departure-to-last-ETA range, end rounded up, clamped to [now - 80 days, now + 14 days]; a window fully outside makes no request and yields unknown. Results are cached per point and window for 30 minutes in Django's in-memory cache.
- **Alternatives:** one request per checkpoint (too many calls); the full 16-day forecast (1.4 MB for 100 points, 3.4 s); a shared cache like Redis (extra infrastructure for no benefit at this scale).
- **Trade-off:** the cache is per process and lost on restart, and a different departure time is a different window, so it rarely hits across trips. It mainly helps repeated calls for the same trip (for example the heatmap slider).

## D15. Mapbox request shape
- **Decision:** `mapbox/driving` with `alternatives=true`, `geometries=geojson`, `overview=full`, `annotations=distance,duration`, and `max_weight` (the load converted to metric tons, clamped to 0-100, omitted at 0). Segment durations are used only when their count matches the geometry. Geocoding is never cached (Mapbox terms).
- **Verified by a real call:** `max_weight` is accepted; annotations match the geometry; Dallas to Denver returned 2 routes.
- **Not verified:** that `max_weight` changes the routes; that a trip ever returns 3. The standard driving profile is not a true truck profile.

## D16. One `analyze` call, orchestrator with injected clients
- **Decision:** `POST /api/analyze/` returns everything the UI needs for a trip in one response (routes in provider order with rank and recommended flag, checkpoints with weather and risk, metrics, warnings). The orchestrator (`trip_analyzer.analyze`) takes the Mapbox and weather clients as arguments. Origin and destination are sent as coordinates; the user picks them from `GET /api/geocode/` first.
- **Why:** one round trip; tests use fakes with no network; no guessing which "Springfield" was meant.
- **Weather in one request:** every checkpoint of every route goes into a single `fetch_hourly` call over the window from the first to the last ETA; the client dedupes and chunks.
- **Unknown:** a checkpoint without a forecast has `weather` and `risk` null; routes carry `unknown_miles` and `weather_coverage`; warnings say so. This closes the Phase 1 open item.
- **Trade-off:** the response grows with trip length (about 36 KB for Dallas to Denver after simplification).

## D17. Error handling policy
- **Decision:** one error body `{"error": {"code", "message", "details"?}}`. Mapping: invalid input 400; no route 422; upstream outage or rate limit 503; upstream rejection or unexpected response 502; misconfiguration 500 with a generic message (the detail goes to the server log only). **A weather outage fails the whole request (503); it does not degrade.**
- **Why not degrade:** without any forecast the "recommended" route is just the shortest, which could be read as a safety judgment. A clear error is more honest. (Partial coverage is different: it still returns a result with `unknown_miles`, coverage and a warning.)
- **Security:** messages come from our own error classes and never contain a URL or token; a test asserts a token echoed by a provider never reaches a response body.

## D18. Server-side geometry simplification
- **Decision:** Douglas-Peucker with a 0.06 mile (about 100 m) tolerance, applied only to the geometry sent to the browser. Checkpoints and ETAs use the full-precision line.
- **Evidence:** about 10,000 points per route became 366 to 434; the whole analyze response was 36 KB.
- **Alternatives:** send full geometry and simplify in the browser (large payload, parsing cost); round or take every Nth point (can cut corners and shift curves).
- **Implementation note:** iterative, not recursive, so a 10,000-point route cannot hit Python's recursion limit.

## D19. Input validation and rate limits
- **Decision:** `departure_time` must include a timezone (DRF's `DateTimeField` would silently treat a naive time as UTC); `load_lb` 0 to 200,000 and finite; `interval_miles` in 10, 25, 50 (default 25); origin and destination at least 0.5 miles apart; coordinates in range. Rate limits per client address: 20 per minute for analyze, 60 per minute for geocode.
- **Why the limits:** the Mapbox quota is small; a loop in a browser or script could exhaust it.
- **Trade-offs:** counters live in the cache: per worker and lost on restart in memory mode, shared when Redis is configured (D51). Behind a reverse proxy the client address needs `THROTTLE_NUM_PROXIES` (D54).

## D20. Frontend state: plain hooks and a reducer
- **Decision:** `useAnalysis` (a reducer with states idle, loading, success, error) and `usePlaceSearch` (debounce plus abort). No Redux, no React Query.
- **Why:** one request type, no shared cache, no background refetching. A late result is only accepted while loading, so a cancelled request cannot overwrite newer state.
- **Trade-off:** no built-in retries or caching; if the app grew many endpoints, React Query would pay off.

## D21. Unknown weather is shown as "No forecast", never Low
- **Decision:** a checkpoint or route without a forecast gets a dashed hollow icon and the words "No forecast" or "Unscored"; the unscored miles are listed separately.
- **Why:** a calm label on missing data could send a driver into bad weather.

## D22. Risk is never shown by colour alone
- **Decision:** each level has its own shape (circle, square, triangle, diamond, octagon) plus a word. Errors use ink, not a risk colour.
- **Why:** colour-blind users, greyscale printing, and so an error is not read as a hazard.

## D23. The recommendation reason (superseded by D46)
- **Original decision:** the browser computed the sentence by comparing the winner with the runner-up using the backend's buckets.
- **Why it was replaced:** two copies of the ranking rules could drift apart. The API now sends `reason`, computed next to the ranking key (D46).

## D24. Design adaptations
- **Decision:** the design is followed except where the backend cannot supply the data: no road names, an indeterminate loading bar, no suggested later departure, no "did you mean". Date and time are separate native inputs. Inter is bundled with `@fontsource-variable/inter` (no third-party request at runtime).
- **Why:** do not show invented or fake information; keep the app working offline for fonts.

## D25. Styling: CSS Modules plus design tokens
- **Decision:** one `index.css` of CSS variables copied from the design, and a `*.module.css` per component.
- **Why:** no runtime cost, no new dependency, styles scoped to a component, easy to read next to the design.

## D26. Component tests with jsdom and Testing Library
- **Decision:** form, combobox, results and the whole App flow are tested by user actions (typing, clicking, keys), with the API module mocked. Fixtures come from one real response.

## D27. Map library and tiles
- **Decision:** MapLibre GL JS through `react-map-gl/maplibre`; OpenFreeMap "Positron" tiles (no key, no stated usage limits). A plain background style is the fallback if the style fails to load.
- **Why:** Mapbox's own styles need Mapbox GL and a metered quota; MapLibre is open source and free. Positron is light and neutral so risk colours stand out.
- **Risk:** the public OpenFreeMap service is "as is". Mitigation: the `VITE_MAP_STYLE_URL` setting can point to another style, and the routes still draw on the fallback.

## D28. Checkpoints as one symbol layer, not HTML markers
- **Decision:** all checkpoints are one GeoJSON source and one symbol layer; icon images are drawn from canvas and registered once.
- **Why:** hundreds of DOM markers slow panning; one layer is drawn by the GPU. Only route badges and the two endpoints (at most 5 elements) are HTML markers, because they are real buttons (keyboard accessible).
- **Trade-off:** canvas points are not keyboard-focusable, so there is a checkpoint list (D29).

## D29. Checkpoint list as the accessible path
- **Decision:** a collapsible list under the results shows the selected route's checkpoints as buttons and drives the same selection as clicking the map.
- **Why:** keyboard and screen-reader users need a way to the checkpoint details; it also makes the selection flow testable without WebGL.

## D30. Route styles by rank, not colour alone
- **Decision:** solid blue (recommended), dashed ink (2nd), dotted grey (3rd), each with a letter badge.
- **Why:** colour-independent, as in the design. Styling is by rank (so the recommended route is always solid); the letter stays tied to the provider's order.

## D31. MapLibre worker URL set explicitly
- **Decision:** import the worker with `?url` and call `setWorkerUrl`.
- **Why:** MapLibre 6 finds its worker next to itself; neither Vite dev nor the production build keeps it there. Found by running the page in a real browser; unit tests could not have caught it.

## D32. Layer definitions as data with a style-spec test
- **Decision:** layers live in `lib/mapLayers.ts` and a test validates them with `@maplibre/maplibre-gl-style-spec`.
- **Why:** a typo in a map expression otherwise only shows up as a blank map in a browser; jsdom cannot run WebGL.

## D33. Dev-only demo mode
- **Decision:** `?demo=hazard` (development build only) shows a constructed hazardous variant of the saved real response, with a visible "Demo data" notice. The code is removed from the production bundle (checked by searching the build output).
- **Why:** see Severe, High, No Travel and No forecast on the map without spending Mapbox quota or waiting for a storm.
- **Limit:** it is constructed data; it must never be presented as real.

## D34. Popup on wide screens, inline card on narrow ones
- **Decision:** at 900 px and below the checkpoint card appears in the results panel instead of over the map (as in the design's mobile screen).
- **Why:** a popup on a 400 px high map hides the routes.

## D35. Heatmap hour 0 = departure hour (supersedes Part 3 decision 7)
- **Decision:** hour 0 is the departure time rounded to the nearest forecast hour, not "now".
- **Why:** then hour 0 matches the first checkpoint's forecast exactly, and the slider labels are clock times from departure.

## D36. Heatmap samples are the checkpoint locations
- **Decision:** no separate grid; the heatmap uses the same points as the checkpoints.
- **Why:** no extra weather requests or rate-limit risk; the routes are the only places the driver cares about.
- **Limit:** between checkpoints the picture is the blur of neighbours, not a measurement.

## D37. Native MapLibre heatmap layer, not hatched blobs
- **Decision:** a data-driven `heatmap` layer (weight from the risk level). No hatch texture.
- **Why:** GPU-drawn and smooth with hundreds of points; a hatch needs a custom layer. Colour-independent meaning comes from the shape markers and the text summary.

## D38. The server classifies all 49 hours and sends `risk_by_hour` strings
- **Decision:** one character per hour (0-4, `-` unknown), load rules applied on the server.
- **Why:** one source of truth for the rules; about +15 KB; slider moves need no network.

## D39. One weather call, longer window
- **Decision:** the same single call per chunk, window widened to departure + 48 h.
- **Why:** same points, so the rate-limit cost does not change; no second round trip.

## D40. Local, deferred slider
- **Decision:** `hour` is local state; the map receives `useDeferredValue(hour)`; the hour resets to 0 on a new search.
- **Why:** the thumb never lags; stale hours from an old result never show on a new one.

## D41. Markers show ETA risk, the heatmap shows the chosen hour
- **Decision:** a caption under the slider says so.
- **Why:** two different questions (risk when I arrive vs risk at that hour); without the caption they look contradictory.

## D42. "Can't reach the server" only for bodiless gateway errors
- **Decision:** a 502/503/504 without our error body shows the unreachable message; one with our body keeps its own message.
- **Why:** the dev proxy and any real gateway answer 502 when nothing listens behind them; our own 503s carry a precise reason that must not be replaced.

## D43. Departure must be within 1 hour ago to 14 days ahead
- **Decision:** validated in the form, with the same 14 days as the backend's forecast reach; "next full hour" stays the default.
- **Why:** a past or far-future departure gets no scored weather, which looks like a bug. A fixed 6 AM default can itself be in the past.

## D44. No route cache for a weather-only retry
- **Decision:** dropped. "Retry weather" re-runs the whole analysis.
- **Why:** I could not confirm Mapbox allows caching Directions results (a secondary source says it prohibits it). Cost: one more Mapbox request per retry.

## D45. Weather chunks stay sequential
- **Decision:** measured 300 checkpoints (3 requests) in 0.76 s; no thread pool.
- **Why:** parallelism adds failure modes (rate limits, ordering) for no measured gain. Revisit if a slower network shows otherwise.

## D46. The recommendation sentence comes from the API (`reason`)
- **Decision:** `explain_ranking` in `ranking.py`, next to `ranking_key`; the frontend copy is removed.
- **Why:** one source of truth for the buckets and the criteria order. `leadStat` still mirrors the 1-mile bucket and says so in a comment.

## D47. Contract test with `Record<keyof Type, true>`
- **Decision:** a field list per API type, compiled against the type and compared with a real saved response.
- **Why:** drift in either direction fails the build or a test, with no code generation.

## D48. Marker draw order: danger on top
- **Decision:** `sortKey = danger*2 + (shown route ? 1 : 0)`, unknown = 0.
- **Why:** in overlap mode a higher key is drawn above a lower one (style spec). This fixed an earlier bug where hazard markers were drawn under calm ones.

## D49. Accessibility fixes from an automated audit
- **Decision:** `<h1>` brand (visually hidden on phones), route rows named by their content (letter badge is `aria-hidden`).
- **Why:** axe flagged both; 0 violations afterwards on idle, results and phone views.

## D50. Real-browser checks with playwright-core, outside `npm test`
- **Decision:** `npm run e2e` drives the installed Chrome against the demo data.
- **Why:** closes the "never clicked with a real mouse or touch" gap without downloading a browser or using any network quota. It stays out of the unit run because it needs Chrome and a free port.

## D51. Redis for the weather cache and rate-limit counters
- **Decision:** `redis:7-alpine` in compose as a cache only (no disk, 64 MB, LRU). The backend uses it when `REDIS_URL` is set; otherwise in-process memory.
- **Why:** shared counters and cache across gunicorn workers. One worker with several threads would also have avoided the problem; Redis was chosen so the workers can scale independently.
- **Cost:** one more service and the `redis` package.

## D52. A Redis failure must not break the API
- **Decision:** `ForgivingRedisCache`: failed read = miss, failed write = skipped, circuit breaker for 15 s (per process), fast timeouts (0.25 s).
- **Why:** the cache is an optimisation. **Limit:** rate limits are not enforced while Redis is down.
- **Found by testing:** a stopped Redis made requests take 7.8 s (slow DNS for the vanished name), hence the breaker.

## D53. nginx in front of the API, same address for page and API
- **Decision:** the frontend image is nginx; it forwards `/api/` to `backend:8000`. The backend publishes no port.
- **Why:** no CORS, nothing public except the web port; mirrors the Vite dev proxy.

## D54. `NUM_PROXIES=1` behind nginx
- **Decision:** `THROTTLE_NUM_PROXIES` sets DRF's `NUM_PROXIES` (unset by default).
- **Why:** otherwise every visitor shares nginx's address and one limit. Verified: the counted address was the real client.

## D55. Secrets at run time only
- **Decision:** `env_file: server/.env` in compose; `.env` excluded by `.dockerignore`; compose overrides debug, hosts and Redis URL.
- **Why:** images can be shared without leaking the token. Verified by searching image metadata and the served files.

## D56. Gunicorn: 2 workers x 4 threads, non-root user
- **Decision:** `--workers 2 --threads 4`, user id 10001.
- **Why:** the work is mostly waiting on the network (threads suit it); two workers give a second process for resilience. They share state through Redis.


## D57. nginx must serve `.mjs` as JavaScript
- **Decision:** `client/nginx.conf` includes the standard `mime.types` and adds `text/javascript mjs;`. `npm run e2e:docker` checks the running Docker stack in a real browser.
- **Why:** the stock nginx table has no `.mjs` entry, so the map library's web worker was sent as `application/octet-stream`. Browsers refuse to run a module worker with that type. The page loaded, but routes, checkpoints and the heatmap did not draw, while the background and HTML markers still did.
- **Found by:** looking at the Docker app in a browser. Unit tests and `vite preview` could not show it, because only nginx sets this header.
- **Verified:** the check passes with the fix and fails without it (worker served as `application/octet-stream`, "Worker failed to load").

## D58. Request log in PostgreSQL, shown on a staff-only page
- **Decision:** one row per `POST /api/analyze/` (middleware `trips/request_log.py`): time, duration, HTTP status, error code, route and checkpoint counts, interval, load and weather coverage. The same data goes to the console as one JSON line. PostgreSQL in Docker (`DATABASE_URL`); a local SQLite file when it is unset, so tests and a plain local run need no server.
- **Privacy:** the table has no column for the client address, place names, coordinates or the provider token, and the middleware reads only the load and interval from the request body. A test sends known secrets and checks they appear nowhere in the database or the log.
- **Fail-soft:** a logging or database failure is caught and never changes the API response (same rule as the Redis cache, D52). Console line first, so it exists even when the database is down.
- **Alternatives:** logging to a file only; a hosted log service; the Django admin to browse rows.
- **Why:** the log answers "how is the API used and how slow is it" without storing anything about the people or trips.
- **Cost:** a fourth Docker service with a volume, and one INSERT (a few ms) per analyze call. Old rows are not deleted automatically.

## D59. Logs page: Django template, DataTables with server-side paging, staff login
- **Decision:** `/logs/` is a Django template with a DataTables table that asks `/logs/data/` for one page at a time (page size capped at 100, sorting on a fixed set of columns). Access uses Django's admin login (`/admin/`): a staff user is created with `createsuperuser`. Anonymous visitors are redirected to the login; the data endpoint answers 403.
- **Why:** server-side paging stays fast with many rows; reusing the admin login avoids writing a password system.
- **Cost:** the auth, admin, sessions and messages apps are now installed (they were not before). Over HTTPS set `SECURE_COOKIES`, `TRUST_PROXY_SSL` and `CSRF_TRUSTED_ORIGINS`. DataTables and jQuery load from a CDN, so the page needs internet access.

## D60. WhiteNoise serves static files outside DEBUG
- **Decision:** `WhiteNoiseMiddleware` serves `/static/` (the admin's CSS) from `STATIC_ROOT`, filled by `collectstatic` at image build time.
- **Why:** gunicorn does not serve static files, and a separate web server just for them would be more moving parts.
