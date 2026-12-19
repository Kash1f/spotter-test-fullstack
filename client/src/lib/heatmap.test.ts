import { describe, expect, it } from 'vitest'
import { realResponse } from '../test/fixtures'
import hazardous from '../test/fixtures/analyze-denver-sacramento.json'
import type { AnalyzeResponse } from '../types/api'
import {
  HEAT_WEIGHT,
  heatStatus,
  clampHour,
  describeHourSummary,
  formatHourLabel,
  heatmapPoints,
  hourOffsetLabel,
  hourTime,
  levelAtHour,
  summarizeHour,
  tickHours,
} from './heatmap'

/** A response whose checkpoint `i` of route 0 has the given 49-hour string. */
function withPatterns(patterns: Record<number, string>) {
  const data = realResponse()
  for (const [i, pattern] of Object.entries(patterns)) data.routes[0].checkpoints[Number(i)].risk_by_hour = pattern
  return data
}
const pad = (s: string) => s.padEnd(49, '0')

describe('levelAtHour', () => {
  it('reads the digit for the hour', () => {
    const s = pad('01234')
    expect([0, 1, 2, 3, 4].map((h) => levelAtHour(s, h))).toEqual(['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO_TRAVEL'])
  })
  it('returns null for "-" (no forecast), never Low, and for an hour past the end', () => {
    expect(levelAtHour('0-1', 1)).toBeNull()
    expect(levelAtHour('012', 7)).toBeNull()
  })
})

describe('clampHour', () => {
  it('keeps the hour inside 0..last', () => {
    expect(clampHour(-3, 49)).toBe(0)
    expect(clampHour(60, 49)).toBe(48)
    expect(clampHour(12.4, 49)).toBe(12)
    expect(clampHour(Number.NaN, 49)).toBe(0)
  })
})

describe('heatmapPoints', () => {
  it('leaves out Low and unknown points, so calm weather does not glow', () => {
    const data = withPatterns({ 0: pad('0'), 1: pad('2'), 2: pad('-') })
    const pts = heatmapPoints([data.routes[0]], 0)
    expect(pts.features).toHaveLength(1 + countHot(data.routes[0], 0, 1, 2))
  })

  it('weights points by level, with the right coordinates', () => {
    const data = withPatterns({ 0: pad('1'), 1: pad('3'), 2: pad('4') })
    const pts = heatmapPoints([data.routes[0]], 0).features
    const byWeight = pts.map((f) => f.properties.weight)
    expect(byWeight.slice(0, 3)).toEqual([HEAT_WEIGHT.MODERATE, HEAT_WEIGHT.SEVERE, HEAT_WEIGHT.NO_TRAVEL])
    const first = data.routes[0].checkpoints[0]
    expect(pts[0].geometry.coordinates).toEqual([first.lon, first.lat])
  })

  it('uses the chosen hour', () => {
    const data = withPatterns({ 0: pad('0000000003') })
    expect(heatmapPoints([data.routes[0]], 2).features.filter((f) => f.properties.weight > 0)).toHaveLength(0)
    expect(heatmapPoints([data.routes[0]], 9).features[0].properties.weight).toBe(HEAT_WEIGHT.SEVERE)
  })

  it('covers every route, not only one', () => {
    const data = realResponse()
    for (const route of data.routes) route.checkpoints[0].risk_by_hour = pad('3')
    expect(heatmapPoints(data.routes, 0).features.length).toBeGreaterThanOrEqual(2)
  })

  it('is empty for no routes', () => {
    expect(heatmapPoints([], 0).features).toEqual([])
  })
})

/** How many of the given checkpoint indexes (other than the first set one) are hot at `hour`. */
function countHot(route: ReturnType<typeof realResponse>['routes'][number], hour: number, ...skip: number[]) {
  return route.checkpoints.filter((c, i) => !skip.includes(i) && heatLevel(c.risk_by_hour, hour)).length
}
function heatLevel(s: string, hour: number) {
  const level = levelAtHour(s, hour)
  return level !== null && HEAT_WEIGHT[level] > 0
}

