import { describe, expect, it } from 'vitest'
import { realResponse } from '../test/fixtures'
import { avgRiskLevel } from './risk'
import { leadStat, ordinal, plural, routeLetter, routesByRank } from './routes'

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

describe('avgRiskLevel', () => {
  it('maps the 0-4 average to the nearest level', () => {
    expect(avgRiskLevel(0.36)).toBe('LOW')
    expect(avgRiskLevel(0.5)).toBe('MODERATE')
    expect(avgRiskLevel(2.4)).toBe('HIGH')
    expect(avgRiskLevel(4)).toBe('NO_TRAVEL')
    expect(avgRiskLevel(null)).toBeNull()
  })
})
