import { RISK_LEVELS } from './risk'
import type { AnalyzeRequest, Checkpoint, Route, RiskLevelName } from '../types/api'

// Pure helpers that turn the API response into what the map needs (GeoJSON, bounds, icon names).
// Kept free of any map library so they can be unit tested without WebGL.

export type LonLat = [number, number]

export interface Selection {
  routeIndex: number
  checkpointIndex: number
}

/** Image name used on the map for a checkpoint: its level, or UNKNOWN when there is no forecast. */
export type IconName = RiskLevelName | 'UNKNOWN'

export interface LineFeature {
  type: 'Feature'
  properties: { routeIndex: number; rank: number; selected: boolean }
  geometry: { type: 'LineString'; coordinates: LonLat[] }
}

export interface PointFeature {
  type: 'Feature'
  properties: { id: string; routeIndex: number; checkpointIndex: number; icon: IconName; sortKey: number }
  geometry: { type: 'Point'; coordinates: LonLat }
}

export interface FeatureCollection<F> {
  type: 'FeatureCollection'
  features: F[]
}

export const checkpointId = (routeIndex: number, checkpointIndex: number) => `${routeIndex}:${checkpointIndex}`

export function iconFor(checkpoint: Checkpoint): IconName {
  return checkpoint.risk === null ? 'UNKNOWN' : checkpoint.risk.level
}

export function routeLines(routes: readonly Route[], selectedIndex: number): FeatureCollection<LineFeature> {
  return {
    type: 'FeatureCollection',
    features: routes.map((route) => ({
      type: 'Feature',
      properties: { routeIndex: route.index, rank: route.rank, selected: route.index === selectedIndex },
      geometry: { type: 'LineString', coordinates: route.geometry },
    })),
  }
}

/**
 * Every checkpoint of every route as one point collection (one map layer, however many points).
 *
 * `sortKey` decides which marker is drawn ON TOP where markers overlap. The layer allows overlap,
 * and in that mode MapLibre draws a HIGHER key above a lower one (style spec, `symbol-sort-key`).
 * So: more dangerous = higher key; a checkpoint with no forecast is lowest (it must never cover a
 * known hazard); and among equally dangerous points the shown route's win (+1).
 */
export function checkpointPoints(routes: readonly Route[], shownRouteIndex: number | null = null): FeatureCollection<PointFeature> {
  const features: PointFeature[] = []
  for (const route of routes) {
    for (const checkpoint of route.checkpoints) {
      const icon = iconFor(checkpoint)
      const danger = icon === 'UNKNOWN' ? 0 : RISK_LEVELS.indexOf(icon) + 1
      features.push({
        type: 'Feature',
        properties: {
          id: checkpointId(route.index, checkpoint.index),
          routeIndex: route.index,
          checkpointIndex: checkpoint.index,
          icon,
          sortKey: danger * 2 + (route.index === shownRouteIndex ? 1 : 0),
        },
        geometry: { type: 'Point', coordinates: [checkpoint.lon, checkpoint.lat] },
      })
    }
  }
  return { type: 'FeatureCollection', features }
}

/** The one-point collection that draws the ring around the selected checkpoint (empty if none). */
export function selectedPoint(routes: readonly Route[], selection: Selection | null): FeatureCollection<PointFeature> {
  if (selection === null) return { type: 'FeatureCollection', features: [] }
  const all = checkpointPoints(routes).features
  const id = checkpointId(selection.routeIndex, selection.checkpointIndex)
  return { type: 'FeatureCollection', features: all.filter((f) => f.properties.id === id) }
}

export type Bounds = [LonLat, LonLat] // [[west, south], [east, north]]

/** Smallest box holding all the given points, or null for none. */
export function boundsOf(points: readonly LonLat[]): Bounds | null {
  if (points.length === 0) return null
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const [lon, lat] of points) {
    west = Math.min(west, lon)
    east = Math.max(east, lon)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  return [
    [west, south],
    [east, north],
  ]
}

export function routesBounds(routes: readonly Route[]): Bounds | null {
  return boundsOf(routes.flatMap((route) => route.geometry))
}

export function requestBounds(request: AnalyzeRequest): Bounds | null {
  return boundsOf([
    [request.origin.lon, request.origin.lat],
    [request.destination.lon, request.destination.lat],
  ])
}

/**
 * A point about halfway along the line (by length), for the route's letter badge.
 * Uses a flat-earth distance (longitude scaled by cos of the latitude), plenty for choosing a spot.
 */
export function midpointOf(line: readonly LonLat[]): LonLat | null {
  if (line.length === 0) return null
  if (line.length === 1) return line[0]
  const lengths: number[] = []
  let total = 0
  for (let i = 1; i < line.length; i++) {
    const scale = Math.cos(((line[i][1] + line[i - 1][1]) / 2) * (Math.PI / 180))
    const dx = (line[i][0] - line[i - 1][0]) * scale
    const dy = line[i][1] - line[i - 1][1]
    const length = Math.hypot(dx, dy)
    lengths.push(length)
    total += length
  }
  let remaining = total / 2
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] || i === lengths.length - 1) {
      const t = lengths[i] === 0 ? 0 : remaining / lengths[i]
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t]
    }
    remaining -= lengths[i]
  }
  return line[0]
}

/** The checkpoint a selection points at, or null if it no longer exists (e.g. after a new search). */
export function findCheckpoint(routes: readonly Route[], selection: Selection | null) {
  if (selection === null) return null
  const route = routes.find((r) => r.index === selection.routeIndex)
  const checkpoint = route?.checkpoints.find((c) => c.index === selection.checkpointIndex)
  return route && checkpoint ? { route, checkpoint } : null
}
