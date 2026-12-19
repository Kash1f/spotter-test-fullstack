import { RISK_LABEL } from '../lib/risk'
import type { RiskLevelName } from '../types/api'
import { RiskIcon } from './RiskIcon'
import styles from './MapArea.module.css'

const LEGEND: RiskLevelName[] = ['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO_TRAVEL']

/** Reserved space for the route map (built in a later step). The legend is already final. */
export function MapSlot() {
  return (
    <div className={styles.map}>
      <p className={styles.placeholder}>The route map appears here.</p>
      <ul className={styles.legend} aria-label="Risk legend">
        {LEGEND.map((level) => (
          <li key={level} className={styles.legendItem}>
            <RiskIcon kind={level} size={13} />
            {level === 'NO_TRAVEL' ? 'No Travel' : RISK_LABEL[level]}
          </li>
        ))}
        <li className={styles.legendItem}>
          <RiskIcon kind="UNKNOWN" size={13} />
          No forecast
        </li>
      </ul>
    </div>
  )
}

/** Reserved space for the 0-48 hour forecast slider (built in a later step). */
export function ForecastBar() {
  return (
    <section className={styles.forecast} aria-label="Forecast time">
      <div className={styles.forecastHead}>
        <span className={styles.forecastKey}>Forecast</span>
        <span className={styles.forecastHint}>Available after you compare routes</span>
      </div>
      <input type="range" min={0} max={48} value={0} disabled readOnly aria-label="Forecast hour after departure" />
      <div className={styles.ticks} aria-hidden="true">
        <span>Departure</span>
        <span>+24 h</span>
        <span>+48 h</span>
      </div>
    </section>
  )
}
