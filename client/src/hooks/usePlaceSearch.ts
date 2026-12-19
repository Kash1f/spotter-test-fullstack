import { useEffect, useState } from 'react'
import { isAbortError } from '../api/client'
import { searchPlaces } from '../api/trips'
import { toFailure } from '../lib/errors'
import type { Place } from '../types/api'

export type PlaceSearchStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface PlaceSearchState {
  status: PlaceSearchStatus
  places: Place[]
  error: string | null
}

const IDLE: PlaceSearchState = { status: 'idle', places: [], error: null }
const SEARCHING: PlaceSearchState = { status: 'loading', places: [], error: null }

export const SEARCH_DELAY_MS = 300
export const MIN_QUERY_LENGTH = 2

interface Settled {
  /** The (trimmed) text this answer belongs to. */
  query: string
  state: PlaceSearchState
}

/**
 * Debounced place search. Waits until typing pauses, skips short text, and cancels the
 * previous request, so a slow old answer cannot replace a newer one. This also keeps
 * us well inside the backend's geocode rate limit. Results are never stored, and an
 * answer is only shown for the exact text it was fetched for, so stale suggestions
 * from an earlier query can never be picked by mistake.
 */
export function usePlaceSearch(query: string, enabled = true): PlaceSearchState {
  const [settled, setSettled] = useState<Settled | null>(null)
  const text = query.trim()
  const active = enabled && text.length >= MIN_QUERY_LENGTH

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const places = await searchPlaces(text, controller.signal)
        if (!controller.signal.aborted) setSettled({ query: text, state: { status: 'ready', places, error: null } })
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted) return
        setSettled({ query: text, state: { status: 'error', places: [], error: toFailure(error).message } })
      }
    }, SEARCH_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [text, active])

  if (!active) return IDLE
  return settled !== null && settled.query === text ? settled.state : SEARCHING
}
