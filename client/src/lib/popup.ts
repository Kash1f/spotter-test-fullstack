import { RISK_LABEL, RISK_LEVELS, riskRank } from './risk'
import { routeLetter } from './routes'
import { formatEta } from './time'
import type { Checkpoint, Route, RiskLevelName } from '../types/api'

export interface WeatherRow {
  label: 'Wind' | 'Rain' | 'Snow'
  value: string
  level: RiskLevelName
}

export interface CheckpointDetails {
  title: string
  subtitle: string
  /** Overall level, or null when there is no forecast. */
  level: RiskLevelName | null
  rows: WeatherRow[]
  /** Set when the heavy-load rule raised the wind level. */
  escalation: string | null
  /** Set when there is no forecast. */
  noForecast: string | null
}

/** Everything the checkpoint popup and card show, as plain data (so it can be tested without a map). */
export function describeCheckpoint(
  route: Route,
  checkpoint: Checkpoint,
  loadLb: number,
  timeZone?: string,
): CheckpointDetails {
  const letter = routeLetter(route.index)
  const title = `Mile ${Math.round(checkpoint.distance_miles)} · Route ${letter}`
  const subtitle = `ETA ${formatEta(checkpoint.eta, timeZone)}`

  const { weather, risk } = checkpoint
  if (weather === null || risk === null) {
    return {
      title,
      subtitle,
      level: null,
      rows: [],
      escalation: null,
      noForecast: 'The weather service returned no data here. This checkpoint isn’t scored.',
    }
  }

  let escalation: string | null = null
  if (risk.load_escalated) {
    // The load rule only ever raises wind by exactly one level, so the original is one step lower.
    const before = RISK_LEVELS[Math.max(0, riskRank(risk.wind_level) - 1)]
    escalation = `Wind risk raised from ${RISK_LABEL[before]} to ${RISK_LABEL[risk.wind_level]} because of the heavy load (${loadLb.toLocaleString('en-US')} lb).`
  }

  return {
    title,
    subtitle,
    level: risk.level,
    rows: [
      { label: 'Wind', value: `${weather.wind_mph.toFixed(0)} mph`, level: risk.wind_level },
      { label: 'Rain', value: `${weather.rain_in_per_hr.toFixed(2)} in/hr`, level: risk.rain_level },
      { label: 'Snow', value: `${weather.snow_in_per_hr.toFixed(2)} in/hr`, level: risk.snow_level },
    ],
    escalation,
    noForecast: null,
  }
}
