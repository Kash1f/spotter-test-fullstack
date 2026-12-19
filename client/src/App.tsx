import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from './components/Button'
import { ForecastSlider } from './components/ForecastSlider'
import { MapPanel } from './components/MapPanel'
import { Notice } from './components/Notice'
import { ResultsPanel } from './components/ResultsPanel'
import { TripForm } from './components/TripForm'
import { useAnalysis } from './hooks/useAnalysis'
import { useMediaQuery } from './hooks/useMediaQuery'
import { clampHour, describeHourSummary, heatmapPoints, heatStatus, summarizeHour } from './lib/heatmap'
import { findCheckpoint, type Selection } from './lib/mapData'
import { routeLetter } from './lib/routes'
import { describeCheckpoint } from './lib/popup'
import type { AnalyzeRequest, Route } from './types/api'
import styles from './App.module.css'

const NO_ROUTES: Route[] = []

export default function App() {
  const { state, run, inject } = useAnalysis()
  const [lastRequest, setLastRequest] = useState<AnalyzeRequest | null>(null)
  const [chosenRoute, setChosenRoute] = useState<number | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [demo, setDemo] = useState(false)
  const [hour, setHour] = useState(0)
  const [heatmapOn, setHeatmapOn] = useState(true)
  const formRef = useRef<HTMLFormElement>(null)
  const narrow = useMediaQuery('(max-width: 900px)')

  // Dev only: ?demo=hazard shows a constructed hazardous result with no Mapbox call.
  // `import.meta.env.DEV` is false in a production build, so this branch and the demo code are removed.
  useEffect(() => {
    if (!import.meta.env.DEV || new URLSearchParams(window.location.search).get('demo') !== 'hazard') return
    void import('./dev/demo').then(({ demoHazard }) => {
      const { request, response } = demoHazard()
      setLastRequest(request)
      setDemo(true)
      inject(response)
    })
  }, [inject])

  function resetView() {
    setChosenRoute(null)
    setSelection(null)
    setDemo(false)
    setHour(0)
  }

  function submit(request: AnalyzeRequest) {
    resetView()
    setLastRequest(request)
    void run(request)
  }

  const retry = () => {
    if (lastRequest) {
      resetView()
      void run(lastRequest)
    }
  }

  // On a phone the form collapses once results arrive; "Edit trip" brings it back.
  const [editing, setEditing] = useState(false)
  const collapsed = state.status === 'success' && !editing

  function edit() {
    setEditing(true)
    // wait for the form to be shown, then put the cursor in it
    requestAnimationFrame(() => formRef.current?.querySelector('input')?.focus())
  }

  const data = state.status === 'success' ? state.data : null
  const routes = data?.routes ?? NO_ROUTES
  const recommended = data ? (data.routes.find((r) => r.recommended) ?? data.routes[0]) : null
  const selectedRouteIndex = data ? (chosenRoute ?? recommended?.index ?? null) : null

  const found = useMemo(() => findCheckpoint(routes, selection), [routes, selection])
  const details = useMemo(
    () => (found && lastRequest ? describeCheckpoint(found.route, found.checkpoint, lastRequest.load_lb) : null),
    [found, lastRequest],
  )

  // The slider is local and instant. The heatmap data is rebuilt for the chosen hour; the deferred
  // value lets React keep the slider itself responsive while the map catches up.
  const totalHours = data?.heatmap_hours ?? 49
  const safeHour = clampHour(hour, totalHours)
  const mapHour = useDeferredValue(safeHour)
  const heat = useMemo(() => (data ? heatmapPoints(data.routes, mapHour) : null), [data, mapHour])
  const heatState = useMemo(() => (data ? heatStatus(data.routes, mapHour) : null), [data, mapHour])
  const hourSummary = useMemo(() => {
    const route = data?.routes.find((r) => r.index === selectedRouteIndex)
    return data && route ? describeHourSummary(routeLetter(route.index), summarizeHour(route.checkpoints, safeHour)) : null
  }, [data, selectedRouteIndex, safeHour])

  function selectCheckpoint(next: Selection | null) {
    setSelection(next)
    if (next) setChosenRoute(next.routeIndex)
  }

  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <h1 className={lastRequest && collapsed ? `${styles.brand} ${styles.brandWithSummary}` : styles.brand}>Route Guard</h1>
        {lastRequest && collapsed ? (
          <div className={styles.summary}>
            <div className={styles.summaryText}>
              <div className={styles.summaryTitle}>
                {lastRequest.origin.label ?? 'Origin'} to {lastRequest.destination.label ?? 'Destination'}
              </div>
              <div className={styles.summaryMeta}>
                {lastRequest.load_lb.toLocaleString('en-US')} lb · every {lastRequest.interval_miles} mi
              </div>
            </div>
            <Button variant="secondary" onClick={edit}>
              Edit trip
            </Button>
          </div>
        ) : null}
      </header>
      <div className={styles.body}>
        <aside className={styles.sidebar}>
          <div className={collapsed ? styles.formCollapsed : undefined}>
            <TripForm
              ref={formRef}
              loading={state.status === 'loading'}
              onSubmit={(request) => {
                setEditing(false)
                submit(request)
              }}
            />
          </div>
          {demo ? <Notice title="Demo data">Constructed from a real response for development. Not a live forecast.</Notice> : null}
          <ResultsPanel
            state={state}
            onRetry={retry}
            onEdit={edit}
            selectedRouteIndex={selectedRouteIndex}
            onSelectRoute={(index) => {
              setChosenRoute(index)
              setSelection(null)
            }}
            selection={selection}
            onSelectCheckpoint={selectCheckpoint}
            inlineDetails={narrow ? details : null}
          />
        </aside>
        <main className={styles.main}>
          <MapPanel
            loading={state.status === 'loading'}
            hasResult={data !== null}
            heat={heat}
            heatmapOn={heatmapOn}
            heatState={heatState}
            onHeatmapChange={setHeatmapOn}
            routes={routes}
            request={lastRequest}
            selectedRouteIndex={selectedRouteIndex}
            selection={selection}
            popup={!narrow && details && found ? { details, at: [found.checkpoint.lon, found.checkpoint.lat] } : null}
            onSelectRoute={(index) => {
              setChosenRoute(index)
              setSelection(null)
            }}
            onSelectCheckpoint={selectCheckpoint}
          />
          <ForecastSlider
            start={data?.heatmap_start ?? null}
            totalHours={totalHours}
            hour={safeHour}
            onChange={setHour}
            summary={hourSummary}
          />
        </main>
      </div>
    </div>
  )
}
