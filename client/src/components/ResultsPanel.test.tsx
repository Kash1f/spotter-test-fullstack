import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { AnalysisState } from '../hooks/useAnalysis'
import { realResponse } from '../test/fixtures'
import type { AnalyzeResponse, Route } from '../types/api'
import { ResultsPanel } from './ResultsPanel'

function show(state: AnalysisState, handlers: { onRetry?: () => void; onEdit?: () => void } = {}) {
  return render(<ResultsPanel state={state} onRetry={handlers.onRetry ?? vi.fn()} onEdit={handlers.onEdit ?? vi.fn()} />)
}
const success = (data: AnalyzeResponse): AnalysisState => ({ status: 'success', data })

/** The real two-route response plus a third route (copy of the second) with its own metrics. */
function threeRoutes(): AnalyzeResponse {
  const data = realResponse()
  const third: Route = structuredClone(data.routes[1])
  third.index = 2
  third.rank = 3
  third.metrics.severe_miles = 22
  data.routes.push(third)
  data.routes[1].metrics.high_miles = 31
  return data
}

describe('ResultsPanel', () => {
  it('invites the user to enter a trip when idle', () => {
    show({ status: 'idle' })
    expect(screen.getByRole('heading', { name: /enter a trip/i })).toBeTruthy()
  })

  it('announces loading as a status and shows no results', () => {
    show({ status: 'loading' })
    expect(screen.getByRole('status').textContent).toMatch(/checking weather/i)
    expect(screen.queryByText('Recommended')).toBeNull()
  })

  it('shows the error with retry and edit actions', async () => {
    const onRetry = vi.fn()
    const onEdit = vi.fn()
    show({ status: 'error', error: { message: 'The routing service is unavailable.', code: 'service_unavailable' } }, { onRetry, onEdit })
    expect(screen.getByRole('alert').textContent).toContain('The routing service is unavailable.')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await userEvent.click(screen.getByRole('button', { name: 'Edit trip' }))
    expect(onRetry).toHaveBeenCalledOnce()
    expect(onEdit).toHaveBeenCalledOnce()
  })

  it('shows the recommended route, the backend warning and the other route (real response)', () => {
    show(success(realResponse()))
    const card = screen.getByRole('region', { name: /recommended: route a/i })
    expect(within(card).getByText('Recommended')).toBeTruthy()
    expect(within(card).getByText('0 Severe miles, 0 High miles')).toBeTruthy()
    expect(within(card).getByText('808 mi')).toBeTruthy()
    expect(screen.getByText('Only 2 routes available for this trip.')).toBeTruthy()
    expect(screen.getByText('Route B')).toBeTruthy()
    expect(screen.getByText(/2nd/)).toBeTruthy()
  })

  it('lists other routes in rank order', () => {
    show(success(threeRoutes()))
    const others = within(screen.getByRole('list', { name: 'Other routes' }))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
    expect(others[0]).toContain('Route B')
    expect(others[1]).toContain('Route C')
  })

  it('shows unscored miles instead of calling them low risk, and offers a weather retry', async () => {
    const data = realResponse()
    data.routes[0].metrics.unknown_miles = 75
    const onRetry = vi.fn()
    show(success(data), { onRetry })
    expect(screen.getByText(/Weather missing for part of Route A/)).toBeTruthy()
    expect(screen.getByText('Unscored')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Retry weather' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('shows "No forecast" for the average when nothing was scored', () => {
    const data = realResponse()
    data.routes[0].metrics.avg_risk = null
    show(success(data))
    expect(screen.getByText('No forecast')).toBeTruthy()
  })

  it('does not recommend any route when every route has No Travel miles', () => {
    const data = threeRoutes()
    data.recommended_has_no_travel = true
    for (const route of data.routes) route.metrics.no_travel_miles = 25
    show(success(data))
    expect(screen.getByText('No route is clear')).toBeTruthy()
    expect(screen.queryByText('Recommended')).toBeNull()
    expect(screen.getByText('Ranked, best first')).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Ranked routes' })).getAllByRole('listitem')).toHaveLength(3)
  })
})
