import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as trips from './api/trips'
import { ApiError } from './api/client'
import App from './App'
import { realResponse } from './test/fixtures'
import type { Place } from './types/api'

vi.mock('./api/trips')
const searchPlaces = vi.mocked(trips.searchPlaces)
const analyzeTrip = vi.mocked(trips.analyzeTrip)

const dallas: Place = { name: 'Dallas', label: 'Dallas, Texas', lat: 32.78, lon: -96.8 }
const denver: Place = { name: 'Denver', label: 'Denver, Colorado', lat: 39.74, lon: -104.99 }

beforeEach(() => {
  searchPlaces.mockReset()
  analyzeTrip.mockReset()
  searchPlaces.mockImplementation(async (q) => (q.toLowerCase().startsWith('dal') ? [dallas] : [denver]))
})

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  for (const [label, text] of [['From', 'Dal'], ['To', 'Den']] as const) {
    const box = screen.getByRole('combobox', { name: label })
    await user.type(box, text)
    await screen.findByRole('option')
    await user.keyboard('{ArrowDown}{Enter}')
  }
  await user.type(screen.getByLabelText('Load (lb)'), '42000')
  await user.click(screen.getByRole('button', { name: 'Compare routes' }))
}

describe('App', () => {
  it('starts idle with the form and the map area', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: /enter a trip/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Compare routes' })).toBeTruthy()
    expect(screen.getByText('Available after you compare routes')).toBeTruthy()
  })

  it('goes from form to results', async () => {
    analyzeTrip.mockResolvedValue(realResponse())
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    expect(await screen.findByRole('region', { name: /recommended: route a/i })).toBeTruthy()
    expect(analyzeTrip).toHaveBeenCalledOnce()
  })

  it('keeps the entered trip after a failure and retries the same request', async () => {
    analyzeTrip.mockRejectedValueOnce(new ApiError('The routing service is unavailable.', 503, 'service_unavailable'))
    analyzeTrip.mockResolvedValueOnce(realResponse())
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)

    expect((await screen.findByRole('alert')).textContent).toContain('The routing service is unavailable.')
    expect((screen.getByLabelText('Load (lb)') as HTMLInputElement).value).toBe('42000')

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('region', { name: /recommended/i })).toBeTruthy()
    expect(analyzeTrip).toHaveBeenCalledTimes(2)
    expect(analyzeTrip.mock.calls[1][0]).toEqual(analyzeTrip.mock.calls[0][0])
  })
})
