import { formatHourLabel, hourOffsetLabel, tickHours } from '../lib/heatmap'
import styles from './ForecastSlider.module.css'

interface ForecastSliderProps {
  /** UTC time of hour 0 (the departure hour); null before any result. */
  start: string | null
  /** Number of hours on the slider (49: hour 0 to 48). */
  totalHours: number
  hour: number
  onChange: (hour: number) => void
  /** Text alternative to the colours: how the chosen route looks at this hour. */
  summary: string | null
}

/**
 * The 0-48 hour forecast slider. Moving it is local and instant: the server already sent the
 * risk for every hour, so no request is made. Hour 0 is the departure hour.
 */
export function ForecastSlider({ start, totalHours, hour, onChange, summary }: ForecastSliderProps) {
  const disabled = start === null
  const last = totalHours - 1
  const label = start ? formatHourLabel(start, hour) : null

  return (
    <section className={styles.bar} aria-label="Forecast time">
      <div className={styles.head}>
        <span className={styles.key}>Forecast</span>
        {label ? (
          <>
            <span className={styles.time}>{label}</span>
            <span className={styles.offset}>{hourOffsetLabel(hour)}</span>
          </>
        ) : (
          <span className={styles.hint}>Available after you compare routes</span>
        )}
      </div>
      <input
        type="range"
        className={styles.range}
        min={0}
        max={last}
        step={1}
        value={hour}
        disabled={disabled}
        aria-label="Forecast hour after departure"
        aria-valuetext={label ? `${label}, ${hourOffsetLabel(hour)}` : undefined}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <div className={styles.ticks} aria-hidden="true">
        {tickHours(totalHours).map((tick, i, all) => (
          <span
            key={tick}
            className={i % 2 === 1 ? `${styles.tick} ${styles.tickMinor}` : styles.tick}
            style={{ left: `${(tick / last) * 100}%`, transform: i === 0 ? 'none' : i === all.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)' }}
          >
            {start ? formatHourLabel(start, tick) : tick === 0 ? 'Departure' : `+${tick} h`}
          </span>
        ))}
      </div>
      <p className={styles.caption}>
        {summary ? <span className={styles.summary}>{summary} </span> : null}
        Markers show risk at your ETA. The heatmap shows the forecast at the chosen hour.
      </p>
    </section>
  )
}
