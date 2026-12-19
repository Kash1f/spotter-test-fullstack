import { useCallback, useEffect, useReducer, useRef } from 'react'
import { analyzeTrip } from '../api/trips'
import { isAbortError } from '../api/client'
import { toFailure, type Failure } from '../lib/errors'
import type { AnalyzeRequest, AnalyzeResponse } from '../types/api'

export type AnalysisState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: AnalyzeResponse }
  | { status: 'error'; error: Failure }

export type AnalysisAction =
  | { type: 'start' }
  | { type: 'succeed'; data: AnalyzeResponse }
  | { type: 'fail'; error: Failure }
  | { type: 'reset' }

export const initialAnalysisState: AnalysisState = { status: 'idle' }

/**
 * The page's request lifecycle as a tiny state machine. A result or an error is only
 * accepted while we are still loading, so a late answer can never overwrite a reset
 * or replace a newer request's state.
 */
export function analysisReducer(state: AnalysisState, action: AnalysisAction): AnalysisState {
  switch (action.type) {
    case 'start':
      return { status: 'loading' }
    case 'succeed':
      return state.status === 'loading' ? { status: 'success', data: action.data } : state
    case 'fail':
      return state.status === 'loading' ? { status: 'error', error: action.error } : state
    case 'reset':
      return initialAnalysisState
  }
}

export function useAnalysis() {
  const [state, dispatch] = useReducer(analysisReducer, initialAnalysisState)
  const controllerRef = useRef<AbortController | null>(null)

  // Leaving the page cancels whatever is in flight.
  useEffect(() => () => controllerRef.current?.abort(), [])

  const run = useCallback(async (request: AnalyzeRequest) => {
    controllerRef.current?.abort() // a newer request replaces the older one
    const controller = new AbortController()
    controllerRef.current = controller
    dispatch({ type: 'start' })
    try {
      const data = await analyzeTrip(request, controller.signal)
      if (!controller.signal.aborted) dispatch({ type: 'succeed', data })
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) return
      dispatch({ type: 'fail', error: toFailure(error) })
    }
  }, [])

  const reset = useCallback(() => {
    controllerRef.current?.abort()
    dispatch({ type: 'reset' })
  }, [])

  /** Show a ready-made result without a request (the dev-only demo mode). */
  const inject = useCallback((data: AnalyzeResponse) => {
    controllerRef.current?.abort()
    dispatch({ type: 'start' })
    dispatch({ type: 'succeed', data })
  }, [])

  return { state, run, reset, inject }
}
