import { useId, useState, type KeyboardEvent } from 'react'
import { usePlaceSearch } from '../hooks/usePlaceSearch'
import type { Place } from '../types/api'
import styles from './Field.module.css'

interface PlaceFieldProps {
  label: string
  /** The text in the box. */
  text: string
  /** The place picked from the suggestions, or null while the text is just typed. */
  selected: Place | null
  error?: string
  onTextChange: (text: string) => void
  onSelect: (place: Place) => void
}

/**
 * Text box with a suggestion list (the ARIA "combobox" pattern). A trip can only be
 * submitted with a PICKED place, because we need its coordinates; typing again clears the pick.
 */
export function PlaceField({ label, text, selected, error, onTextChange, onSelect }: PlaceFieldProps) {
  const id = useId()
  const listId = `${id}-list`
  const errorId = `${id}-error`
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)

  const search = usePlaceSearch(text, open && selected === null)
  const showList = open && selected === null && search.status !== 'idle'
  const optionId = (i: number) => `${id}-opt-${i}`

  function choose(place: Place) {
    onSelect(place)
    setOpen(false)
    setActive(-1)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setOpen(false)
      return
    }
    if (search.places.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActive((i) => (i + 1) % search.places.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => (i <= 0 ? search.places.length - 1 : i - 1))
    } else if (event.key === 'Enter' && showList && active >= 0) {
      event.preventDefault() // pick the suggestion instead of submitting the form
      choose(search.places[active])
    }
  }

  return (
    <div className={styles.wrap}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={`${styles.input} ${error ? styles.invalid : ''}`}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        autoComplete="off"
        placeholder="City or address"
        value={text}
        onChange={(event) => {
          onTextChange(event.target.value)
          setOpen(true)
          setActive(-1)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      <ul id={listId} role="listbox" aria-label={`${label} suggestions`} className={styles.list} hidden={!showList}>
        {search.status === 'loading' && <li className={styles.status}>Searching…</li>}
        {search.status === 'error' && <li className={styles.status}>{search.error}</li>}
        {search.status === 'ready' && search.places.length === 0 && <li className={styles.status}>No places found</li>}
        {search.places.map((place, i) => (
          <li
            key={`${place.lat},${place.lon},${place.label}`}
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            className={i === active ? styles.optionActive : styles.option}
            // mouse-down (not click) so the input's blur does not close the list first
            onMouseDown={(event) => {
              event.preventDefault()
              choose(place)
            }}
          >
            {place.label}
          </li>
        ))}
      </ul>
      {error ? (
        <div id={errorId} className={styles.error}>
          {error}
        </div>
      ) : null}
    </div>
  )
}
