import { describe, expect, it } from 'vitest'
import { realResponse, riskOf, setUnknown } from '../test/fixtures'
import { describeCheckpoint } from './popup'

function checkpointWith(wind: number, risk: ReturnType<typeof riskOf>) {
  const route = realResponse().routes[0]
  const checkpoint = route.checkpoints[5]
  checkpoint.weather = { wind_mph: wind, rain_in_per_hr: 0, snow_in_per_hr: 0.3 }
  checkpoint.risk = risk
  return { route, checkpoint }
}

describe('describeCheckpoint', () => {
  it('titles the card with the mile and route, and shows the ETA in the given timezone', () => {
    const { route, checkpoint } = checkpointWith(10, riskOf('LOW'))
    const d = describeCheckpoint(route, checkpoint, 42000, 'UTC')
    expect(d.title).toBe(`Mile ${Math.round(checkpoint.distance_miles)} · Route A`)
    expect(d.subtitle).toMatch(/^ETA \w{3},? \d{1,2}:\d{2} [AP]M UTC$/)
  })

  it('lists wind, rain and snow with their own levels', () => {
    const { route, checkpoint } = checkpointWith(41, riskOf('HIGH', { rain_level: 'LOW', snow_level: 'MODERATE' }))
    const d = describeCheckpoint(route, checkpoint, 42000)
    expect(d.rows).toEqual([
      { label: 'Wind', value: '41 mph', level: 'HIGH' },
      { label: 'Rain', value: '0.00 in/hr', level: 'LOW' },
      { label: 'Snow', value: '0.30 in/hr', level: 'MODERATE' },
    ])
    expect(d.escalation).toBeNull()
    expect(d.level).toBe('HIGH')
  })

  it('explains a load escalation using the level one step below, and the load from the trip', () => {
    const { route, checkpoint } = checkpointWith(41, riskOf('SEVERE', { load_escalated: true }))
    const d = describeCheckpoint(route, checkpoint, 42000)
    expect(d.escalation).toBe('Wind risk raised from High to Severe because of the heavy load (42,000 lb).')
  })

  it('says a No Travel escalation came from Severe', () => {
    const { route, checkpoint } = checkpointWith(50, riskOf('NO_TRAVEL', { load_escalated: true }))
    expect(describeCheckpoint(route, checkpoint, 31000).escalation).toContain('from Severe to No travel')
  })

  it('reports a missing forecast as unknown, with no weather rows', () => {
    const route = realResponse().routes[0]
    setUnknown(route, [5])
    const d = describeCheckpoint(route, route.checkpoints[5], 42000)
    expect(d.level).toBeNull()
    expect(d.rows).toEqual([])
    expect(d.noForecast).toMatch(/no data/i)
  })
})
