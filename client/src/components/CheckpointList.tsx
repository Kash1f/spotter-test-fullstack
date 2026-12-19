import { RISK_LABEL } from '../lib/risk'
import { iconFor, type Selection } from '../lib/mapData'
import { routeLetter } from '../lib/routes'
import { formatEta } from '../lib/time'
import type { Route } from '../types/api'
import { RiskIcon } from './RiskIcon'
import styles from './CheckpointList.module.css'

interface Props {
  route: Route
  selection: Selection | null
  onSelect: (selection: Selection) => void
}

/**
 * The selected route's checkpoints as a list. It is the keyboard and screen-reader way to
 * reach what the map shows with a mouse, and it drives the same selection as clicking the map.
 */
export function CheckpointList({ route, selection, onSelect }: Props) {
  const letter = routeLetter(route.index)
  return (
    <details className={styles.details}>
      <summary className={styles.summary}>
        Checkpoints for Route {letter} ({route.checkpoints.length})
      </summary>
      <ol className={styles.list}>
        {route.checkpoints.map((checkpoint) => {
          const selected = selection?.routeIndex === route.index && selection.checkpointIndex === checkpoint.index
          const icon = iconFor(checkpoint)
          const label = checkpoint.risk ? RISK_LABEL[checkpoint.risk.level] : 'No forecast'
          return (
            <li key={checkpoint.index}>
              <button
                type="button"
                className={selected ? styles.itemSelected : styles.item}
                aria-pressed={selected}
                onClick={() => onSelect({ routeIndex: route.index, checkpointIndex: checkpoint.index })}
              >
                <span className={styles.mile}>Mile {Math.round(checkpoint.distance_miles)}</span>{' '}
                <span className={styles.eta}>{formatEta(checkpoint.eta)}</span>{' '}
                <span className={styles.risk}>
                  <RiskIcon kind={icon} />
                  {label}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </details>
  )
}
