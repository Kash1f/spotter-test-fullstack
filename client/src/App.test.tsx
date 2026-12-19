import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as trips from './api/trips'
import { ApiError } from './api/client'
import App from './App'
import type { RouteMapProps } from './components/RouteMap'
import { realResponse } from './test/fixtures'
import type { Place } from './types/api'

vi.mock('./api/trips')

// jsdom has no WebGL, so the real map is replaced by a stub that records what App hands it.
const mapProps = vi.hoisted(() => ({ current: null as null | Record<string, unknown> }))
vi.mock('./components/RouteMap', () => ({
  default: (props: Record<string, unknown>) => {
    mapProps.current = props
    return <div data-testid="map" />
  },
}))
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

const map = () => mapProps.current as unknown as RouteMapProps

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

  it('hands the routes to the map and starts with the recommended route selected', async () => {
    analyzeTrip.mockResolvedValue(realResponse())
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    await screen.findByRole('region', { name: /recommended/i })
    expect(map().routes).toHaveLength(2)
    expect(map().selectedRouteIndex).toBe(0)
    expect(map().popup).toBeNull()
  })

  it('selecting another route in the list changes the route shown on the map', async () => {
    analyzeTrip.mockResolvedValue(realResponse())
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    await user.click(await screen.findByRole('button', { name: /^Route B/ }))
    expect(map().selectedRouteIndex).toBe(1)
  })

  it('choosing a checkpoint in the list opens its card on the map and selects its route', async () => {
    analyzeTrip.mockResolvedValue(realResponse())
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    await user.click(await screen.findByText(/Checkpoints for Route A/))
    await user.click(screen.getByRole('button', { name: /^Mile 75(?!\d)/ }))
    expect(map().selection).toEqual({ routeIndex: 0, checkpointIndex: 3 })
    expect(map().popup?.details.title).toBe('Mile 75 · Route A')
  })

  it('forgets the selection when a new search is made', async () => {
    analyzeTrip.mockResolvedValue(realResponse())
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    await user.click(await screen.findByRole('button', { name: /^Route B/ }))
    await user.click(screen.getByRole('button', { name: 'Compare routes' }))
    await screen.findByRole('region', { name: /recommended/i })
    expect(map().selectedRouteIndex).toBe(0)
  })

  it('starts the slider at hour 0, enables it with results, and the map gets the heat for that hour', async () => {
    const data = realResponse()
    data.routes[0].checkpoints[2].risk_by_hour = '0'.repeat(9) + '3' + '0'.repeat(39) // Severe at hour 9
    analyzeTrip.mockResolvedValue(data)
    const user = userEvent.setup()
    render(<App />)
    expect((screen.getByRole('slider') as HTMLInputElement).disabled).toBe(true)
    await fillAndSubmit(user)
    await screen.findByRole('region', { name: /recommended/i })

    const slider = screen.getByRole('slider') as HTMLInputElement
    expect(slider.disabled).toBe(false)
    expect(slider.value).toBe('0')
    expect(map().heat?.features).toHaveLength(0)

    fireEvent.change(slider, { target: { value: '9' } })
    await waitFor(() => expect(map().heat?.features).toHaveLength(1))
    expect(map().heat?.features[0].properties.weight).toBe(0.75)
    expect(map().heatmapOn).toBe(true)
  })

  it('turns the heatmap off and on with the checkbox', async () => {
    analyzeTrip.mockResolvedValue(realResponse())
    const user = userEvent.setup()
    render(<App />)
    const box = screen.getByRole('checkbox', { name: 'Heatmap' }) as HTMLInputElement
    expect(box.disabled).toBe(true) // nothing to show yet
    await fillAndSubmit(user)
    await screen.findByRole('region', { name: /recommended/i })
    expect(box.disabled).toBe(false)
    await user.click(box)
    expect(map().heatmapOn).toBe(false)
    await user.click(box)
    expect(map().heatmapOn).toBe(true)
  })

  it('goes back to hour 0 on a new search', async () => {
    analyzeTrip.mockResolvedValue(realResponse())
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    await screen.findByRole('region', { name: /recommended/i })
    fireEvent.change(screen.getByRole('slider'), { target: { value: '20' } })
    expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('20')
    await user.click(screen.getByRole('button', { name: 'Compare routes' }))
    await waitFor(() => expect((screen.getByRole('slider') as HTMLInputElement).value).toBe('0'))
  })

  it('describes the chosen route at the chosen hour in words', async () => {
    const data = realResponse()
    for (const c of data.routes[0].checkpoints) c.risk_by_hour = '0'.repeat(49)
    analyzeTrip.mockResolvedValue(data)
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    await screen.findByRole('region', { name: /recommended/i })
    expect(screen.getByText(/Route A: no checkpoints at Moderate or worse\./)).toBeTruthy()
  })

  it('explains an empty heatmap instead of looking broken', async () => {
    const data = realResponse()
    for (const r of data.routes) for (const c of r.checkpoints) c.risk_by_hour = '0'.repeat(49)
    analyzeTrip.mockResolvedValue(data)
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    expect(await screen.findByText('No elevated weather risk at this hour.')).toBeTruthy()
    // turning the heatmap off removes the note (there is no heatmap to explain)
    await user.click(screen.getByRole('checkbox', { name: 'Heatmap' }))
    expect(screen.queryByText('No elevated weather risk at this hour.')).toBeNull()
  })

  it('shows no empty-heatmap note while something glows', async () => {
    const data = realResponse()
    for (const r of data.routes) for (const c of r.checkpoints) c.risk_by_hour = '0'.repeat(49)
    data.routes[0].checkpoints[2].risk_by_hour = '2'.repeat(49)
    analyzeTrip.mockResolvedValue(data)
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    await screen.findByRole('region', { name: /recommended/i })
    expect(screen.queryByText('No elevated weather risk at this hour.')).toBeNull()
  })

  it('says so when there is no forecast at the hour (not "calm")', async () => {
    const data = realResponse()
    for (const r of data.routes) for (const c of r.checkpoints) c.risk_by_hour = '-'.repeat(49)
    analyzeTrip.mockResolvedValue(data)
    const user = userEvent.setup()
    render(<App />)
    await fillAndSubmit(user)
    expect(await screen.findByText('No forecast at this hour.')).toBeTruthy()
    expect(screen.queryByText('No elevated weather risk at this hour.')).toBeNull()
  })
})
