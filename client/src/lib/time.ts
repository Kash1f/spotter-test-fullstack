// Time helpers. The backend needs a departure WITH a timezone, and shows ETAs in UTC;
// the page shows times in the browser's own timezone.

const LOCAL_INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

/**
 * Turn a <input type="datetime-local"> value ("2026-12-21T08:00", the user's local time)
 * into an ISO string with an explicit zone ("...Z"). Returns null if it is not a real date.
 */
export function toDepartureIso(localValue: string): string | null {
  if (!LOCAL_INPUT.test(localValue)) return null
  const date = new Date(localValue) // parsed as LOCAL time, which is what the user meant
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** The next full hour, in the format <input type="datetime-local"> expects. */
export function defaultDepartureValue(now: Date = new Date()): string {
  const next = new Date(now)
  next.setMinutes(0, 0, 0)
  next.setHours(next.getHours() + 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${pad(next.getHours())}:${pad(next.getMinutes())}`
}

/** "Sat 7:25 PM CST" in the given timezone (default: the browser's). */
export function formatEta(iso: string, timeZone?: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone,
  }).format(date)
}

/** 46080 -> "12 h 48 min"; 2700 -> "45 min". */
export function formatDuration(seconds: number): string {
  const totalMinutes = Math.max(0, Math.round(seconds / 60))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} min`
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`
}

/** 808.1 -> "808 mi"; 1234.5 -> "1,235 mi". */
export function formatMiles(miles: number): string {
  return `${Math.round(miles).toLocaleString('en-US')} mi`
}
