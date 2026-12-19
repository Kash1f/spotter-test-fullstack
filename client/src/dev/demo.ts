import { realRequest, realResponse, setLevel, setUnknown } from '../test/fixtures'
import type { AnalyzeRequest, AnalyzeResponse, Route } from '../types/api'

// DEV ONLY (loaded with ?demo=hazard when running `npm run dev`; the production build drops it).
// Takes the saved REAL Dallas to Denver response and bends it into a hazardous case, so the map
// and panels can be inspected without spending Mapbox quota and without waiting for a storm.
// It is constructed data, and the page says so.

/** Shift a route sideways so it does not sit on top of the original line. */
function shifted(route: Route, deltaLon: number, deltaLat: number): Route {
  const copy = structuredClone(route)
  copy.geometry = copy.geometry.map(([lon, lat]) => [lon + deltaLon, lat + deltaLat])
  copy.checkpoints = copy.checkpoints.map((c) => ({ ...c, lon: c.lon + deltaLon, lat: c.lat + deltaLat }))
  return copy
}

/**
 * A storm that travels along the route over the 48 hours (hour h is centred h/48 of the way along),
 * strongest at `peak` (a RiskLevel digit, 0-4) and fading one level per ~1.2 checkpoints away.
 * The last 4 hours have no forecast, so the "unknown" case shows too.
 */
function stormPattern(checkpointIndex: number, checkpointCount: number, peak: number, hours: number): string {
  let out = ''
  for (let h = 0; h < hours; h++) {
    if (h >= hours - 4) {
      out += '-'
      continue
    }
    const center = (h / (hours - 1)) * (checkpointCount - 1)
    const distance = Math.abs(checkpointIndex - center)
    out += String(Math.max(0, peak - Math.floor(distance / 1.2)))
  }
  return out
}

export function demoHazard(): { request: AnalyzeRequest; response: AnalyzeResponse } {
  const response = realResponse()
  const [a, b] = response.routes

  // Route A (recommended): some wind, one load-escalated Severe checkpoint, and a forecast gap.
  setLevel(a, [10, 11], 'MODERATE')
  setLevel(a, [12, 13], 'HIGH')
  setLevel(a, [14], 'SEVERE')
  a.checkpoints[14].risk = { level: 'SEVERE', wind_level: 'SEVERE', rain_level: 'LOW', snow_level: 'LOW', load_escalated: true }
  a.checkpoints[14].weather = { wind_mph: 41, rain_in_per_hr: 0, snow_in_per_hr: 0.3 }
  setUnknown(a, [20, 21, 22])
  a.metrics = { ...a.metrics, severe_miles: 25, high_miles: 50, unknown_miles: 75, avg_risk: 0.52, weather_coverage: 0.91 }

  // Route B: worse, with No Travel miles.
  setLevel(b, [8, 9, 10], 'HIGH')
  setLevel(b, [11, 12], 'SEVERE')
  setLevel(b, [13], 'NO_TRAVEL')
  b.metrics = { ...b.metrics, no_travel_miles: 25, severe_miles: 50, high_miles: 75, avg_risk: 0.9 }

  // Route C: a shifted copy of B, no No Travel miles but more Severe miles than A (so A still wins).
  const c = shifted(b, 0.9, 0.5)
  c.index = 2
  setLevel(c, [8, 9], 'SEVERE')
  setLevel(c, [10, 11], 'HIGH')
  for (const i of [12, 13]) setLevel(c, [i], 'LOW')
  c.metrics = { ...c.metrics, no_travel_miles: 0, severe_miles: 50, high_miles: 25, avg_risk: 0.6 }
  c.duration_s = b.duration_s + 3600
  c.distance_miles = b.distance_miles + 60

  a.rank = 1
  c.rank = 2
  b.rank = 3
  a.recommended = true
  b.recommended = false
  c.recommended = false
  const peaks: [Route, number][] = [
    [a, 3],
    [b, 4],
    [c, 2],
  ]
  for (const [route, peak] of peaks) {
    route.checkpoints = route.checkpoints.map((cp, i, all) => ({
      ...cp,
      risk_by_hour: stormPattern(i, all.length, peak, response.heatmap_hours),
    }))
  }
  response.routes = [a, b, c]
  response.recommended_index = a.index
  response.reason = 'Fewest Severe miles.'
  response.warnings = [] // the page itself shows a "Demo data" notice
  return { request: realRequest, response }
}
