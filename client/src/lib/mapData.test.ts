import { describe, expect, it } from 'vitest'
import { realRequest, realResponse, setLevel, setUnknown } from '../test/fixtures'
import {
  boundsOf,
  checkpointId,
  checkpointPoints,
  findCheckpoint,
  iconFor,
  midpointOf,
  requestBounds,
  routeLines,
  routesBounds,
  selectedPoint,
} from './mapData'

describe('routeLines', () => {
  it('makes one line per route in [lon, lat] order and flags the selected one', () => {
    const data = realResponse()
    const lines = routeLines(data.routes, 1)
    expect(lines.features).toHaveLength(2)
    expect(lines.features[0].geometry.coordinates).toEqual(data.routes[0].geometry)
    expect(lines.features.map((f) => f.properties.selected)).toEqual([false, true])
    expect(lines.features.map((f) => f.properties.rank)).toEqual([1, 2])
  })
})

describe('checkpointPoints', () => {
  it('has one point per checkpoint of every route', () => {
    const data = realResponse()
    const total = data.routes.reduce((n, r) => n + r.checkpoints.length, 0)
    expect(checkpointPoints(data.routes).features).toHaveLength(total)
  })

  it('uses the level as the icon, and UNKNOWN (never LOW) when there is no forecast', () => {
    const data = realResponse()
    setLevel(data.routes[0], [1], 'SEVERE')
    setUnknown(data.routes[0], [2])
    const byId = new Map(checkpointPoints(data.routes).features.map((f) => [f.properties.id, f.properties.icon]))
    expect(byId.get(checkpointId(0, 0))).toBe('LOW')
    expect(byId.get(checkpointId(0, 1))).toBe('SEVERE')
    expect(byId.get(checkpointId(0, 2))).toBe('UNKNOWN')
  })

  it('draws more dangerous points on top: higher sort key; unknown lowest', () => {
    // The layer allows overlap, and then MapLibre draws a HIGHER sort key above a lower one.
    const data = realResponse()
    setLevel(data.routes[0], [1], 'NO_TRAVEL')
    setLevel(data.routes[0], [2], 'HIGH')
    setUnknown(data.routes[0], [3])
    const key = (i: number) =>
      checkpointPoints(data.routes).features.find((f) => f.properties.id === checkpointId(0, i))!.properties.sortKey
    expect(key(1)).toBeGreaterThan(key(2))
    expect(key(2)).toBeGreaterThan(key(0)) // HIGH above LOW
    expect(key(3)).toBeLessThan(key(0)) // no forecast never covers a known point
  })

  it("lifts the shown route's points above another route's at the same danger, but never above a hazard", () => {
    const data = realResponse()
    setLevel(data.routes[1], [0], 'SEVERE')
    const key = (route: number, i: number) =>
      checkpointPoints(data.routes, 0).features.find((f) => f.properties.id === checkpointId(route, i))!.properties.sortKey
    expect(key(0, 5)).toBeGreaterThan(key(1, 5)) // both LOW: the shown route wins
    expect(key(1, 0)).toBeGreaterThan(key(0, 5)) // another route's SEVERE still beats a calm shown point
  })

  it('puts the coordinates in [lon, lat] order', () => {
    const data = realResponse()
    const c = data.routes[0].checkpoints[3]
    const f = checkpointPoints(data.routes).features.find((p) => p.properties.id === checkpointId(0, 3))!
    expect(f.geometry.coordinates).toEqual([c.lon, c.lat])
  })
})

describe('selectedPoint', () => {
  it('is empty without a selection and holds exactly the chosen checkpoint otherwise', () => {
    const data = realResponse()
    expect(selectedPoint(data.routes, null).features).toEqual([])
    const picked = selectedPoint(data.routes, { routeIndex: 1, checkpointIndex: 4 })
    expect(picked.features.map((f) => f.properties.id)).toEqual(['1:4'])
  })
})

describe('bounds', () => {
  it('returns null for no points', () => {
    expect(boundsOf([])).toBeNull()
  })
  it('covers every point', () => {
    expect(
      boundsOf([
        [-100, 30],
        [-90, 40],
        [-95, 35],
      ]),
    ).toEqual([
      [-100, 30],
      [-90, 40],
    ])
  })
  it('frames all routes and the trip endpoints', () => {
    const data = realResponse()
    const [[w, s], [e, n]] = routesBounds(data.routes)!
    for (const route of data.routes) {
      for (const [lon, lat] of route.geometry) {
        expect(lon >= w && lon <= e && lat >= s && lat <= n).toBe(true)
      }
    }
    const { origin, destination } = realRequest
    expect(requestBounds(realRequest)).toEqual([
      [Math.min(origin.lon, destination.lon), Math.min(origin.lat, destination.lat)],
      [Math.max(origin.lon, destination.lon), Math.max(origin.lat, destination.lat)],
    ])
  })
})

describe('midpointOf', () => {
  it('handles empty and single-point lines', () => {
    expect(midpointOf([])).toBeNull()
    expect(midpointOf([[1, 2]])).toEqual([1, 2])
  })
  it('finds the middle of a straight line', () => {
    const mid = midpointOf([
      [0, 0],
      [0, 10],
    ])!
    expect(mid[0]).toBeCloseTo(0)
    expect(mid[1]).toBeCloseTo(5)
  })
  it('goes by length, not by number of points', () => {
    // 1 short segment then 1 long one: the halfway point is inside the long one
    const mid = midpointOf([
      [0, 0],
      [0, 1],
      [0, 10],
    ])!
    expect(mid[1]).toBeCloseTo(5)
  })
})

describe('findCheckpoint and iconFor', () => {
  it('finds a checkpoint, and returns null for a stale selection', () => {
    const data = realResponse()
    expect(findCheckpoint(data.routes, { routeIndex: 0, checkpointIndex: 2 })?.checkpoint.index).toBe(2)
    expect(findCheckpoint(data.routes, { routeIndex: 9, checkpointIndex: 2 })).toBeNull()
    expect(findCheckpoint(data.routes, { routeIndex: 0, checkpointIndex: 9999 })).toBeNull()
    expect(findCheckpoint(data.routes, null)).toBeNull()
  })
  it('maps a checkpoint without risk to UNKNOWN', () => {
    const data = realResponse()
    setUnknown(data.routes[0], [0])
    expect(iconFor(data.routes[0].checkpoints[0])).toBe('UNKNOWN')
  })
})
