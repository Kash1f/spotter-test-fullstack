import { describe, expect, it } from 'vitest'
import type { Place } from '../types/api'
import { MAX_LOAD_LB, parseLoad, validateTrip, type TripFormValues } from './validation'

const dallas: Place = { name: 'Dallas', label: 'Dallas, Texas, United States', lat: 32.7767, lon: -96.797 }
const denver: Place = { name: 'Denver', label: 'Denver, Colorado, United States', lat: 39.7392, lon: -104.9903 }

function values(overrides: Partial<TripFormValues> = {}): TripFormValues {
  return { origin: dallas, destination: denver, departure: '2026-12-21T08:00', loadLb: '45000', interval: 25, ...overrides }
}

describe('parseLoad', () => {
  it.each([
    ['45000', 45000],
    ['45,000', 45000],
    [' 1200 ', 1200],
    ['0', 0],
    ['12.5', 12.5],
  ])('%j -> %d', (text, expected) => {
    expect(parseLoad(text)).toBe(expected)
  })

  it.each(['', '   ', 'abc', '12abc', 'NaN', 'Infinity'])('%j -> null', (text) => {
    expect(parseLoad(text)).toBeNull()
  })
})

describe('validateTrip', () => {
  it('builds the exact request the backend expects', () => {
    const { errors, request } = validateTrip(values())
    expect(errors).toEqual({})
    expect(request).not.toBeNull()
    expect(request).toMatchObject({
      origin: { lat: 32.7767, lon: -96.797, label: 'Dallas, Texas, United States' },
      destination: { lat: 39.7392, lon: -104.9903 },
      load_lb: 45000,
      interval_miles: 25,
    })
    expect(request?.departure_time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  })

  it('requires a chosen origin and destination', () => {
    const { errors, request } = validateTrip(values({ origin: null, destination: null }))
    expect(errors.origin).toMatch(/suggestions/)
    expect(errors.destination).toMatch(/suggestions/)
    expect(request).toBeNull()
  })

  it('rejects the same place for both ends', () => {
    expect(validateTrip(values({ destination: dallas })).errors.destination).toMatch(/different/)
  })

  it('rejects an unusable departure', () => {
    expect(validateTrip(values({ departure: '' })).errors.departure).toBeDefined()
    expect(validateTrip(values({ departure: 'soon' })).errors.departure).toBeDefined()
  })

  it('requires a load, within range', () => {
    expect(validateTrip(values({ loadLb: '' })).errors.loadLb).toMatch(/Enter the load/)
    expect(validateTrip(values({ loadLb: 'heavy' })).errors.loadLb).toMatch(/Enter the load/)
    expect(validateTrip(values({ loadLb: '-5' })).errors.loadLb).toMatch(/between 0 and/)
    expect(validateTrip(values({ loadLb: String(MAX_LOAD_LB + 1) })).errors.loadLb).toMatch(/between 0 and/)
  })

  it('accepts the load limits themselves', () => {
    expect(validateTrip(values({ loadLb: '0' })).request?.load_lb).toBe(0)
    expect(validateTrip(values({ loadLb: String(MAX_LOAD_LB) })).request?.load_lb).toBe(MAX_LOAD_LB)
  })

  it('reports every problem at once, not just the first', () => {
    const { errors } = validateTrip(values({ origin: null, departure: '', loadLb: '' }))
    expect(Object.keys(errors).sort()).toEqual(['departure', 'loadLb', 'origin'])
  })

  it.each([10, 25, 50] as const)('passes interval %d through', (interval) => {
    expect(validateTrip(values({ interval })).request?.interval_miles).toBe(interval)
  })
})
