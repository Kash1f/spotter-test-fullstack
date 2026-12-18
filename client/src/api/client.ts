// Single place that knows where the backend lives.
// Dev: "/api" (proxied by Vite to Django). Prod: set VITE_API_BASE_URL.
const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '/api'

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`)
  if (!response.ok) {
    throw new ApiError(`Request to ${path} failed`, response.status)
  }
  return (await response.json()) as T
}
