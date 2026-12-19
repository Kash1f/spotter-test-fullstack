export interface Failure {
  /** Safe to show to the user. */
  message: string
  /** Our API error code ("rate_limited", "no_route", ...) or "error". */
  code: string
}

/** Turn anything thrown into a message we can show. ApiError messages are already user-friendly. */
export function toFailure(error: unknown): Failure {
  if (error instanceof Error) {
    const code = 'code' in error && typeof error.code === 'string' ? error.code : 'error'
    return { message: error.message, code }
  }
  return { message: 'Something went wrong. Please try again.', code: 'error' }
}
