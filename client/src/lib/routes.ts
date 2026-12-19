import type { AnalyzeResponse, Route, RouteMetrics } from '../types/api'

/** Route 0 -> "A", 1 -> "B", 2 -> "C". Stable: tied to the provider's order, not the rank. */
export function routeLetter(index: number): string {
  return String.fromCharCode(65 + index)
}

export function ordinal(rank: number): string {
  return ['1st', '2nd', '3rd'][rank - 1] ?? `${rank}th`
}

/** Routes best first. Does not change the input. */
export function routesByRank(data: AnalyzeResponse): Route[] {
  return [...data.routes].sort((a, b) => a.rank - b.rank)
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`
}

// The backend (server/trips/domain/ranking.py) compares miles in 1-mile buckets and average
// risk in 0.05 buckets. The explanation below must use the SAME buckets, or it could name a
// criterion the backend treated as a tie. Keep these in step with ranking.py.
const MILES_BUCKET = 1
const AVG_RISK_BUCKET = 0.05
const bucket = (value: number, size: number) => Math.floor(value / size + 0.5)

/** The one measure that best summarizes a route in a list: "22 Severe", "31 High", ... */
export function leadStat(metrics: RouteMetrics): string {
  const rounded = (miles: number) => bucket(miles, MILES_BUCKET)
  if (rounded(metrics.no_travel_miles) > 0) return `${rounded(metrics.no_travel_miles)} No Travel`
  if (rounded(metrics.severe_miles) > 0) return `${rounded(metrics.severe_miles)} Severe`
  return `${rounded(metrics.high_miles)} High`
}

/**
 * One sentence on why the best route won: the first ranking criterion on which it beats
 * the runner-up. The API does not send a reason, so this mirrors the backend's order.
 */
export function explainRecommendation(data: AnalyzeResponse): string {
  const ranked = routesByRank(data)
  const [best, runnerUp] = ranked
  if (!best) return ''
  if (!runnerUp) return 'The only route available.'

  const a = best.metrics
  const b = runnerUp.metrics
  const miles = (m: number) => bucket(m, MILES_BUCKET)

  if (miles(a.no_travel_miles) < miles(b.no_travel_miles)) return 'Fewest No Travel miles.'
  if (miles(a.severe_miles) < miles(b.severe_miles)) return 'Fewest Severe miles.'
  if (miles(a.high_miles) < miles(b.high_miles)) {
    return miles(a.severe_miles) === 0
      ? 'Fewest High miles among routes with no Severe miles.'
      : 'Fewest High miles.'
  }
  const avgA = a.avg_risk === null ? Infinity : bucket(a.avg_risk, AVG_RISK_BUCKET)
  const avgB = b.avg_risk === null ? Infinity : bucket(b.avg_risk, AVG_RISK_BUCKET)
  if (avgA < avgB) return 'Lowest average risk.'
  return 'Equal risk to the next route, and the shortest travel time.'
}
