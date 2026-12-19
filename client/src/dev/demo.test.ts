import { describe, expect, it } from 'vitest'
import { iconFor } from '../lib/mapData'
import { demoHazard } from './demo'

describe('demoHazard (dev-only constructed data)', () => {
  const { response } = demoHazard()
  const icons = new Set(response.routes.flatMap((r) => r.checkpoints.map(iconFor)))

  it('has three routes with route A recommended and rank 1', () => {
    expect(response.routes).toHaveLength(3)
    const best = response.routes.find((r) => r.recommended)!
    expect(best.index).toBe(0)
    expect(best.rank).toBe(1)
    expect(response.recommended_index).toBe(0)
  })

  it('has a 49-hour pattern per checkpoint whose danger moves along the route over time', () => {
    expect(response.heatmap_hours).toBe(49)
    const route = response.routes[0]
    expect(route.checkpoints.every((c) => c.risk_by_hour.length === 49)).toBe(true)
    const hotFirst = (hour: number) => route.checkpoints.findIndex((c) => Number(c.risk_by_hour[hour]) >= 2)
    expect(hotFirst(40)).toBeGreaterThan(hotFirst(2)) // the storm has moved
    expect(route.checkpoints[0].risk_by_hour.endsWith('----')).toBe(true) // the forecast ends
  })

  it('shows every level and an unknown checkpoint, so each map symbol can be inspected', () => {
    for (const icon of ['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO_TRAVEL', 'UNKNOWN'] as const) {
      expect(icons.has(icon)).toBe(true)
    }
  })
})
