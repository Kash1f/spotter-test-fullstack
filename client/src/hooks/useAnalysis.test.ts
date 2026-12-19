import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import * as trips from '../api/trips'
import { realRequest, realResponse } from '../test/fixtures'
import type { AnalyzeResponse } from '../types/api'
import { analysisReducer, initialAnalysisState, useAnalysis, type AnalysisState } from './useAnalysis'

vi.mock('../api/trips')
const analyzeTrip = vi.mocked(trips.analyzeTrip)

beforeEach(() => {
  analyzeTrip.mockReset()
})

describe('analysisReducer', () => {
  const data = realResponse()
  const loading: AnalysisState = { status: 'loading' }

  it('moves idle -> loading -> success', () => {
    const started = analysisReducer(initialAnalysisState, { type: 'start' })
    expect(started).toEqual({ status: 'loading' })
    expect(analysisReducer(started, { type: 'succeed', data })).toEqual({ status: 'success', data })
  })

  it('moves loading -> error', () => {
    const error = { message: 'down', code: 'service_unavailable' }
    expect(analysisReducer(loading, { type: 'fail', error })).toEqual({ status: 'error', error })
  })

  it('ignores a late result or error when we are no longer loading', () => {
    expect(analysisReducer(initialAnalysisState, { type: 'succeed', data })).toBe(initialAnalysisState)
    expect(analysisReducer(initialAnalysisState, { type: 'fail', error: { message: 'x', code: 'x' } })).toBe(
      initialAnalysisState,
    )
  })

  it('a new start clears the previous result', () => {
    const success: AnalysisState = { status: 'success', data }
    expect(analysisReducer(success, { type: 'start' })).toEqual({ status: 'loading' })
  })

  it('reset returns to idle from anywhere', () => {
    expect(analysisReducer({ status: 'success', data }, { type: 'reset' })).toEqual({ status: 'idle' })
    expect(analysisReducer(loading, { type: 'reset' })).toEqual({ status: 'idle' })
  })
})

describe('useAnalysis', () => {
  it('starts idle', () => {
    const { result } = renderHook(() => useAnalysis())
    expect(result.current.state).toEqual({ status: 'idle' })
  })

  it('goes loading then success with the data', async () => {
    const data = realResponse()
    let resolve!: (value: AnalyzeResponse) => void
    analyzeTrip.mockReturnValue(new Promise((r) => (resolve = r)))

    const { result } = renderHook(() => useAnalysis())
    act(() => {
      void result.current.run(realRequest)
    })
    expect(result.current.state.status).toBe('loading')

    await act(async () => resolve(data))
    expect(result.current.state).toEqual({ status: 'success', data })
    expect(analyzeTrip).toHaveBeenCalledWith(realRequest, expect.any(AbortSignal))
  })

  it("shows the API error's message and code", async () => {
    analyzeTrip.mockRejectedValue(new ApiError('Try again shortly.', 503, 'service_unavailable'))
    const { result } = renderHook(() => useAnalysis())
    await act(async () => result.current.run(realRequest))
    expect(result.current.state).toEqual({
      status: 'error',
      error: { message: 'Try again shortly.', code: 'service_unavailable' },
    })
  })

  it('a newer request wins even if the older one answers last', async () => {
    const older = realResponse()
    const newer = realResponse()
    newer.warnings = ['this is the newer answer']
    let resolveOlder!: (value: AnalyzeResponse) => void
    analyzeTrip.mockReturnValueOnce(new Promise((r) => (resolveOlder = r)))
    analyzeTrip.mockResolvedValueOnce(newer)

    const { result } = renderHook(() => useAnalysis())
    act(() => {
      void result.current.run(realRequest) // older, still pending
    })
    await act(async () => result.current.run(realRequest)) // newer, resolves at once
    expect(result.current.state).toEqual({ status: 'success', data: newer })

    await act(async () => resolveOlder(older)) // the older answer arrives late
    expect(result.current.state).toEqual({ status: 'success', data: newer })
  })

  it('aborts the earlier request when a newer one starts', async () => {
    const signals: AbortSignal[] = []
    analyzeTrip.mockImplementation((_request, signal) => {
      signals.push(signal as AbortSignal)
      return new Promise(() => {}) // never settles
    })
    const { result } = renderHook(() => useAnalysis())
    act(() => {
      void result.current.run(realRequest)
      void result.current.run(realRequest)
    })
    expect(signals).toHaveLength(2)
    expect(signals[0].aborted).toBe(true)
    expect(signals[1].aborted).toBe(false)
  })

  it('reset cancels the request and ignores its late answer', async () => {
    let signal!: AbortSignal
    let resolve!: (value: AnalyzeResponse) => void
    analyzeTrip.mockImplementation((_request, s) => {
      signal = s as AbortSignal
      return new Promise((r) => (resolve = r))
    })
    const { result } = renderHook(() => useAnalysis())
    act(() => {
      void result.current.run(realRequest)
    })
    act(() => result.current.reset())
    expect(signal.aborted).toBe(true)

    await act(async () => resolve(realResponse()))
    expect(result.current.state).toEqual({ status: 'idle' })
  })

  it('an aborted request is not reported as an error', async () => {
    analyzeTrip.mockRejectedValue(new DOMException('aborted', 'AbortError'))
    const { result } = renderHook(() => useAnalysis())
    await act(async () => result.current.run(realRequest))
    await waitFor(() => expect(result.current.state.status).toBe('loading')) // stays loading, never "error"
  })

  it('cancels the in-flight request when the page unmounts', () => {
    let signal!: AbortSignal
    analyzeTrip.mockImplementation((_request, s) => {
      signal = s as AbortSignal
      return new Promise(() => {})
    })
    const { result, unmount } = renderHook(() => useAnalysis())
    act(() => {
      void result.current.run(realRequest)
    })
    unmount()
    expect(signal.aborted).toBe(true)
  })
})
