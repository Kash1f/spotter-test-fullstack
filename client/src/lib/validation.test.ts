import { describe, expect, it } from 'vitest'
import type { Place } from '../types/api'
import { MAX_LOAD_LB, MAX_DAYS_AHEAD, parseLoad, validateTrip, type TripFormValues } from './validation'

const dallas: Place = { name: 'Dallas', label: 'Dallas, Texas, United States', lat: 32.7767, lon: -96.797 }
const denver: Place = { name: 'Denver', label: 'Denver, Colorado, United States', lat: 39.7392, lon: -104.9903 }

/** A fixed "now" so the tests do not depend on the real date. */
const NOW = new Date('2026-12-20T12:00:00Z')
const check = (v: TripFormValues) => validateTrip(v, NOW)
/** A departure `hours` from NOW, in the form's local-time format. */
function departureIn(hours: number): string {
  const d = new Date(NOW.getTime() + hours * 3_600_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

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
    const { errors, request } = check(values())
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
    const { errors, request } = check(values({ origin: null, destination: null }))
    expect(errors.origin).toMatch(/suggestions/)
    expect(errors.destination).toMatch(/suggestions/)
    expect(request).toBeNull()
  })

  it('rejects the same place for both ends', () => {
    expect(check(values({ destination: dallas })).errors.destination).toMatch(/different/)
  })

  it('rejects an unusable departure', () => {
    expect(check(values({ departure: '' })).errors.departure).toBeDefined()
    expect(check(values({ departure: 'soon' })).errors.departure).toBeDefined()
  })

  it('requires a load, within range', () => {
    expect(check(values({ loadLb: '' })).errors.loadLb).toMatch(/Enter the load/)
    expect(check(values({ loadLb: 'heavy' })).errors.loadLb).toMatch(/Enter the load/)
    expect(check(values({ loadLb: '-5' })).errors.loadLb).toMatch(/between 0 and/)
    expect(check(values({ loadLb: String(MAX_LOAD_LB + 1) })).errors.loadLb).toMatch(/between 0 and/)
  })

  it('accepts the load limits themselves', () => {
    expect(check(values({ loadLb: '0' })).request?.load_lb).toBe(0)
    expect(check(values({ loadLb: String(MAX_LOAD_LB) })).request?.load_lb).toBe(MAX_LOAD_LB)
  })

  it('reports every problem at once, not just the first', () => {
    const { errors } = check(values({ origin: null, departure: '', loadLb: '' }))
    expect(Object.keys(errors).sort()).toEqual(['departure', 'loadLb', 'origin'])
  })

  it.each([10, 25, 50] as const)('passes interval %d through', (interval) => {
    expect(check(values({ interval })).request?.interval_miles).toBe(interval)
  })
})

describe('departure window', () => {
  it('accepts now, a short time ago (grace), and the last forecast day', () => {
    expect(check(values({ departure: departureIn(0) })).errors.departure).toBeUndefined()
    expect(check(values({ departure: departureIn(-0.5) })).errors.departure).toBeUndefined()
    expect(check(values({ departure: departureIn(MAX_DAYS_AHEAD * 24 - 1) })).errors.departure).toBeUndefined()
  })
  it('rejects a departure in the past', () => {
    expect(check(values({ departure: departureIn(-3) })).errors.departure).toMatch(/in the past/)
  })
  it('rejects a departure beyond the forecast reach', () => {
    expect(check(values({ departure: departureIn(MAX_DAYS_AHEAD * 24 + 2) })).errors.departure).toMatch(/14 days/)
  })
})
