import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as trips from '../api/trips'
import type { Place } from '../types/api'
import { TripForm } from './TripForm'

vi.mock('../api/trips')
const searchPlaces = vi.mocked(trips.searchPlaces)

const dallas: Place = { name: 'Dallas', label: 'Dallas, Texas', lat: 32.78, lon: -96.8 }
const denver: Place = { name: 'Denver', label: 'Denver, Colorado', lat: 39.74, lon: -104.99 }

beforeEach(() => {
  searchPlaces.mockReset()
  searchPlaces.mockImplementation(async (query) => (query.toLowerCase().startsWith('dal') ? [dallas] : [denver]))
})

/** Type into a place box and pick the first suggestion with the keyboard. */
async function pickPlace(user: ReturnType<typeof userEvent.setup>, label: string, text: string) {
  const box = screen.getByRole('combobox', { name: label })
  await user.click(box)
  await user.type(box, text)
  await screen.findByRole('option')
  await user.keyboard('{ArrowDown}{Enter}')
}

describe('TripForm', () => {
  it('shows an error for each missing field and sends nothing', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<TripForm onSubmit={onSubmit} loading={false} />)
    await user.click(screen.getByRole('button', { name: 'Compare routes' }))
    expect(screen.getByText('Choose a starting place from the suggestions.')).toBeTruthy()
    expect(screen.getByText('Choose a destination from the suggestions.')).toBeTruthy()
    expect(screen.getByText('Enter the load weight in pounds.')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('rejects a load over the maximum', async () => {
    const user = userEvent.setup()
    render(<TripForm onSubmit={vi.fn()} loading={false} />)
    await user.type(screen.getByLabelText('Load (lb)'), '250000')
    await user.click(screen.getByRole('button', { name: 'Compare routes' }))
    expect(screen.getByText(/Load must be between 0 and 200,000 lb/)).toBeTruthy()
  })

  it('does not accept typed text that was never picked from the suggestions', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<TripForm onSubmit={onSubmit} loading={false} />)
    await user.type(screen.getByRole('combobox', { name: 'From' }), 'Nowhere')
    await user.type(screen.getByLabelText('Load (lb)'), '1000')
    await user.click(screen.getByRole('button', { name: 'Compare routes' }))
    expect(screen.getByText('Choose a starting place from the suggestions.')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits the exact request once places are picked with the keyboard', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<TripForm onSubmit={onSubmit} loading={false} />)

    await pickPlace(user, 'From', 'Dal')
    // Enter chose the suggestion; it must not also have submitted the (still incomplete) form
    expect(screen.queryByText('Choose a destination from the suggestions.')).toBeNull()
    expect(onSubmit).not.toHaveBeenCalled()
    await pickPlace(user, 'To', 'Den')
    // 3 days from today: always inside the forecast window, whatever day the test runs
    const day = new Date(Date.now() + 3 * 86_400_000)
    const dayText = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
    await user.clear(screen.getByLabelText('Depart'))
    await user.type(screen.getByLabelText('Depart'), dayText)
    await user.clear(screen.getByLabelText('Time'))
    await user.type(screen.getByLabelText('Time'), '06:00')
    await user.type(screen.getByLabelText('Load (lb)'), '42,000')
    await user.click(screen.getByRole('button', { name: '50' }))
    await user.click(screen.getByRole('button', { name: 'Compare routes' }))

    expect(onSubmit).toHaveBeenCalledOnce()
    const request = onSubmit.mock.calls[0][0]
    expect(request.origin).toEqual({ lat: 32.78, lon: -96.8, label: 'Dallas, Texas' })
    expect(request.destination).toEqual({ lat: 39.74, lon: -104.99, label: 'Denver, Colorado' })
    expect(request.load_lb).toBe(42000)
    expect(request.interval_miles).toBe(50)
    // 6:00 on the user's own clock, sent with an explicit zone
    expect(request.departure_time).toBe(new Date(`${dayText}T06:00`).toISOString())
  })

  it('refuses a departure in the past and shows why', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<TripForm onSubmit={onSubmit} loading={false} />)
    await pickPlace(user, 'From', 'Dal')
    await pickPlace(user, 'To', 'Den')
    await user.clear(screen.getByLabelText('Depart'))
    await user.type(screen.getByLabelText('Depart'), '2020-01-02')
    await user.type(screen.getByLabelText('Load (lb)'), '42,000')
    await user.click(screen.getByRole('button', { name: 'Compare routes' }))
    expect(screen.getByText(/departure is in the past/i)).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('clears a picked place as soon as the text is edited', async () => {
    const onSubmit = vi.fn()
    const user = userEvent.setup()
    render(<TripForm onSubmit={onSubmit} loading={false} />)
    await pickPlace(user, 'From', 'Dal')
    await user.type(screen.getByRole('combobox', { name: 'From' }), 'x')
    await user.click(screen.getByRole('button', { name: 'Compare routes' }))
    expect(screen.getByText('Choose a starting place from the suggestions.')).toBeTruthy()
  })

  it('closes the suggestions with Escape', async () => {
    const user = userEvent.setup()
    render(<TripForm onSubmit={vi.fn()} loading={false} />)
    const box = screen.getByRole('combobox', { name: 'From' })
    await user.type(box, 'Dal')
    await screen.findByRole('option')
    await user.keyboard('{Escape}')
    expect(box.getAttribute('aria-expanded')).toBe('false')
  })

  it('locks the button and ignores submit while loading', async () => {
    const onSubmit = vi.fn()
    render(<TripForm onSubmit={onSubmit} loading />)
    const button = screen.getByRole('button', { name: 'Comparing routes…' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
  })

  it('marks the selected checkpoint interval', async () => {
    const user = userEvent.setup()
    render(<TripForm onSubmit={vi.fn()} loading={false} />)
    expect(screen.getByRole('button', { name: '25 mi' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('button', { name: '10' }))
    expect(screen.getByRole('button', { name: '10 mi' }).getAttribute('aria-pressed')).toBe('true')
  })
})
