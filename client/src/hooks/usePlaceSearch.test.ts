import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import * as trips from '../api/trips'
import type { Place } from '../types/api'
import { MIN_QUERY_LENGTH, SEARCH_DELAY_MS, usePlaceSearch } from './usePlaceSearch'

vi.mock('../api/trips')
const searchPlaces = vi.mocked(trips.searchPlaces)

const dallas: Place = { name: 'Dallas', label: 'Dallas, Texas, United States', lat: 32.78, lon: -96.8 }
const denver: Place = { name: 'Denver', label: 'Denver, Colorado, United States', lat: 39.74, lon: -104.99 }

beforeEach(() => {
  vi.useFakeTimers()
  searchPlaces.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

async function typeAndWait(ms = SEARCH_DELAY_MS) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

describe('usePlaceSearch', () => {
  it('starts idle and does not search for short text', async () => {
    const { result } = renderHook(() => usePlaceSearch('D'))
    await typeAndWait()
    expect(MIN_QUERY_LENGTH).toBe(2)
    expect(result.current).toEqual({ status: 'idle', places: [], error: null })
    expect(searchPlaces).not.toHaveBeenCalled()
  })

  it('waits for typing to pause before searching', async () => {
    searchPlaces.mockResolvedValue([dallas])
    renderHook(() => usePlaceSearch('Dal'))
    await typeAndWait(SEARCH_DELAY_MS - 1)
    expect(searchPlaces).not.toHaveBeenCalled()
    await typeAndWait(1)
    expect(searchPlaces).toHaveBeenCalledTimes(1)
    expect(searchPlaces).toHaveBeenCalledWith('Dal', expect.any(AbortSignal))
  })

  it('searches once for a burst of keystrokes (debounce)', async () => {
    searchPlaces.mockResolvedValue([dallas])
    const { rerender } = renderHook(({ q }) => usePlaceSearch(q), { initialProps: { q: 'Da' } })
    await typeAndWait(100)
    rerender({ q: 'Dal' })
    await typeAndWait(100)
    rerender({ q: 'Dall' })
    await typeAndWait(SEARCH_DELAY_MS)
    expect(searchPlaces).toHaveBeenCalledTimes(1)
    expect(searchPlaces).toHaveBeenCalledWith('Dall', expect.any(AbortSignal))
  })

  it('returns the places once loaded', async () => {
    searchPlaces.mockResolvedValue([dallas, denver])
    const { result } = renderHook(() => usePlaceSearch('Dal'))
    await typeAndWait()
    expect(result.current).toEqual({ status: 'ready', places: [dallas, denver], error: null })
  })

  it('trims the text and ignores whitespace-only input', async () => {
    searchPlaces.mockResolvedValue([dallas])
    renderHook(() => usePlaceSearch('  Dal  '))
    await typeAndWait()
    expect(searchPlaces).toHaveBeenCalledWith('Dal', expect.any(AbortSignal))

    searchPlaces.mockClear()
    renderHook(() => usePlaceSearch('     '))
    await typeAndWait()
    expect(searchPlaces).not.toHaveBeenCalled()
  })

  it('does not search while disabled (a place is already chosen)', async () => {
    renderHook(() => usePlaceSearch('Dallas, Texas', false))
    await typeAndWait()
    expect(searchPlaces).not.toHaveBeenCalled()
  })

  it('clears the list when the text becomes too short', async () => {
    searchPlaces.mockResolvedValue([dallas])
    const { result, rerender } = renderHook(({ q }) => usePlaceSearch(q), { initialProps: { q: 'Dal' } })
    await typeAndWait()
    expect(result.current.places).toHaveLength(1)
    rerender({ q: 'D' })
    expect(result.current).toEqual({ status: 'idle', places: [], error: null })
  })

  it('never shows suggestions that belong to an earlier query', async () => {
    searchPlaces.mockResolvedValueOnce([dallas])
    const { result, rerender } = renderHook(({ q }) => usePlaceSearch(q), { initialProps: { q: 'Dal' } })
    await typeAndWait()
    expect(result.current.places).toEqual([dallas])

    searchPlaces.mockResolvedValueOnce([denver])
    rerender({ q: 'Den' }) // new text, answer not back yet
    expect(result.current).toEqual({ status: 'loading', places: [], error: null })
    await typeAndWait()
    expect(result.current.places).toEqual([denver])

    rerender({ q: 'Dal' }) // back to the first text: it must be searched again, not replayed from memory
    expect(result.current.status).toBe('loading')
  })

  it('shows an error message and no places when the search fails', async () => {
    searchPlaces.mockRejectedValue(new ApiError('Too many requests. Try again in 20 seconds.', 429, 'rate_limited'))
    const { result } = renderHook(() => usePlaceSearch('Dal'))
    await typeAndWait()
    expect(result.current).toEqual({
      status: 'error',
      places: [],
      error: 'Too many requests. Try again in 20 seconds.',
    })
  })

  it('cancels the previous request and ignores its late answer', async () => {
    const signals: AbortSignal[] = []
    const resolvers: ((places: Place[]) => void)[] = []
    searchPlaces.mockImplementation((_query, signal) => {
      signals.push(signal as AbortSignal)
      return new Promise((resolve) => resolvers.push(resolve))
    })

    const { result, rerender } = renderHook(({ q }) => usePlaceSearch(q), { initialProps: { q: 'Da' } })
    await typeAndWait() // first search starts, still pending
    rerender({ q: 'Den' })
    await typeAndWait() // second search starts
    expect(signals[0].aborted).toBe(true)

    await act(async () => resolvers[1]([denver]))
    await act(async () => resolvers[0]([dallas])) // the stale answer arrives last
    expect(result.current.places).toEqual([denver])
  })
})
