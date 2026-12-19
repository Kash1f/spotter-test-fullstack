import type { AnalyzeRequest, AnalyzeResponse, Checkpoint, CheckpointRisk, RiskLevelName, Route } from '../types/api'
import raw from './fixtures/analyze-heatmap.json'

// `analyze-heatmap.json` is built from REAL data: the route geometry, distances and durations of
// `analyze-dallas-denver.json` (a real Mapbox response, captured 2026-12-19 with one Mapbox request)
// run through the real backend pipeline with the LIVE Open-Meteo forecast (2026-12-19), so it
// includes the real 49-hour `risk_by_hour` data. The forecast was calm (almost every hour is LOW).
// The helpers below build hazardous and unknown variants of it.

export const realRequest = raw.request as unknown as AnalyzeRequest

/** A fresh deep copy each call, so tests can mutate it freely. */
export function realResponse(): AnalyzeResponse {
  return structuredClone(raw.response) as unknown as AnalyzeResponse
}

export function riskOf(level: RiskLevelName, overrides: Partial<CheckpointRisk> = {}): CheckpointRisk {
  return {
    level,
    wind_level: level,
    rain_level: 'LOW',
    snow_level: 'LOW',
    load_escalated: false,
    ...overrides,
  }
}

/** Give the listed checkpoints of a route the given level (wind-driven). */
export function setLevel(route: Route, checkpointIndexes: number[], level: RiskLevelName): void {
  for (const i of checkpointIndexes) {
    const checkpoint: Checkpoint = route.checkpoints[i]
    checkpoint.risk = riskOf(level)
    checkpoint.weather = { wind_mph: 50, rain_in_per_hr: 0, snow_in_per_hr: 0 }
  }
}

/** Remove the forecast from the listed checkpoints (unknown, not calm). */
export function setUnknown(route: Route, checkpointIndexes: number[]): void {
  for (const i of checkpointIndexes) {
    route.checkpoints[i].weather = null
    route.checkpoints[i].risk = null
  }
}
