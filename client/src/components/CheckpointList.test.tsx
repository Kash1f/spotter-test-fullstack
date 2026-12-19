import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { realResponse, setLevel, setUnknown } from '../test/fixtures'
import { CheckpointList } from './CheckpointList'

describe('CheckpointList', () => {
  it('lists every checkpoint of the route with its level or "No forecast"', () => {
    const route = realResponse().routes[0]
    setLevel(route, [1], 'SEVERE')
    setUnknown(route, [2])
    render(<CheckpointList route={route} selection={null} onSelect={vi.fn()} />)
    expect(screen.getAllByRole('button')).toHaveLength(route.checkpoints.length)
    expect(screen.getByText(`Checkpoints for Route A (${route.checkpoints.length})`)).toBeTruthy()
    expect(screen.getAllByText('Severe')).toHaveLength(1)
    expect(screen.getAllByText('No forecast')).toHaveLength(1)
  })

  it('reports the chosen checkpoint and marks the selected one', async () => {
    const route = realResponse().routes[1]
    const onSelect = vi.fn()
    const { rerender } = render(<CheckpointList route={route} selection={null} onSelect={onSelect} />)
    await userEvent.click(screen.getAllByRole('button')[3])
    expect(onSelect).toHaveBeenCalledWith({ routeIndex: 1, checkpointIndex: 3 })
    rerender(<CheckpointList route={route} selection={{ routeIndex: 1, checkpointIndex: 3 }} onSelect={onSelect} />)
    expect(screen.getAllByRole('button')[3].getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByRole('button')[2].getAttribute('aria-pressed')).toBe('false')
  })

  it('does not mark a same-numbered checkpoint of a different route as selected', () => {
    const route = realResponse().routes[1]
    render(<CheckpointList route={route} selection={{ routeIndex: 0, checkpointIndex: 3 }} onSelect={vi.fn()} />)
    expect(screen.getAllByRole('button').every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true)
  })
})
