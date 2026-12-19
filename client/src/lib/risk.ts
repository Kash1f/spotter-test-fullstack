import type { CheckpointRisk, Route, RiskLevelName } from '../types/api'

/** Lowest to highest. The index is the level's rank. */
export const RISK_LEVELS: readonly RiskLevelName[] = ['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO_TRAVEL']

export const RISK_LABEL: Record<RiskLevelName, string> = {
  LOW: 'Low',
  MODERATE: 'Moderate',
  HIGH: 'High',
  SEVERE: 'Severe',
  NO_TRAVEL: 'No travel',
}

export function riskRank(level: RiskLevelName): number {
  return RISK_LEVELS.indexOf(level)
}

/** The most dangerous of the given levels, or null for an empty list. */
export function worstLevel(levels: readonly RiskLevelName[]): RiskLevelName | null {
  let worst: RiskLevelName | null = null
  for (const level of levels) {
    if (worst === null || riskRank(level) > riskRank(worst)) worst = level
  }
  return worst
}

export interface RouteRiskSummary {
  /** null when no checkpoint has a forecast. */
  worst: RiskLevelName | null
  counts: Record<RiskLevelName, number>
  /** Checkpoints with no forecast. They are NOT counted as Low. */
  unknownCheckpoints: number
}

export function summarizeRoute(route: Route): RouteRiskSummary {
  const counts: Record<RiskLevelName, number> = { LOW: 0, MODERATE: 0, HIGH: 0, SEVERE: 0, NO_TRAVEL: 0 }
  const known: RiskLevelName[] = []
  let unknownCheckpoints = 0
  for (const checkpoint of route.checkpoints) {
    if (checkpoint.risk === null) {
      unknownCheckpoints += 1
    } else {
      counts[checkpoint.risk.level] += 1
      known.push(checkpoint.risk.level)
    }
  }
  return { worst: worstLevel(known), counts, unknownCheckpoints }
}

export type Hazard = 'wind' | 'rain' | 'snow'

/** Which hazards produce the checkpoint's overall level (several can tie). Empty for Low. */
export function drivingHazards(risk: CheckpointRisk): Hazard[] {
  if (risk.level === 'LOW') return []
  const byHazard: [Hazard, RiskLevelName][] = [
    ['wind', risk.wind_level],
    ['rain', risk.rain_level],
    ['snow', risk.snow_level],
  ]
  return byHazard.filter(([, level]) => level === risk.level).map(([hazard]) => hazard)
}

/**
 * The risk level an average (0-4 scale, see RouteMetrics.avg_risk) is closest to, so a
 * number like 0.36 can be shown next to a shape and a word. null = nothing was scored.
 */
export function avgRiskLevel(avg: number | null): RiskLevelName | null {
  if (avg === null) return null
  const index = Math.min(RISK_LEVELS.length - 1, Math.max(0, Math.round(avg)))
  return RISK_LEVELS[index]
}
