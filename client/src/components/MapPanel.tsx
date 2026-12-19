import { lazy, Suspense } from 'react'
import { MapLegend } from './MapLegendBar'
import type { RouteMapProps } from './RouteMap'
import styles from './MapArea.module.css'

// The map library is large, so it loads in its own chunk and the form is usable straight away.
const RouteMap = lazy(() => import('./RouteMap'))

interface MapPanelProps extends RouteMapProps {
  loading: boolean
}

export function MapPanel({ loading, ...mapProps }: MapPanelProps) {
  return (
    <div className={styles.map}>
      <Suspense fallback={<p className={styles.placeholder}>Loading map…</p>}>
        <RouteMap {...mapProps} />
      </Suspense>
      {loading ? (
        <div className={styles.scoring} aria-hidden="true">
          <strong>Scoring routes</strong>
          <span>Checkpoints and risk appear when scoring ends.</span>
        </div>
      ) : null}
      <MapLegend />
    </div>
  )
}
