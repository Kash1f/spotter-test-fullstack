import { RISK_LABEL } from '../lib/risk'
import type { RiskLevelName } from '../types/api'
import { RiskIcon } from './RiskIcon'
import styles from './MapArea.module.css'

const LEGEND: RiskLevelName[] = ['LOW', 'MODERATE', 'HIGH', 'SEVERE', 'NO_TRAVEL']

/** The risk key shown over the map. */
export function MapLegend() {
  return (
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
  )
}
