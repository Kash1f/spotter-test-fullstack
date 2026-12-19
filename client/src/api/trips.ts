import type { AnalyzeRequest, AnalyzeResponse, Place, PlacesResponse } from '../types/api'
import { getJson, postJson } from './client'

/** Place suggestions for a search box. Not cached: Mapbox's terms forbid storing these results. */
export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const response = await getJson<PlacesResponse>(`/geocode/?q=${encodeURIComponent(query)}`, signal)
  return response.places
}

/** Routes, checkpoints, risk and a recommendation for one trip. */
export function analyzeTrip(request: AnalyzeRequest, signal?: AbortSignal): Promise<AnalyzeResponse> {
  return postJson<AnalyzeResponse>('/analyze/', request, signal)
}
