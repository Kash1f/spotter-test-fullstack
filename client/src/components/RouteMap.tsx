import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import MapGL, { Layer, Marker, Popup, Source, type MapLayerMouseEvent, type MapRef } from 'react-map-gl/maplibre'
import { setWorkerUrl, type StyleSpecification } from 'maplibre-gl'
// MapLibre looks for its worker file next to itself, which a bundler breaks (dev pre-bundling moves the
// library; the production build never emits the worker). Importing it with ?url makes Vite serve and
// emit it, and we tell MapLibre where it is.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { CHECKPOINT_LAYERS, HEATMAP_LAYERS, ROUTE_LAYERS, SELECTED_LAYERS } from '../lib/mapLayers'
import { ICON_NAMES, ICON_PIXEL_RATIO, drawRiskIcon } from '../lib/mapIcons'
import type { HeatFeature } from '../lib/heatmap'
import {
  checkpointPoints,
  type FeatureCollection,
  midpointOf,
  requestBounds,
  routeLines,
  routesBounds,
  selectedPoint,
  type LonLat,
  type Selection,
} from '../lib/mapData'
import type { CheckpointDetails as Details } from '../lib/popup'
import { routeLetter } from '../lib/routes'
import type { AnalyzeRequest, Route } from '../types/api'
import { CheckpointDetails } from './CheckpointDetails'
import styles from './RouteMap.module.css'

setWorkerUrl(workerUrl)

// Free vector tiles, no key. If the style cannot load we fall back to a plain background so the
// routes and checkpoints still show (they are our own data, not part of the tiles).
const STYLE_URL = import.meta.env.VITE_MAP_STYLE_URL ?? 'https://tiles.openfreemap.org/styles/positron'
const PLAIN_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eeede9' } }],
}

const START_VIEW = { longitude: -98, latitude: 39, zoom: 3.4 }

const EMPTY_HEAT: FeatureCollection<HeatFeature> = { type: 'FeatureCollection', features: [] }

export interface RouteMapProps {
  routes: Route[]
  /** The trip being shown: its endpoints are drawn, and it frames the map while results load. */
  request: AnalyzeRequest | null
  selectedRouteIndex: number | null
  selection: Selection | null
  /** The open checkpoint card, with where to anchor it. Null = none. */
  popup: { details: Details; at: LonLat } | null
  /** Points that glow at the chosen forecast hour; null or empty = nothing drawn. */
  heat: FeatureCollection<HeatFeature> | null
  heatmapOn: boolean
  onSelectRoute: (routeIndex: number) => void
  onSelectCheckpoint: (selection: Selection | null) => void
}

