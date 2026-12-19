import { RISK_LABEL, avgRiskLevel } from '../lib/risk'
import { explainRecommendation, leadStat, ordinal, plural, routeLetter } from '../lib/routes'
import { formatDuration, formatMiles } from '../lib/time'
import type { AnalyzeResponse, Route } from '../types/api'
import { RiskIcon } from './RiskIcon'
import styles from './RouteSummary.module.css'

const miles = (value: number) => Math.round(value)

function AverageRisk({ route }: { route: Route }) {
  const avg = route.metrics.avg_risk
  const level = avgRiskLevel(avg)
  if (avg === null || level === null) return <span className={styles.value}>No forecast</span>
  return (
    <span className={`${styles.value} ${styles.withIcon}`}>
      <RiskIcon kind={level} />
      {RISK_LABEL[level]} · {avg.toFixed(2)}
    </span>
  )
}

/** The best route: headline numbers, the reason it won, and the four key measures. */
interface CardProps {
  route: Route
  data: AnalyzeResponse
  /** This route is the one drawn emphasised on the map. */
  selected: boolean
  onSelect: (routeIndex: number) => void
}

export function RecommendedCard({ route, data, selected, onSelect }: CardProps) {
  const m = route.metrics
  const unscored = miles(m.unknown_miles)
  return (
    <section className={styles.card} aria-label={`Recommended: Route ${routeLetter(route.index)}`}>
      <div className={styles.head}>
        <span className={styles.badgeFilled}>{routeLetter(route.index)}</span>
        <span className={styles.recommended}>Recommended</span>
        {selected ? (
          <span className={styles.showing}>Showing on map</span>
        ) : (
          <button type="button" className={styles.showButton} onClick={() => onSelect(route.index)}>
            Show on map
          </button>
        )}
      </div>
      <h2 className={styles.headline}>
        {plural(miles(m.severe_miles), 'Severe mile')}, {plural(miles(m.high_miles), 'High mile')}
      </h2>
      <p className={styles.reason}>
        {explainRecommendation(data)}
        {unscored > 0 ? ` Excludes ${unscored} unscored miles. May change when data returns.` : ''}
      </p>
      <dl className={styles.grid}>
        <div>
          <dt className={styles.key}>Distance</dt>
          <dd className={styles.value}>{formatMiles(route.distance_miles)}</dd>
        </div>
        <div>
          <dt className={styles.key}>Travel time</dt>
          <dd className={styles.value}>{formatDuration(route.duration_s)}</dd>
        </div>
        <div>
          <dt className={styles.key}>No Travel</dt>
          <dd className={styles.value}>{miles(m.no_travel_miles)} mi</dd>
        </div>
        <div>
          <dt className={styles.key}>Average risk</dt>
          <dd>
            <AverageRisk route={route} />
          </dd>
        </div>
        {unscored > 0 ? (
          <div>
            <dt className={styles.key}>Unscored</dt>
            <dd className={`${styles.value} ${styles.withIcon}`}>
              <RiskIcon kind="UNKNOWN" />
              {unscored} mi
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  )
}

/** One line-up entry for a route that is not the recommendation. */
export function RouteRow({
  route,
  selected,
  onSelect,
}: {
  route: Route
  selected: boolean
  onSelect: (routeIndex: number) => void
}) {
  const m = route.metrics
  return (
    <li>
      <button
        type="button"
        className={selected ? styles.rowSelected : styles.row}
        aria-pressed={selected}
        aria-label={`Show Route ${routeLetter(route.index)} on the map`}
        onClick={() => onSelect(route.index)}
      >
      <div className={styles.rowHead}>
        <span className={styles.badgeOutline}>{routeLetter(route.index)}</span>
        <span className={styles.rowName}>Route {routeLetter(route.index)}</span>
        <span className={styles.rowRank}>
          {ordinal(route.rank)} · {leadStat(m)}
        </span>
      </div>
      <div className={styles.rowMain}>
        {formatMiles(route.distance_miles)} · {formatDuration(route.duration_s)}
      </div>
      <div className={styles.rowDetail}>
        Severe {miles(m.severe_miles)} · High {miles(m.high_miles)} · No Travel {miles(m.no_travel_miles)} ·{' '}
        {m.avg_risk === null ? 'No forecast' : `Avg ${m.avg_risk.toFixed(2)}`}
        {m.unknown_miles >= 0.5 ? ` · ${miles(m.unknown_miles)} mi unscored` : ''}
      </div>
      </button>
    </li>
  )
}
