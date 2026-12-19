import { RISK_LABEL } from '../lib/risk'
import type { CheckpointDetails as Details } from '../lib/popup'
import { RiskIcon } from './RiskIcon'
import styles from './CheckpointDetails.module.css'

interface Props {
  details: Details
  onClose: () => void
  /** Back link used in the narrow layout ("All routes"). */
  onBack?: () => void
}

/** What a checkpoint's weather and risk mean. Shown in the map popup (wide) or the results panel (narrow). */
export function CheckpointDetails({ details, onClose, onBack }: Props) {
  const { rows, level, escalation, noForecast } = details
  return (
    <section className={styles.card} aria-label="Checkpoint details">
      <div className={styles.head}>
        <div className={styles.headText}>
          {onBack ? (
            <button type="button" className={styles.back} onClick={onBack}>
              ‹ All routes
            </button>
          ) : null}
          <div className={styles.title}>{details.title}</div>
          <div className={styles.subtitle}>{details.subtitle}</div>
        </div>
        <button type="button" className={styles.close} aria-label="Close checkpoint details" onClick={onClose}>
          ×
        </button>
      </div>

      {noForecast ? (
        <div className={styles.unknown}>
          <span className={styles.levelLine}>
            <RiskIcon kind="UNKNOWN" size={13} />
            No forecast
          </span>
          <p className={styles.note}>{noForecast}</p>
        </div>
      ) : (
        <>
          <dl className={styles.rows}>
            {rows.map((row) => (
              <div key={row.label} className={styles.row}>
                <dt className={styles.label}>{row.label}</dt>
                <dd className={styles.value}>{row.value}</dd>
                <dd className={styles.level}>
                  <RiskIcon kind={row.level} />
                  {RISK_LABEL[row.level]}
                </dd>
              </div>
            ))}
          </dl>
          {level ? (
            <div className={`${styles.overall} ${level === 'SEVERE' || level === 'NO_TRAVEL' ? styles.overallAlert : ''}`}>
              <span className={styles.levelLine}>
                <RiskIcon kind={level} size={14} />
                {RISK_LABEL[level]}
              </span>
              {escalation ? <p className={styles.note}>{escalation}</p> : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}
