import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ForecastSlider } from './ForecastSlider'

const START = '2026-12-21T08:00:00Z'

describe('ForecastSlider', () => {
  it('is disabled with an explanation before there is a result', () => {
    render(<ForecastSlider start={null} totalHours={49} hour={0} onChange={vi.fn()} summary={null} />)
    expect((screen.getByRole('slider') as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByText('Available after you compare routes')).toBeTruthy()
  })

  it('spans hour 0 to 48 and says what hour it is in clock time', () => {
    render(<ForecastSlider start={START} totalHours={49} hour={9} onChange={vi.fn()} summary={null} />)
    const slider = screen.getByRole('slider') as HTMLInputElement
    expect([slider.min, slider.max, slider.value]).toEqual(['0', '48', '9'])
    expect(slider.disabled).toBe(false)
    expect(slider.getAttribute('aria-valuetext')).toMatch(/9 hours after departure/)
    expect(screen.getByText('9 hours after departure')).toBeTruthy()
  })

  it('reports the new hour as a number', () => {
    const onChange = vi.fn()
    render(<ForecastSlider start={START} totalHours={49} hour={0} onChange={onChange} summary={null} />)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '24' } })
    expect(onChange).toHaveBeenCalledWith(24)
  })

  it('shows the text summary and the markers-vs-heatmap caption', () => {
    render(<ForecastSlider start={START} totalHours={49} hour={0} onChange={vi.fn()} summary="Route A: no checkpoints at Moderate or worse." />)
    expect(screen.getByText(/Route A: no checkpoints at Moderate or worse\./)).toBeTruthy()
    expect(screen.getByText(/Markers show risk at your ETA/)).toBeTruthy()
  })
})
