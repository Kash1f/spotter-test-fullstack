import type { ApiErrorBody } from '../types/api'

// Single place that knows where the backend lives.
// Dev: "/api" (proxied by Vite to Django). Prod: set VITE_API_BASE_URL.
const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '/api'

/** A failed API call: the HTTP status (0 = never reached the server), our error code and a message safe to show. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown

  constructor(message: string, status: number, code = 'error', details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

export function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  return request<T>(path, { signal })
}

export function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
}

async function request<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init)
  } catch (error) {
    if (isAbortError(error)) throw error // a cancelled request is not a failure
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0, 'network_error')
  }

  if (!response.ok) throw await toApiError(response)

  try {
    return (await response.json()) as T
  } catch {
    throw new ApiError('The server sent an unreadable response.', response.status, 'bad_response')
  }
}

/** Reads our {"error": {code, message, details}} body; falls back to a generic message. */
async function toApiError(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as Partial<ApiErrorBody>
    if (body.error && typeof body.error.message === 'string') {
      return new ApiError(body.error.message, response.status, body.error.code ?? 'error', body.error.details)
    }
  } catch {
    // not JSON: fall through to the generic message
  }
  // 502/503/504 with no body of ours: a proxy or gateway answered because nothing is listening behind it.
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    return new ApiError("Can't reach the server. Check that the backend is running, then try again.", response.status, 'server_unreachable')
  }
  return new ApiError(`The request failed (HTTP ${response.status}).`, response.status)
}
