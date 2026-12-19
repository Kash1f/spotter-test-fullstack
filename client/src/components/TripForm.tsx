import { useState, type FormEvent, type Ref } from 'react'
import { defaultDepartureValue } from '../lib/time'
import { validateTrip, type FieldErrors } from '../lib/validation'
import type { AnalyzeRequest, IntervalMiles, Place } from '../types/api'
import { Button } from './Button'
import { IntervalControl } from './IntervalControl'
import { PlaceField } from './PlaceField'
import fieldStyles from './Field.module.css'
import styles from './TripForm.module.css'

interface TripFormProps {
  /** Called with a validated, ready-to-send request. */
  onSubmit: (request: AnalyzeRequest) => void
  loading: boolean
  ref?: Ref<HTMLFormElement>
}

interface PlaceInput {
  text: string
  place: Place | null
}
const EMPTY_PLACE: PlaceInput = { text: '', place: null }

export function TripForm({ onSubmit, loading, ref }: TripFormProps) {
  const [initialDate, initialTime] = defaultDepartureValue().split('T')
  const [origin, setOrigin] = useState<PlaceInput>(EMPTY_PLACE)
  const [destination, setDestination] = useState<PlaceInput>(EMPTY_PLACE)
  const [date, setDate] = useState(initialDate)
  const [time, setTime] = useState(initialTime)
  const [load, setLoad] = useState('')
  const [interval, setInterval] = useState<IntervalMiles>(25)
  const [errors, setErrors] = useState<FieldErrors>({})

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (loading) return
    const result = validateTrip({
      origin: origin.place,
      destination: destination.place,
      departure: date && time ? `${date}T${time}` : '',
      loadLb: load,
      interval,
    })
    setErrors(result.errors)
    if (result.request) onSubmit(result.request)
  }

  return (
    <form ref={ref} className={styles.form} onSubmit={handleSubmit} noValidate aria-label="Trip details">
      <PlaceField
        label="From"
        text={origin.text}
        selected={origin.place}
        error={errors.origin}
        onTextChange={(text) => setOrigin({ text, place: null })}
        onSelect={(place) => setOrigin({ text: place.label, place })}
      />
      <PlaceField
        label="To"
        text={destination.text}
        selected={destination.place}
        error={errors.destination}
        onTextChange={(text) => setDestination({ text, place: null })}
        onSelect={(place) => setDestination({ text: place.label, place })}
      />

      <div>
        <div className={styles.pair}>
          <div>
            <label className={fieldStyles.label} htmlFor="trip-date">
              Depart
            </label>
            <input
              id="trip-date"
              type="date"
              className={`${fieldStyles.input} ${errors.departure ? fieldStyles.invalid : ''}`}
              value={date}
              onChange={(event) => setDate(event.target.value)}
              aria-invalid={errors.departure ? true : undefined}
              aria-describedby={errors.departure ? 'trip-departure-error' : undefined}
            />
          </div>
          <div>
            <label className={fieldStyles.label} htmlFor="trip-time">
              Time
            </label>
            <input
              id="trip-time"
              type="time"
              className={`${fieldStyles.input} ${errors.departure ? fieldStyles.invalid : ''}`}
              value={time}
              onChange={(event) => setTime(event.target.value)}
              aria-invalid={errors.departure ? true : undefined}
              aria-describedby={errors.departure ? 'trip-departure-error' : undefined}
            />
          </div>
        </div>
        {errors.departure ? (
          <div id="trip-departure-error" className={fieldStyles.error}>
            {errors.departure}
          </div>
        ) : null}
      </div>

      <div className={styles.pair}>
        <div>
          <label className={fieldStyles.label} htmlFor="trip-load">
            Load (lb)
          </label>
          <input
            id="trip-load"
            className={`${fieldStyles.input} ${errors.loadLb ? fieldStyles.invalid : ''}`}
            inputMode="numeric"
            placeholder="e.g. 42,000"
            value={load}
            onChange={(event) => setLoad(event.target.value)}
            aria-invalid={errors.loadLb ? true : undefined}
            aria-describedby={errors.loadLb ? 'trip-load-error' : undefined}
          />
        </div>
        <div>
          <span className={fieldStyles.label}>Checkpoint every</span>
          <IntervalControl value={interval} onChange={setInterval} />
        </div>
      </div>
      {errors.loadLb ? (
        <div id="trip-load-error" className={fieldStyles.error} style={{ marginTop: -8 }}>
          {errors.loadLb}
        </div>
      ) : null}

      <Button type="submit" disabled={loading}>
        {loading ? 'Comparing routes…' : 'Compare routes'}
      </Button>
    </form>
  )
}
