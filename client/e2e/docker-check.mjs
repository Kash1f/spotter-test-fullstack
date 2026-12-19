// Checks the Docker setup (http://localhost:8080) in a real browser: start it first with
//   docker compose up --build        then run:   npm run e2e:docker
// The two API calls are answered locally with a saved real response, so it uses no Mapbox quota.
//
// Why this exists: nginx once served the map library's web worker (.mjs) as application/octet-stream.
// The browser refused to run it, so routes and checkpoints did not draw, while the background and
// HTML markers still did. Unit tests and `vite preview` could not see that; only nginx can.
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const BASE = process.env.APP_URL ?? 'http://localhost:8080/'
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const response = JSON.parse(readFileSync(new URL('../src/test/fixtures/analyze-denver-sacramento.json', import.meta.url), 'utf8')).response

const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${detail})`}`)
  if (!ok) failures.push(name)
}

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
  const errors = []
  const workerTypes = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/tiles|openfreemap|Failed to load resource/i.test(m.text()) && errors.push(m.text()))
  page.on('response', (r) => { if (/maplibre-gl-worker/.test(r.url())) workerTypes.push(r.headers()['content-type'] ?? '') })
  await page.route('**/api/geocode/**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q')
    r.fulfill({ json: { places: [q.startsWith('Den') ? { name: 'Denver', label: 'Denver, Colorado', lat: 39.74, lon: -104.99 } : { name: 'Sacramento', label: 'Sacramento, California', lat: 38.58, lon: -121.49 }] } })
  })
  await page.route('**/api/analyze/**', (r) => r.fulfill({ json: response }))

  await page.goto(BASE)
  await page.getByRole('combobox', { name: 'From' }).fill('Den'); await page.getByRole('option').first().click()
  await page.getByRole('combobox', { name: 'To' }).fill('Sac'); await page.getByRole('option').first().click()
  await page.getByLabel('Load (lb)').fill('45000')
  await page.getByRole('button', { name: 'Compare routes' }).click()
  await page.getByRole('region', { name: /recommended/i }).waitFor({ timeout: 30000 })
  await page.waitForTimeout(4000)

  check('the map canvas is on the page', (await page.locator('canvas.maplibregl-canvas').count()) === 1)
  check('the map worker was served', workerTypes.length > 0, 'no worker request seen')
  check('the worker is served as JavaScript (not octet-stream)', workerTypes.length > 0 && workerTypes.every((t) => /javascript/.test(t)), workerTypes.join(', '))

  // A drawn route line has blue pixels; a missing worker leaves only the grey background. A WebGL canvas
  // cannot be read back directly, so take a real screenshot of the map and count pixels in the page.
  const shot = (await page.locator('canvas.maplibregl-canvas').screenshot()).toString('base64')
  const blue = await page.evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + base64)).blob())
    const copy = document.createElement('canvas')
    copy.width = image.width; copy.height = image.height
    const ctx = copy.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const { data } = ctx.getImageData(0, 0, copy.width, copy.height)
    let n = 0
    for (let i = 0; i < data.length; i += 4) if (data[i + 2] > 140 && data[i] < 70 && data[i + 1] > 60 && data[i + 1] < 120) n++
    return n
  }, shot)
  check('route lines are drawn on the map (blue pixels on the canvas)', blue > 200, `blue pixels: ${blue}`)
  check('no page errors', errors.length === 0, errors.join(' | '))
} finally {
  await browser.close()
}
console.log(failures.length === 0 ? '\nDocker setup works in a real browser.' : `\n${failures.length} check(s) failed: ${failures.join('; ')}`)
process.exit(failures.length === 0 ? 0 : 1)
