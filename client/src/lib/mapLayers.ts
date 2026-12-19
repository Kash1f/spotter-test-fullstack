import type { LayerSpecification } from 'maplibre-gl'

// The map's layers as plain data, so a test can check them against MapLibre's style rules
// (a typo in an expression would otherwise only show up as a blank map in a browser).
// Source ids: "routes" (lines), "checkpoints" (points), "selected" (the ring).

export type OurLayer = LayerSpecification extends infer L ? (L extends { source: string } ? Omit<L, 'source'> : never) : never

const INK = '#20242a'
const BLUE = '#1f5fa8'
const ROUND = { 'line-cap': 'round', 'line-join': 'round' } as const

/** Which source each layer reads from. */
export const ROUTE_LAYERS: OurLayer[] = [
  {
    id: 'route-casing',
    type: 'line',
    layout: ROUND,
    paint: { 'line-color': '#ffffff', 'line-width': ['case', ['get', 'selected'], 11, 8] },
  },
  // One layer per rank, so the line STYLE (not just its colour) tells routes apart.
  {
    id: 'route-rank-3',
    type: 'line',
    filter: ['==', ['get', 'rank'], 3],
    layout: ROUND,
    paint: { 'line-color': '#7b818a', 'line-width': ['case', ['get', 'selected'], 4.5, 3.5], 'line-dasharray': [0.1, 2] },
  },
  {
    id: 'route-rank-2',
    type: 'line',
    filter: ['==', ['get', 'rank'], 2],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': INK, 'line-width': ['case', ['get', 'selected'], 4.5, 3.5], 'line-dasharray': [3, 1.5] },
  },
  {
    id: 'route-rank-1',
    type: 'line',
    filter: ['==', ['get', 'rank'], 1],
    layout: ROUND,
    paint: { 'line-color': BLUE, 'line-width': ['case', ['get', 'selected'], 6.5, 5] },
  },
  // Invisible, wide, so a route is easy to click.
  { id: 'route-hit', type: 'line', paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': 18 } },
]

export const CHECKPOINT_LAYERS: OurLayer[] = [
  {
    id: 'checkpoints',
    type: 'symbol',
    layout: {
      'icon-image': ['concat', 'risk-', ['get', 'icon']],
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'symbol-sort-key': ['get', 'sortKey'],
    },
  },
]

export const SELECTED_LAYERS: OurLayer[] = [
  {
    id: 'selected-halo',
    type: 'circle',
    paint: { 'circle-radius': 13, 'circle-color': '#000000', 'circle-opacity': 0, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 5 },
  },
  {
    id: 'selected-ring',
    type: 'circle',
    paint: { 'circle-radius': 13, 'circle-color': '#000000', 'circle-opacity': 0, 'circle-stroke-color': INK, 'circle-stroke-width': 2 },
  },
]
