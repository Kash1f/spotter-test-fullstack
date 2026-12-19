import type { AnalyzeRequest, IntervalMiles, Place } from '../types/api'
import { toDepartureIso } from './time'

/** Same upper bound as the backend (server/trips/serializers.py MAX_LOAD_LB). */
export const MAX_LOAD_LB = 200_000

export interface TripFormValues {
  origin: Place | null
  destination: Place | null
  /** <input type="datetime-local"> value, the user's local time. */
  departure: string
  /** Raw text from the load field. */
  loadLb: string
  interval: IntervalMiles
}

export type FieldName = 'origin' | 'destination' | 'departure' | 'loadLb'
export type FieldErrors = Partial<Record<FieldName, string>>

export interface ValidationResult {
  errors: FieldErrors
  /** Ready to send; null when there are errors. */
  request: AnalyzeRequest | null
}

/** "45,000" or "45000" -> 45000; anything else -> null. */
export function parseLoad(text: string): number | null {
  const cleaned = text.trim().replace(/,/g, '')
  if (cleaned === '') return null
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : null
}

export function validateTrip(values: TripFormValues): ValidationResult {
  const errors: FieldErrors = {}

  if (values.origin === null) errors.origin = 'Choose a starting place from the suggestions.'
  if (values.destination === null) errors.destination = 'Choose a destination from the suggestions.'
  if (
    values.origin !== null &&
    values.destination !== null &&
    values.origin.lat === values.destination.lat &&
    values.origin.lon === values.destination.lon
  ) {
    errors.destination = 'The destination must be different from the starting place.'
  }

  const departureIso = toDepartureIso(values.departure)
  if (departureIso === null) errors.departure = 'Enter a valid departure date and time.'

  const load = parseLoad(values.loadLb)
  if (load === null) {
    errors.loadLb = 'Enter the load weight in pounds.'
  } else if (load < 0 || load > MAX_LOAD_LB) {
    errors.loadLb = `Load must be between 0 and ${MAX_LOAD_LB.toLocaleString('en-US')} lb.`
  }

  if (Object.keys(errors).length > 0 || !values.origin || !values.destination || !departureIso || load === null) {
    return { errors, request: null }
  }
  return {
    errors,
    request: {
      origin: { lat: values.origin.lat, lon: values.origin.lon, label: values.origin.label },
      destination: { lat: values.destination.lat, lon: values.destination.lon, label: values.destination.label },
      departure_time: departureIso,
      load_lb: load,
      interval_miles: values.interval,
    },
  }
}
