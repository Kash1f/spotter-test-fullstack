import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import type { StyleSpecification } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { ICON_NAMES } from './mapIcons'
import { heatmapPoints } from './heatmap'
import { checkpointPoints, routeLines } from './mapData'
import { CHECKPOINT_LAYERS, HEATMAP_LAYERS, ROUTE_LAYERS, SELECTED_LAYERS } from './mapLayers'
import { realResponse } from '../test/fixtures'

const data = realResponse()

function styleWith(): StyleSpecification {
  const withSource = (source: string, layers: typeof ROUTE_LAYERS) => layers.map((l) => ({ ...l, source }))
  return {
    version: 8,
    sprite: undefined,
    sources: {
      routes: { type: 'geojson', data: routeLines(data.routes, 0) as never },
      checkpoints: { type: 'geojson', data: checkpointPoints(data.routes) as never },
      selected: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      heat: { type: 'geojson', data: heatmapPoints(data.routes, 0) as never },
    },
    layers: [
      ...withSource('routes', ROUTE_LAYERS),
      ...withSource('checkpoints', CHECKPOINT_LAYERS),
      ...withSource('selected', SELECTED_LAYERS),
      ...withSource('heat', HEATMAP_LAYERS),
    ] as never,
  }
}

describe('map layers', () => {
  it('are valid according to the MapLibre style specification', () => {
    const errors = validateStyleMin(styleWith())
    expect(errors.map((e) => e.message)).toEqual([])
  })

  it('draw the heatmap from the "weight" property that heatmapPoints sets', () => {
    const heat = HEATMAP_LAYERS[0]
    expect((heat.paint as Record<string, unknown>)['heatmap-weight']).toEqual(['get', 'weight'])
  })

  it('have unique ids', () => {
    const ids = [...ROUTE_LAYERS, ...CHECKPOINT_LAYERS, ...SELECTED_LAYERS, ...HEATMAP_LAYERS].map((l) => l.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('give every route rank its own line style, and make the recommended route solid', () => {
    const rank = (n: number) => ROUTE_LAYERS.find((l) => l.id === `route-rank-${n}`)!
    expect((rank(1).paint as Record<string, unknown>)['line-dasharray']).toBeUndefined()
    expect((rank(2).paint as Record<string, unknown>)['line-dasharray']).toBeDefined()
    expect((rank(3).paint as Record<string, unknown>)['line-dasharray']).not.toEqual(
      (rank(2).paint as Record<string, unknown>)['line-dasharray'],
    )
  })

  it('look up icon images that are all registered by the icon list', () => {
    const imageNames = ICON_NAMES.map((n) => `risk-${n}`)
    for (const f of checkpointPoints(data.routes).features) {
      expect(imageNames).toContain(`risk-${f.properties.icon}`)
    }
  })
})
