import { useEffect, useState } from 'react'
import { getJson } from './api/client'

type BackendStatus = 'checking' | 'ok' | 'unreachable'

// Phase 0 placeholder: proves the frontend can reach the backend.
// Replaced by the real trip form and map in later phases.
export default function App() {
  const [status, setStatus] = useState<BackendStatus>('checking')

  useEffect(() => {
    getJson<{ status: string }>('/health/')
      .then(() => setStatus('ok'))
      .catch(() => setStatus('unreachable'))
  }, [])

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: '2rem' }}>
      <h1>Weather-Aware Truck Routing</h1>
      <p>Backend: {status}</p>
    </main>
  )
}
