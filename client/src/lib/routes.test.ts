import { describe, expect, it } from 'vitest'
import { realResponse } from '../test/fixtures'
import type { AnalyzeResponse, Route } from '../types/api'
import { avgRiskLevel } from './risk'
import { explainRecommendation, leadStat, ordinal, plural, routeLetter, routesByRank } from './routes'

/** Two real routes; the tests change their metrics to build each situation. */
function twoRoutes(a: Partial<Route['metrics']>, b: Partial<Route['metrics']>, durations: [number, number] = [100, 200]) {
  const data: AnalyzeResponse = realResponse()
  data.routes[0].metrics = { ...data.routes[0].metrics, ...a }
  data.routes[1].metrics = { ...data.routes[1].metrics, ...b }
  data.routes[0].duration_s = durations[0]
  data.routes[1].duration_s = durations[1]
  return data
}

describe('labels', () => {
  it('names routes A, B, C by provider index', () => {
    expect([0, 1, 2].map(routeLetter)).toEqual(['A', 'B', 'C'])
  })
  it('writes ranks as 1st, 2nd, 3rd', () => {
    expect([1, 2, 3].map(ordinal)).toEqual(['1st', '2nd', '3rd'])
  })
  it('pluralizes', () => {
    expect(plural(1, 'mile')).toBe('1 mile')
    expect(plural(0, 'mile')).toBe('0 miles')
  })
})

describe('routesByRank', () => {
  it('sorts best first without changing the input', () => {
    const data = realResponse()
    data.routes[0].rank = 2
    data.routes[1].rank = 1
    const sorted = routesByRank(data)
    expect(sorted.map((r) => r.index)).toEqual([1, 0])
    expect(data.routes.map((r) => r.index)).toEqual([0, 1])
  })
})

describe('leadStat', () => {
  const base = { no_travel_miles: 0, severe_miles: 0, high_miles: 0, avg_risk: 0, unknown_miles: 0, weather_coverage: 1 }
  it('shows the most serious non-zero measure', () => {
    expect(leadStat({ ...base, no_travel_miles: 25, severe_miles: 18 })).toBe('25 No Travel')
    expect(leadStat({ ...base, severe_miles: 22.4, high_miles: 46 })).toBe('22 Severe')
    expect(leadStat({ ...base, high_miles: 31 })).toBe('31 High')
    expect(leadStat(base)).toBe('0 High')
  })
})

describe('explainRecommendation', () => {
  it('handles a single route', () => {
    const data = realResponse()
    data.routes = [data.routes[0]]
    expect(explainRecommendation(data)).toBe('The only route available.')
  })
  it('names No Travel first when it decides', () => {
    expect(explainRecommendation(twoRoutes({ no_travel_miles: 0 }, { no_travel_miles: 25 }))).toBe('Fewest No Travel miles.')
  })
  it('names Severe when No Travel is level', () => {
    expect(explainRecommendation(twoRoutes({ severe_miles: 0 }, { severe_miles: 22 }))).toBe('Fewest Severe miles.')
  })
  it('names High, and says so when there are no Severe miles', () => {
    expect(explainRecommendation(twoRoutes({ high_miles: 12 }, { high_miles: 31 }))).toBe(
      'Fewest High miles among routes with no Severe miles.',
    )
    expect(explainRecommendation(twoRoutes({ severe_miles: 5, high_miles: 12 }, { severe_miles: 5, high_miles: 31 }))).toBe(
      'Fewest High miles.',
    )
  })
  it('names average risk when miles are level', () => {
    expect(explainRecommendation(twoRoutes({ avg_risk: 0.3 }, { avg_risk: 0.5 }))).toBe('Lowest average risk.')
  })
  it('falls back to travel time on a full tie', () => {
    expect(explainRecommendation(twoRoutes({ avg_risk: 0.3 }, { avg_risk: 0.3 }))).toMatch(/shortest travel time/)
  })
  it('treats differences under the backend 1-mile bucket as a tie', () => {
    // 10.2 vs 10.4 miles both land in bucket 10, so High miles did not decide; average risk did.
    const data = twoRoutes({ high_miles: 10.2, avg_risk: 0.1 }, { high_miles: 10.4, avg_risk: 0.4 })
    expect(explainRecommendation(data)).toBe('Lowest average risk.')
  })
})

describe('avgRiskLevel', () => {
  it('maps the 0-4 average to the nearest level', () => {
    expect(avgRiskLevel(0.36)).toBe('LOW')
    expect(avgRiskLevel(0.5)).toBe('MODERATE')
    expect(avgRiskLevel(2.4)).toBe('HIGH')
    expect(avgRiskLevel(4)).toBe('NO_TRAVEL')
    expect(avgRiskLevel(null)).toBeNull()
  })
})
