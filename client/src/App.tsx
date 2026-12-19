import { useRef, useState } from 'react'
import { ForecastBar, MapSlot } from './components/MapSlot'
import { ResultsPanel } from './components/ResultsPanel'
import { TripForm } from './components/TripForm'
import { Button } from './components/Button'
import { useAnalysis } from './hooks/useAnalysis'
import type { AnalyzeRequest } from './types/api'
import styles from './App.module.css'

export default function App() {
  const { state, run } = useAnalysis()
  const [lastRequest, setLastRequest] = useState<AnalyzeRequest | null>(null)
  const formRef = useRef<HTMLFormElement>(null)

  function submit(request: AnalyzeRequest) {
    setLastRequest(request)
    void run(request)
  }

  const retry = () => {
    if (lastRequest) void run(lastRequest)
  }
  // On a phone the form collapses once results arrive; "Edit trip" brings it back.
  const [editing, setEditing] = useState(false)
  const collapsed = state.status === 'success' && !editing

  function edit() {
    setEditing(true)
    // wait for the form to be shown, then put the cursor in it
    requestAnimationFrame(() => formRef.current?.querySelector('input')?.focus())
  }

  return (
    <div className={styles.app}>
      <header className={styles.header}>
        <span className={lastRequest && collapsed ? `${styles.brand} ${styles.brandWithSummary}` : styles.brand}>Spotter</span>
        {lastRequest && collapsed ? (
          <div className={styles.summary}>
            <div className={styles.summaryText}>
              <div className={styles.summaryTitle}>
                {lastRequest.origin.label ?? 'Origin'} to {lastRequest.destination.label ?? 'Destination'}
              </div>
              <div className={styles.summaryMeta}>
                {lastRequest.load_lb.toLocaleString('en-US')} lb · every {lastRequest.interval_miles} mi
              </div>
            </div>
            <Button variant="secondary" onClick={edit}>
              Edit trip
            </Button>
          </div>
        ) : null}
      </header>
      <div className={styles.body}>
        <aside className={styles.sidebar}>
          <div className={collapsed ? styles.formCollapsed : undefined}>
            <TripForm
              ref={formRef}
              loading={state.status === 'loading'}
              onSubmit={(request) => {
                setEditing(false)
                submit(request)
              }}
            />
          </div>
          <ResultsPanel state={state} onRetry={retry} onEdit={edit} />
        </aside>
        <main className={styles.main}>
          <MapSlot />
          <ForecastBar />
        </main>
      </div>
    </div>
  )
}