export default function RouteMap({
  routes,
  request,
  selectedRouteIndex,
  selection,
  popup,
  heat,
  heatmapOn,
  onSelectRoute,
  onSelectCheckpoint,
}: RouteMapProps) {
  const mapRef = useRef<MapRef>(null)
  const [ready, setReady] = useState(false)
  const [plain, setPlain] = useState(false)
  const [pointer, setPointer] = useState(false)

  const lines = useMemo(() => routeLines(routes, selectedRouteIndex ?? -1), [routes, selectedRouteIndex])
  const points = useMemo(() => checkpointPoints(routes, selectedRouteIndex), [routes, selectedRouteIndex])
  const ring = useMemo(() => selectedPoint(routes, selection), [routes, selection])

  // Frame the routes when they arrive (or the two endpoints while we wait for them).
  useEffect(() => {
    if (!ready) return
    const bounds = routes.length > 0 ? routesBounds(routes) : request ? requestBounds(request) : null
    if (bounds === null) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    // Less padding on a small (phone) map, or the routes would be squeezed into a sliver.
    const height = mapRef.current?.getContainer().clientHeight ?? 600
    const room = Math.min(1, height / 600)
    mapRef.current?.fitBounds(bounds, {
      padding: { top: 70 * room, bottom: 95, left: 60 * room, right: 70 * room },
      maxZoom: 9,
      duration: reduce ? 0 : 800,
    })
  }, [ready, routes, request])

  const handleLoad = useCallback(() => {
    const map = mapRef.current?.getMap()
    if (!map) return
    for (const name of ICON_NAMES) {
      const image = drawRiskIcon(name)
      if (image && !map.hasImage(`risk-${name}`)) map.addImage(`risk-${name}`, image, { pixelRatio: ICON_PIXEL_RATIO })
    }
    setReady(true)
  }, [])

  function handleClick(event: MapLayerMouseEvent) {
    const features = event.features ?? []
    const checkpoint = features.find((f) => f.layer.id === 'checkpoints')
    if (checkpoint) {
      const { routeIndex, checkpointIndex } = checkpoint.properties as { routeIndex: number; checkpointIndex: number }
      onSelectCheckpoint({ routeIndex, checkpointIndex })
      return
    }
    const line = features.find((f) => f.layer.id === 'route-hit')
    if (line) {
      onSelectRoute((line.properties as { routeIndex: number }).routeIndex)
      return
    }
    onSelectCheckpoint(null)
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && selection) onSelectCheckpoint(null)
  }

  return (
    // The keydown listener only closes the open checkpoint card; the map itself is keyboard-operable.
    <div className={styles.wrap} onKeyDown={handleKeyDown}>
      <MapGL
        key={plain ? 'plain' : 'styled'}
        ref={mapRef}
        initialViewState={START_VIEW}
        mapStyle={plain ? PLAIN_STYLE : STYLE_URL}
        interactiveLayerIds={ready ? ['checkpoints', 'route-hit'] : []}
        cursor={pointer ? 'pointer' : ''}
        onLoad={handleLoad}
        onError={() => {
          if (!ready) setPlain(true)
        }}
        onClick={handleClick}
        onMouseMove={(event) => setPointer((event.features?.length ?? 0) > 0)}
        dragRotate={false}
        touchPitch={false}
        attributionControl={{ compact: true }}
        style={{ width: '100%', height: '100%' }}
      >
        {ready ? (
          <>
            {/* First, so the glow sits under the route lines and markers. */}
            <Source id="heat" type="geojson" data={heat ?? EMPTY_HEAT}>
              {HEATMAP_LAYERS.map((layer) => (
                <Layer key={layer.id} {...layer} layout={{ visibility: heatmapOn ? 'visible' : 'none' }} />
              ))}
            </Source>
            <Source id="routes" type="geojson" data={lines}>
              {ROUTE_LAYERS.map((layer) => (
                <Layer key={layer.id} {...layer} />
              ))}
            </Source>
            <Source id="checkpoints" type="geojson" data={points}>
              {CHECKPOINT_LAYERS.map((layer) => (
                <Layer key={layer.id} {...layer} />
              ))}
            </Source>
            <Source id="selected" type="geojson" data={ring}>
              {SELECTED_LAYERS.map((layer) => (
                <Layer key={layer.id} {...layer} />
              ))}
            </Source>

            {request ? (
              <>
                <Marker longitude={request.origin.lon} latitude={request.origin.lat} anchor="center">
                  <EndPoint label={request.origin.label ?? 'Start'} />
                </Marker>
                <Marker longitude={request.destination.lon} latitude={request.destination.lat} anchor="center">
                  <EndPoint label={request.destination.label ?? 'Destination'} />
                </Marker>
              </>
            ) : null}

            {routes.map((route) => {
              const at = midpointOf(route.geometry)
              if (at === null) return null
              const letter = routeLetter(route.index)
              const chosen = route.index === selectedRouteIndex
              return (
                <Marker key={route.index} longitude={at[0]} latitude={at[1]} anchor="center">
                  <button
                    type="button"
                    className={route.recommended ? styles.badgeRecommended : styles.badge}
                    aria-label={`Show Route ${letter}${route.recommended ? ' (recommended)' : ''}`}
                    aria-pressed={chosen}
                    onClick={() => onSelectRoute(route.index)}
                  >
                    {letter}
                  </button>
                </Marker>
              )
            })}

            {popup ? (
              <Popup
                longitude={popup.at[0]}
                latitude={popup.at[1]}
                offset={16}
                maxWidth="300px"
                closeButton={false}
                closeOnClick={false}
                className={styles.popup}
                onClose={() => onSelectCheckpoint(null)}
              >
                <CheckpointDetails details={popup.details} onClose={() => onSelectCheckpoint(null)} />
              </Popup>
            ) : null}
          </>
        ) : null}
      </MapGL>

      <div className={styles.zoom}>
        <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>
          +
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>
          −
        </button>
      </div>
    </div>
  )
}

function EndPoint({ label }: { label: string }) {
  return (
    <div className={styles.endpoint}>
      <span className={styles.dot} />
      <span className={styles.endLabel}>{label.split(',')[0]}</span>
    </div>
  )
}
