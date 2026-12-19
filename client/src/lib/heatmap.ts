import type { Checkpoint, Route, RiskLevelName } from '../types/api'
import { RISK_LEVELS } from './risk'
import type { FeatureCollection } from './mapData'

// The heatmap slider: pure helpers. The server classifies every forecast hour (see
// server/trips/domain/heatmap.py); the browser only reads the digits, so no risk rules live here.

export const UNKNOWN_HOUR = '-'

/**
 * How strongly a level glows on the heatmap. Low is 0 on purpose: calm weather must not light up.
 * Unknown hours are left out entirely (nothing is drawn for them).
 */
export const HEAT_WEIGHT: Record<RiskLevelName, number> = {
  LOW: 0,
  MODERATE: 0.25,
  HIGH: 0.5,
  SEVERE: 0.75,
  NO_TRAVEL: 1,
}

/** The level at one hour of a `risk_by_hour` string; null = no forecast (or hour out of range). */
export function levelAtHour(riskByHour: string, hour: number): RiskLevelName | null {
  const char = riskByHour[hour]
  if (char === undefined || char === UNKNOWN_HOUR) return null
  return RISK_LEVELS[Number(char)] ?? null
}

export function clampHour(hour: number, totalHours: number): number {
  if (!Number.isFinite(hour)) return 0
  return Math.min(Math.max(0, Math.round(hour)), Math.max(0, totalHours - 1))
}

export interface HeatFeature {
  type: 'Feature'
  properties: { weight: number }
  geometry: { type: 'Point'; coordinates: [number, number] }
}

/**
 * Points that should glow at this forecast hour, across ALL routes (the heatmap shows the whole
 * corridor, not only the selected route). Low and unknown points are left out.
 */
export function heatmapPoints(routes: readonly Route[], hour: number): FeatureCollection<HeatFeature> {
  const features: HeatFeature[] = []
  for (const route of routes) {
    for (const checkpoint of route.checkpoints) {
      const level = levelAtHour(checkpoint.risk_by_hour, hour)
      if (level === null) continue
      const weight = HEAT_WEIGHT[level]
      if (weight === 0) continue
      features.push({
        type: 'Feature',
        properties: { weight },
        geometry: { type: 'Point', coordinates: [checkpoint.lon, checkpoint.lat] },
      })
    }
  }
  return { type: 'FeatureCollection', features }
}

export type HeatStatus = 'glow' | 'calm' | 'no-forecast'

/**
 * Why the map would be empty, so the page can say so instead of looking broken:
 * 'glow' = something at Moderate or worse (the glow is drawn), 'calm' = every checkpoint with a
 * forecast is Low, 'no-forecast' = no checkpoint of any route has a forecast at this hour.
 */
export function heatStatus(routes: readonly Route[], hour: number): HeatStatus {
  let known = false
  for (const route of routes) {
    for (const checkpoint of route.checkpoints) {
      const level = levelAtHour(checkpoint.risk_by_hour, hour)
      if (level === null) continue
      known = true
      if (HEAT_WEIGHT[level] > 0) return 'glow'
    }
  }
  return known ? 'calm' : 'no-forecast'
}

/** The moment slider hour `hour` refers to. */
export function hourTime(heatmapStart: string, hour: number): Date {
  return new Date(new Date(heatmapStart).getTime() + hour * 3_600_000)
}

/** "Sun 3:00 PM" in the browser's timezone (or the given one). */
export function formatHourLabel(heatmapStart: string, hour: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone }).format(
    hourTime(heatmapStart, hour),
  )
}

/** "Departure" for hour 0, otherwise "+9 h". */
export function hourOffsetLabel(hour: number): string {
  return hour === 0 ? 'At departure' : `${hour} hour${hour === 1 ? '' : 's'} after departure`
}

export const tickHours = (totalHours: number): number[] => {
  const last = totalHours - 1
  return [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * last))
}

export interface HourSummary {
  /** Checkpoints at Moderate or worse at this hour: exactly the ones the heatmap draws. */
  elevated: number
  /** Checkpoints with a forecast at this hour. */
  known: number
  /** Checkpoints with NO forecast at this hour. */
  unknown: number
  worst: RiskLevelName | null
}

/** What the heatmap hour looks like along one route (a text alternative to the colours). */
export function summarizeHour(checkpoints: readonly Checkpoint[], hour: number): HourSummary {
  let elevated = 0
  let known = 0
  let worst: RiskLevelName | null = null
  for (const checkpoint of checkpoints) {
    const level = levelAtHour(checkpoint.risk_by_hour, hour)
    if (level === null) continue
    known += 1
    if (HEAT_WEIGHT[level] > 0) elevated += 1
    if (worst === null || RISK_LEVELS.indexOf(level) > RISK_LEVELS.indexOf(worst)) worst = level
  }
  return { elevated, known, unknown: checkpoints.length - known, worst }
}

/** One sentence for the slider area. */
export function describeHourSummary(routeLetter: string, summary: HourSummary): string {
  if (summary.known === 0) return `No forecast for Route ${routeLetter} at this time.`
  const base =
    summary.elevated === 0
      ? `Route ${routeLetter}: no checkpoints at Moderate or worse.`
      : `Route ${routeLetter}: ${summary.elevated} of ${summary.known} checkpoints at Moderate or worse.`
  return summary.unknown > 0 ? `${base} ${summary.unknown} with no forecast.` : base
}
