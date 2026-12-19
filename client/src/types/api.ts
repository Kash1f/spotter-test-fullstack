// Mirrors the backend JSON (server/trips/serializers.py and api_errors.py).
// Hand-written, so a backend change can drift from these types: keep both in step.

export type RiskLevelName = 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE' | 'NO_TRAVEL'

export type IntervalMiles = 10 | 25 | 50

// ---- requests -------------------------------------------------------------

export interface TripPoint {
  lat: number
  lon: number
  label?: string
}

export interface AnalyzeRequest {
  origin: TripPoint
  destination: TripPoint
  /** ISO 8601 WITH a timezone (the backend rejects a naive time). */
  departure_time: string
  load_lb: number
  interval_miles: IntervalMiles
}

// ---- geocoding ------------------------------------------------------------

export interface Place {
  name: string
  label: string
  lat: number
  lon: number
}

export interface PlacesResponse {
  places: Place[]
}

// ---- analysis -------------------------------------------------------------

export interface WeatherSample {
  wind_mph: number
  rain_in_per_hr: number
  snow_in_per_hr: number
}

export interface CheckpointRisk {
  level: RiskLevelName
  wind_level: RiskLevelName
  rain_level: RiskLevelName
  snow_level: RiskLevelName
  /** True when a heavy-load rule raised the wind level. */
  load_escalated: boolean
}

export interface Checkpoint {
  index: number
  lat: number
  lon: number
  distance_miles: number
  /** UTC, whole seconds, trailing Z. */
  eta: string
  /** null = no forecast for that hour (unknown, NOT calm). */
  weather: WeatherSample | null
  /** null whenever weather is null. */
  risk: CheckpointRisk | null
  /**
   * Heatmap data: one character per forecast hour from `heatmap_start`.
   * '0'-'4' = risk level (LOW..NO_TRAVEL), '-' = no forecast for that hour.
   */
  risk_by_hour: string
}

export interface RouteMetrics {
  no_travel_miles: number
  severe_miles: number
  high_miles: number
  /** Mean of the 0-4 risk scale over known miles; null when nothing is known. */
  avg_risk: number | null
  unknown_miles: number
  /** Share of the route's miles that have a forecast, 0..1. */
  weather_coverage: number
}

export interface Route {
  /** Position in the provider's order (stable key). */
  index: number
  /** 1 = best. */
  rank: number
  recommended: boolean
  distance_miles: number
  duration_s: number
  metrics: RouteMetrics
  /** [lon, lat] pairs (GeoJSON order), simplified for display. */
  geometry: [number, number][]
  checkpoints: Checkpoint[]
}

export interface AnalyzeResponse {
  recommended_index: number
  recommended_has_no_travel: boolean
  /** One sentence from the backend on why the best route won. */
  reason: string
  routing_profile: string
  /** UTC time that heatmap hour 0 refers to (the departure hour). */
  heatmap_start: string
  /** Number of forecast hours in every `risk_by_hour` (49: hour 0 to 48). */
  heatmap_hours: number
  warnings: string[]
  routes: Route[]
}

// ---- errors ---------------------------------------------------------------

export interface ApiErrorBody {
  error: {
    code: string
    message: string
    details?: unknown
  }
}