describe('hour labels', () => {
  const start = '2026-12-21T08:00:00Z'
  it('computes the clock time of an hour', () => {
    expect(hourTime(start, 9).toISOString()).toBe('2026-12-21T17:00:00.000Z')
    expect(formatHourLabel(start, 9, 'UTC')).toMatch(/^Mon,? 5:00 PM$/)
  })
  it('describes the offset in words', () => {
    expect(hourOffsetLabel(0)).toBe('At departure')
    expect(hourOffsetLabel(1)).toBe('1 hour after departure')
    expect(hourOffsetLabel(9)).toBe('9 hours after departure')
  })
  it('places ticks at 0, 12, 24, 36 and 48 for 49 hours', () => {
    expect(tickHours(49)).toEqual([0, 12, 24, 36, 48])
  })
})

describe('heatStatus', () => {
  it("says 'calm' when everything with a forecast is Low, so an empty map is explained", () => {
    expect(heatStatus(withPatterns({ 0: pad('0') }).routes, 0)).toBe('calm')
  })
  it("says 'glow' as soon as one checkpoint is Moderate or worse, and agrees with heatmapPoints", () => {
    const data = withPatterns({ 0: pad('1') })
    expect(heatStatus(data.routes, 0)).toBe('glow')
    expect(heatmapPoints(data.routes, 0).features.length).toBeGreaterThan(0)
  })
  it("says 'no-forecast' (not calm) when no checkpoint has a forecast at that hour", () => {
    const data = realResponse()
    for (const r of data.routes) for (const c of r.checkpoints) c.risk_by_hour = '-'.repeat(49)
    expect(heatStatus(data.routes, 5)).toBe('no-forecast')
  })
})

describe('summarizeHour and describeHourSummary', () => {
  it('counts checkpoints at Moderate or worse (what the heatmap draws), known and unknown', () => {
    const data = withPatterns({ 0: pad('2'), 1: pad('4'), 2: pad('1'), 3: pad('-'), 4: pad('0') })
    const route = data.routes[0]
    const summary = summarizeHour(route.checkpoints.slice(0, 5), 0)
    // High, No Travel and Moderate glow; Low does not; '-' is unknown
    expect(summary).toEqual({ elevated: 3, known: 4, unknown: 1, worst: 'NO_TRAVEL' })
  })
  it('words it, including the unknown and the no-forecast cases', () => {
    expect(describeHourSummary('A', { elevated: 2, known: 10, unknown: 1, worst: 'HIGH' })).toBe(
      'Route A: 2 of 10 checkpoints at Moderate or worse. 1 with no forecast.',
    )
    expect(describeHourSummary('B', { elevated: 0, known: 5, unknown: 0, worst: 'LOW' })).toBe(
      'Route B: no checkpoints at Moderate or worse.',
    )
    expect(describeHourSummary('C', { elevated: 0, known: 0, unknown: 5, worst: null })).toBe(
      'No forecast for Route C at this time.',
    )
  })
})

// A REAL response with real hazards: Denver to Sacramento (45,000 lb), live forecast captured on
// 2026-12-20 through the real backend. Its forecast has Severe checkpoint-hours (wind) at some
// hours, so this is the only test that runs the heatmap code on real non-calm data.
describe('real hazardous forecast (Denver to Sacramento)', () => {
  const data = hazardous.response as unknown as AnalyzeResponse

  it('has real Severe hours somewhere in the 48 h', () => {
    const severe = data.routes.flatMap((r) => r.checkpoints).filter((c) => c.risk_by_hour.includes('3'))
    expect(severe.length).toBeGreaterThan(0)
  })

  it('draws a glow at an hour with Severe checkpoints, and a Severe point weighs more than a High one', () => {
    const hours = Array.from({ length: data.heatmap_hours }, (_, h) => h)
    const hourWithSevere = hours.find((h) => data.routes.some((r) => r.checkpoints.some((c) => c.risk_by_hour[h] === '3')))
    expect(hourWithSevere).toBeDefined()
    const weights = heatmapPoints(data.routes, hourWithSevere!).features.map((f) => f.properties.weight)
    expect(weights).toContain(HEAT_WEIGHT.SEVERE)
    expect(HEAT_WEIGHT.SEVERE).toBeGreaterThan(HEAT_WEIGHT.HIGH)
  })

  it('never draws Low or unknown hours', () => {
    for (const h of [0, 12, 24, 36, 48]) {
      for (const f of heatmapPoints(data.routes, h).features) expect(f.properties.weight).toBeGreaterThan(0)
    }
  })

  it('every checkpoint string covers all 49 hours', () => {
    for (const r of data.routes) for (const c of r.checkpoints) expect(c.risk_by_hour).toHaveLength(data.heatmap_hours)
  })
})
