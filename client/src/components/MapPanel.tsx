import { lazy, Suspense } from 'react'
import { MapLegend } from './MapLegend'
import type { RouteMapProps } from './RouteMap'
import styles from './MapArea.module.css'

// The map library is large, so it loads in its own chunk and the form is usable straight away.
const RouteMap = lazy(() => import('./RouteMap'))

interface MapPanelProps extends Omit<RouteMapProps, 'heatmapOn'> {
  loading: boolean
  /** Whether there is a result to draw a heatmap for (enables the toggle). */
  hasResult: boolean
  heatmapOn: boolean
  onHeatmapChange: (on: boolean) => void
}

export function MapPanel({ loading, hasResult, heatmapOn, onHeatmapChange, ...mapProps }: MapPanelProps) {
  return (
    <div className={styles.map}>
      <Suspense fallback={<p className={styles.placeholder}>Loading map…</p>}>
        <RouteMap {...mapProps} heatmapOn={heatmapOn} />
      </Suspense>
      {loading ? (
        <div className={styles.scoring} aria-hidden="true">
          <strong>Scoring routes</strong>
          <span>Checkpoints and risk appear when scoring ends.</span>
        </div>
      ) : null}
      <label className={hasResult ? styles.heatToggle : `${styles.heatToggle} ${styles.heatToggleOff}`}>
        <input
          type="checkbox"
          checked={hasResult && heatmapOn}
          disabled={!hasResult}
          onChange={(event) => onHeatmapChange(event.target.checked)}
        />
        Heatmap
      </label>
      <MapLegend />
    </div>
  )
}
