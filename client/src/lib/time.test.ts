import { describe, expect, it } from 'vitest'
import { defaultDepartureValue, formatDuration, formatEta, formatMiles, toDepartureIso } from './time'

describe('toDepartureIso', () => {
  it('returns an explicit-zone ISO string for the local time the user typed', () => {
    const iso = toDepartureIso('2026-12-21T08:00')
    expect(iso).toMatch(/Z$/)
    // Whatever the machine's timezone, the instant must correspond to 08:00 LOCAL time.
    const back = new Date(iso as string)
    expect([back.getFullYear(), back.getMonth(), back.getDate(), back.getHours(), back.getMinutes()]).toEqual([
      2026, 11, 21, 8, 0,
    ])
  })

  it.each(['', 'tomorrow', '2026-12-21', '2026-12-21 08:00', '2026-13-45T25:00', '2026-12-21T08:00:00Z'])(
    'rejects %j',
    (value) => {
      expect(toDepartureIso(value)).toBeNull()
    },
  )
})

describe('defaultDepartureValue', () => {
  it('is the next full hour', () => {
    expect(defaultDepartureValue(new Date(2026, 11, 21, 8, 20))).toBe('2026-12-21T09:00')
    expect(defaultDepartureValue(new Date(2026, 11, 21, 8, 0))).toBe('2026-12-21T09:00')
  })

  it('rolls over midnight and year end', () => {
    expect(defaultDepartureValue(new Date(2026, 11, 31, 23, 30))).toBe('2027-01-01T00:00')
  })

  it('produces something toDepartureIso accepts', () => {
    expect(toDepartureIso(defaultDepartureValue())).not.toBeNull()
  })
})

describe('formatEta', () => {
  it('shows weekday, 12-hour time and the zone', () => {
    const text = formatEta('2026-12-21T08:30:00Z', 'UTC')
    expect(text).toContain('Mon')
    expect(text).toContain('8:30 AM')
    expect(text).toContain('UTC')
  })

  it('converts to the requested timezone', () => {
    expect(formatEta('2026-12-21T08:30:00Z', 'America/Chicago')).toContain('2:30 AM')
  })

  it('returns the input unchanged when it is not a date', () => {
    expect(formatEta('not a date')).toBe('not a date')
  })
})

describe('formatDuration', () => {
  it.each([
    [0, '0 min'],
    [2700, '45 min'],
    [3600, '1 h'],
    [46080, '12 h 48 min'],
    [46110, '12 h 49 min'], // 768.5 min rounds to 769
    [-5, '0 min'],
  ])('%d s -> %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })
})

describe('formatMiles', () => {
  it.each([
    [808.1, '808 mi'],
    [1234.5, '1,235 mi'],
    [0, '0 mi'],
  ])('%d -> %s', (miles, expected) => {
    expect(formatMiles(miles)).toBe(expected)
  })
})
