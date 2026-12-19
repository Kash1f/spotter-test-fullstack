import type { AnalysisState } from '../hooks/useAnalysis'
import { routeLetter, routesByRank } from '../lib/routes'
import type { AnalyzeResponse } from '../types/api'
import { Button } from './Button'
import { Notice } from './Notice'
import type { Selection } from '../lib/mapData'
import type { CheckpointDetails as Details } from '../lib/popup'
import { CheckpointDetails } from './CheckpointDetails'
import { CheckpointList } from './CheckpointList'
import { RecommendedCard, RouteRow } from './RouteSummary'
import styles from './ResultsPanel.module.css'

interface ResultsPanelProps {
  state: AnalysisState
  /** Run the last request again. */
  onRetry: () => void
  /** Move the user to the form. */
  onEdit: () => void
  /** The route shown emphasised on the map (null = the recommended one). */
  selectedRouteIndex?: number | null
  onSelectRoute?: (routeIndex: number) => void
  selection?: Selection | null
  onSelectCheckpoint?: (selection: Selection | null) => void
  /** Checkpoint card to show inside the panel (narrow screens); null on wide screens. */
  inlineDetails?: Details | null
}

const noop = () => {}

export function ResultsPanel({
  state,
  onRetry,
  onEdit,
  selectedRouteIndex = null,
  onSelectRoute = noop,
  selection = null,
  onSelectCheckpoint = noop,
  inlineDetails = null,
}: ResultsPanelProps) {
  switch (state.status) {
    case 'idle':
      return (
        <section className={styles.idle}>
          <h2 className={styles.idleTitle}>Enter a trip to compare routes</h2>
          <p className={styles.idleText}>
            You’ll get up to 3 route options ranked by weather risk, with a checkpoint forecast at each ETA.
          </p>
        </section>
      )
    case 'loading':
      return <Loading />
    case 'error':
      return (
        <Notice
          tone="error"
          title="Couldn’t load routes"
          actions={
            <>
              <Button onClick={onRetry}>Try again</Button>
              <Button variant="secondary" onClick={onEdit}>
                Edit trip
              </Button>
            </>
          }
        >
          {state.error.message} Your trip details are kept.
        </Notice>
      )
    case 'success':
      return (
        <Results
          data={state.data}
          onRetry={onRetry}
          selectedRouteIndex={selectedRouteIndex}
          onSelectRoute={onSelectRoute}
          selection={selection}
          onSelectCheckpoint={onSelectCheckpoint}
          inlineDetails={inlineDetails}
        />
      )
  }
}

function Loading() {
  return (
    <div role="status" className={styles.stack}>
      <div>
        <div className={styles.loadingText}>Checking weather along the routes…</div>
        <div className={styles.progress} aria-hidden="true">
          <div className={styles.progressBar} />
        </div>
      </div>
      <div className={`${styles.skeleton} ${styles.skeletonCard}`} aria-hidden="true" />
      <div aria-hidden="true">
        <div className={`${styles.skeleton} ${styles.line60}`} />
        <div className={`${styles.skeleton} ${styles.line40}`} />
      </div>
      <div aria-hidden="true">
        <div className={`${styles.skeleton} ${styles.line55}`} />
        <div className={`${styles.skeleton} ${styles.line45}`} />
      </div>
    </div>
  )
}

interface ResultsProps {
  data: AnalyzeResponse
  onRetry: () => void
  selectedRouteIndex: number | null
  onSelectRoute: (routeIndex: number) => void
  selection: Selection | null
  onSelectCheckpoint: (selection: Selection | null) => void
  inlineDetails: Details | null
}

function Results({ data, onRetry, selectedRouteIndex, onSelectRoute, selection, onSelectCheckpoint, inlineDetails }: ResultsProps) {
  const ranked = routesByRank(data)
  const best = ranked.find((route) => route.recommended) ?? ranked[0]
  const chosen = selectedRouteIndex ?? (data.recommended_has_no_travel ? ranked[0].index : best.index)
  const chosenRoute = data.routes.find((route) => route.index === chosen) ?? best
  const unscored = Math.round(best.metrics.unknown_miles)
  const noneClear = data.recommended_has_no_travel

  return (
    <div className={styles.stack}>
      {data.warnings.map((warning) => (
        <Notice key={warning} title="Note">
          {warning}
        </Notice>
      ))}

      {noneClear ? (
        <>
          <Notice tone="dark" title="No route is clear">
            Every route has No Travel miles at this departure. Try a later departure time.
          </Notice>
          <div>
            <div className={styles.listLabel}>Ranked, best first</div>
            <ol className={styles.list} aria-label="Ranked routes">
              {ranked.map((route) => (
                <RouteRow key={route.index} route={route} selected={route.index === chosen} onSelect={onSelectRoute} />
              ))}
            </ol>
          </div>
        </>
      ) : (
        <>
          {unscored > 0 ? (
            <Notice
              title={`Weather missing for part of Route ${routeLetter(best.index)}`}
              actions={
                <Button variant="secondary" onClick={onRetry}>
                  Retry weather
                </Button>
              }
            >
              {unscored} mi have no forecast and aren’t scored.
            </Notice>
          ) : null}
          <RecommendedCard route={best} data={data} selected={best.index === chosen} onSelect={onSelectRoute} />
          {ranked.length > 1 ? (
            <div>
              <div className={styles.listLabel}>Other routes</div>
              <ol className={styles.list} aria-label="Other routes">
                {ranked
                  .filter((route) => route !== best)
                  .map((route) => (
                    <RouteRow key={route.index} route={route} selected={route.index === chosen} onSelect={onSelectRoute} />
                  ))}
              </ol>
            </div>
          ) : null}
        </>
      )}

      {inlineDetails ? (
        <CheckpointDetails details={inlineDetails} onClose={() => onSelectCheckpoint(null)} />
      ) : null}
      <CheckpointList route={chosenRoute} selection={selection} onSelect={onSelectCheckpoint} />
    </div>
  )
}
