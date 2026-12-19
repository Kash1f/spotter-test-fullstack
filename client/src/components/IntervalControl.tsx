import type { IntervalMiles } from '../types/api'
import styles from './IntervalControl.module.css'

const INTERVAL_CHOICES: readonly IntervalMiles[] = [10, 25, 50]

interface IntervalControlProps {
  value: IntervalMiles
  onChange: (value: IntervalMiles) => void
}

/** The 10 / 25 / 50 mile choice as three toggle buttons (aria-pressed marks the selected one). */
export function IntervalControl({ value, onChange }: IntervalControlProps) {
  return (
    <div className={styles.group} role="group" aria-label="Checkpoint every">
      {INTERVAL_CHOICES.map((miles) => {
        const selected = miles === value
        return (
          <button
            key={miles}
            type="button"
            aria-pressed={selected}
            className={selected ? styles.selected : styles.option}
            onClick={() => onChange(miles)}
          >
            {selected ? `${miles} mi` : miles}
          </button>
        )
      })}
    </div>
  )
}
