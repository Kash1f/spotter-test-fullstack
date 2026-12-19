import { describe, expect, it } from 'vitest'
import { realResponse } from '../test/fixtures'
import type { AnalyzeResponse, Checkpoint, CheckpointRisk, Route, RouteMetrics, WeatherSample } from '../types/api'

// The API types are written by hand, so they could drift from what the backend really sends.
// Each list below is a `Record<keyof Type, true>`: the compiler (npm run build) fails if a
// field is missing from the list or is not in the type, and the tests compare the same list
// with a REAL backend response (the saved fixture). So drift in either place fails a check.

const response: Record<keyof AnalyzeResponse, true> = {
  recommended_index: true,
  recommended_has_no_travel: true,
  reason: true,
  routing_profile: true,
  heatmap_start: true,
  heatmap_hours: true,
  warnings: true,
  routes: true,
}
const route: Record<keyof Route, true> = {
  index: true,
  rank: true,
  recommended: true,
  distance_miles: true,
  duration_s: true,
  metrics: true,
  geometry: true,
  checkpoints: true,
}
const metrics: Record<keyof RouteMetrics, true> = {
  no_travel_miles: true,
  severe_miles: true,
  high_miles: true,
  avg_risk: true,
  unknown_miles: true,
  weather_coverage: true,
}
const checkpoint: Record<keyof Checkpoint, true> = {
  index: true,
  lat: true,
  lon: true,
  distance_miles: true,
  eta: true,
  weather: true,
  risk: true,
  risk_by_hour: true,
}
const weather: Record<keyof WeatherSample, true> = { wind_mph: true, rain_in_per_hr: true, snow_in_per_hr: true }
const risk: Record<keyof CheckpointRisk, true> = {
  level: true,
  wind_level: true,
  rain_level: true,
  snow_level: true,
  load_escalated: true,
}

const keysOf = (value: object) => Object.keys(value).sort()
const expected = (list: object) => Object.keys(list).sort()

describe('API types match a real backend response', () => {
  const data = realResponse()
  const firstRoute = data.routes[0]
  const withWeather = firstRoute.checkpoints.find((c) => c.weather !== null && c.risk !== null)

  it('response, route, metrics and checkpoint have exactly the typed fields', () => {
    expect(keysOf(data)).toEqual(expected(response))
    expect(keysOf(firstRoute)).toEqual(expected(route))
    expect(keysOf(firstRoute.metrics)).toEqual(expected(metrics))
    expect(keysOf(firstRoute.checkpoints[0])).toEqual(expected(checkpoint))
  })

  it('weather and risk have exactly the typed fields', () => {
    expect(withWeather).toBeTruthy()
    expect(keysOf(withWeather!.weather!)).toEqual(expected(weather))
    expect(keysOf(withWeather!.risk!)).toEqual(expected(risk))
  })

  it('every checkpoint has one risk character per heatmap hour', () => {
    for (const r of data.routes) {
      for (const c of r.checkpoints) expect(c.risk_by_hour).toHaveLength(data.heatmap_hours)
    }
  })
})
