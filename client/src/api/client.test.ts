import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, getJson, isAbortError, postJson } from './client'

function mockFetch(impl: (url: string, init?: RequestInit) => Promise<Response>) {
  const fn = vi.fn(impl)
  vi.stubGlobal('fetch', fn)
  return fn
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('getJson', () => {
  it('returns the parsed body and calls the /api base URL', async () => {
    const fetchMock = mockFetch(async () => json({ status: 'ok' }))
    await expect(getJson<{ status: string }>('/health/')).resolves.toEqual({ status: 'ok' })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/health/')
  })

  it('passes the abort signal to fetch', async () => {
    const fetchMock = mockFetch(async () => json({}))
    const controller = new AbortController()
    await getJson('/x/', controller.signal)
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal)
  })
})

describe('postJson', () => {
  it('sends the body as JSON with a JSON content type', async () => {
    const fetchMock = mockFetch(async () => json({ ok: true }))
    await postJson('/analyze/', { load_lb: 45000 })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/analyze/')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    expect(JSON.parse(init?.body as string)).toEqual({ load_lb: 45000 })
  })
})

describe('error handling', () => {
  it("reads the backend's error body into an ApiError", async () => {
    mockFetch(async () => json({ error: { code: 'no_route', message: 'No drivable route was found.' } }, 422))
    const error = await getJson('/x/').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 422, code: 'no_route', message: 'No drivable route was found.' })
  })

  it('keeps validation details', async () => {
    const details = { load_lb: ['Ensure this value is greater than or equal to 0.'] }
    mockFetch(async () => json({ error: { code: 'invalid_request', message: 'The request is not valid.', details } }, 400))
    const error = (await getJson('/x/').catch((e: unknown) => e)) as ApiError
    expect(error.details).toEqual(details)
  })

  it('falls back to a generic message when the error body is not ours', async () => {
    mockFetch(async () => new Response('<html>Teapot</html>', { status: 418 }))
    const error = (await getJson('/x/').catch((e: unknown) => e)) as ApiError
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(418)
    expect(error.message).toContain('418')
    expect(error.message).not.toContain('html')
  })

  it.each([502, 503, 504])('says the server is unreachable for a bodiless gateway error (%i)', async (status) => {
    mockFetch(async () => new Response('', { status }))
    const error = (await getJson('/x/').catch((e: unknown) => e)) as ApiError
    expect(error).toMatchObject({ status, code: 'server_unreachable' })
    expect(error.message).toMatch(/can't reach the server/i)
  })

  it('keeps our own message for a 503 that carries our error body', async () => {
    mockFetch(async () => json({ error: { code: 'upstream_unavailable', message: 'Weather is down.' } }, 503))
    const error = (await getJson('/x/').catch((e: unknown) => e)) as ApiError
    expect(error).toMatchObject({ code: 'upstream_unavailable', message: 'Weather is down.' })
  })

  it('reports a network failure with status 0 and a friendly message', async () => {
    mockFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    const error = (await getJson('/x/').catch((e: unknown) => e)) as ApiError
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 0, code: 'network_error' })
    expect(error.message).not.toContain('Failed to fetch')
  })

  it('reports a 200 response that is not JSON', async () => {
    mockFetch(async () => new Response('not json', { status: 200 }))
    const error = (await getJson('/x/').catch((e: unknown) => e)) as ApiError
    expect(error).toMatchObject({ code: 'bad_response' })
  })

  it('lets a cancelled request through as an AbortError, not an ApiError', async () => {
    mockFetch(async () => {
      throw new DOMException('aborted', 'AbortError')
    })
    const error = await getJson('/x/').catch((e: unknown) => e)
    expect(isAbortError(error)).toBe(true)
    expect(error).not.toBeInstanceOf(ApiError)
  })
})
