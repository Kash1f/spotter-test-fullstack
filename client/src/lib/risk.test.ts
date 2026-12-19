import { describe, expect, it } from 'vitest'
import { realResponse, riskOf, setLevel, setUnknown } from '../test/fixtures'
import { RISK_LABEL, RISK_LEVELS, drivingHazards, riskRank, summarizeRoute, worstLevel } from './risk'

describe('risk levels', () => {
  it('are ordered from Low to No travel', () => {
    expect(RISK_LEVELS).toEqual(['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO_TRAVEL'])
    expect(RISK_LEVELS.map(riskRank)).toEqual([0, 1, 2, 3, 4])
  })

  it('have a readable label for every level', () => {
    for (const level of RISK_LEVELS) expect(RISK_LABEL[level].length).toBeGreaterThan(0)
    expect(RISK_LABEL.NO_TRAVEL).toBe('No travel')
  })
})

describe('worstLevel', () => {
  it('picks the most dangerous level', () => {
    expect(worstLevel(['LOW', 'SEVERE', 'MODERATE'])).toBe('SEVERE')
    expect(worstLevel(['NO_TRAVEL', 'SEVERE'])).toBe('NO_TRAVEL')
  })

  it('is null for an empty list (nothing known is not "Low")', () => {
    expect(worstLevel([])).toBeNull()
  })
})

describe('summarizeRoute (real Dallas to Denver response)', () => {
  it('counts a calm real route as all Low with nothing unknown', () => {
    const route = realResponse().routes[0]
    const summary = summarizeRoute(route)
    expect(summary.worst).toBe('LOW')
    expect(summary.counts.LOW).toBe(route.checkpoints.length)
    expect(summary.unknownCheckpoints).toBe(0)
  })

  it('reports the worst level and counts each level', () => {
    const route = realResponse().routes[0]
    setLevel(route, [3, 4], 'SEVERE')
    setLevel(route, [10], 'HIGH')
    const summary = summarizeRoute(route)
    expect(summary.worst).toBe('SEVERE')
    expect(summary.counts.SEVERE).toBe(2)
    expect(summary.counts.HIGH).toBe(1)
    expect(summary.counts.LOW).toBe(route.checkpoints.length - 3)
  })

  it('counts unknown checkpoints separately and never as Low', () => {
    const route = realResponse().routes[0]
    setUnknown(route, [0, 1, 2])
    const summary = summarizeRoute(route)
    expect(summary.unknownCheckpoints).toBe(3)
    expect(summary.counts.LOW).toBe(route.checkpoints.length - 3)
  })

  it('has no worst level when every checkpoint is unknown', () => {
    const route = realResponse().routes[0]
    setUnknown(route, route.checkpoints.map((c) => c.index))
    expect(summarizeRoute(route).worst).toBeNull()
  })
})

describe('drivingHazards', () => {
  it('is empty for Low', () => {
    expect(drivingHazards(riskOf('LOW'))).toEqual([])
  })

  it('names the hazard(s) that produce the overall level', () => {
    expect(drivingHazards(riskOf('SEVERE', { wind_level: 'SEVERE' }))).toEqual(['wind'])
    expect(drivingHazards(riskOf('HIGH', { wind_level: 'MODERATE', rain_level: 'HIGH' }))).toEqual(['rain'])
    expect(drivingHazards(riskOf('HIGH', { wind_level: 'HIGH', snow_level: 'HIGH' }))).toEqual(['wind', 'snow'])
  })
})
