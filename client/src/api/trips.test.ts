import { afterEach, describe, expect, it, vi } from 'vitest'
import { realRequest, realResponse } from '../test/fixtures'
import { analyzeTrip, searchPlaces } from './trips'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('searchPlaces', () => {
  it('URL-encodes the query and returns the places', async () => {
    const places = [{ name: 'Dallas', label: 'Dallas, Texas, United States', lat: 32.78, lon: -96.8 }]
    const fetchMock = vi.fn(async (_url: string) => json({ places }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(searchPlaces('Dallas, TX & more')).resolves.toEqual(places)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/geocode/?q=Dallas%2C%20TX%20%26%20more')
  })

  it('returns an empty list when nothing matches', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ places: [] })))
    await expect(searchPlaces('zzzz')).resolves.toEqual([])
  })
})

describe('analyzeTrip', () => {
  it('posts the request to /analyze/ and returns the response', async () => {
    const response = realResponse()
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => json(response))
    vi.stubGlobal('fetch', fetchMock)

    await expect(analyzeTrip(realRequest)).resolves.toEqual(response)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/analyze/')
    expect(JSON.parse(init?.body as string)).toEqual(realRequest)
  })
})
