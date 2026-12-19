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

// The backend (server/trips/domain/ranking.py) compares miles in 1-mile buckets. leadStat must use
// the SAME bucket, or it could show a count the backend treated as a tie. (The recommendation
// sentence itself now comes from the API as `reason`.)
const MILES_BUCKET = 1
const bucket = (value: number, size: number) => Math.floor(value / size + 0.5)

/** The one measure that best summarizes a route in a list: "22 Severe", "31 High", ... */
export function leadStat(metrics: RouteMetrics): string {
  const rounded = (miles: number) => bucket(miles, MILES_BUCKET)
  if (rounded(metrics.no_travel_miles) > 0) return `${rounded(metrics.no_travel_miles)} No Travel`
  if (rounded(metrics.severe_miles) > 0) return `${rounded(metrics.severe_miles)} Severe`
  return `${rounded(metrics.high_miles)} High`
}
