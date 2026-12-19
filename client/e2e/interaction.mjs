// Real-browser interaction check: real Chrome, real mouse and touch events, WebGL map.
// Run:  npm run e2e   (starts the dev server itself; uses the dev-only ?demo=hazard data,
// so it needs no backend, no Mapbox call and no weather request).
// It needs Google Chrome installed; set CHROME_PATH if it is not in the default place.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'

const PORT = 5199
const URL = `http://localhost:${PORT}/?demo=hazard`
const CHROME =
  process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'

const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${detail})`}`)
  if (!ok) failures.push(name)
}

const vite = spawn(`npx vite --port ${PORT} --strictPort`, { shell: true, stdio: 'ignore' })
const stop = () => {
  // npx runs vite as a child of a shell: kill the whole tree
  spawn('taskkill', ['/pid', String(vite.pid), '/T', '/F'], { stdio: 'ignore' })
}
for (let i = 0; i < 60; i++) {
  try {
    await fetch(`http://localhost:${PORT}/`)
    break
  } catch {
    await new Promise((r) => setTimeout(r, 500))
  }
}

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})

async function openPage(context) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/tiles|openfreemap|Failed to load resource/i.test(m.text()) && errors.push(m.text()))
  await page.goto(URL)
  await page.getByText('Constructed from a real response').waitFor({ timeout: 30000 })
  await page.locator('canvas.maplibregl-canvas').waitFor({ timeout: 30000 })
  await page.waitForTimeout(1500)
  return { page, errors }
}

try {
  // ---------- desktop, mouse ----------
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const { page, errors } = await openPage(desktop)

  // 1. clicking a route badge on the map selects that route
  const rowB = page.getByRole('button', { name: /^Route B/ })
  check('route B starts unselected', (await rowB.getAttribute('aria-pressed')) === 'false')
  await page.getByRole('button', { name: 'Show Route B' }).click()
  check('mouse click on the map badge selects route B', (await rowB.getAttribute('aria-pressed')) === 'true')

  // 2. clicking a list row selects another route
  const rowC = page.getByRole('button', { name: /^Route C/ })
  await rowC.click()
  check('mouse click on a route row selects route C', (await rowC.getAttribute('aria-pressed')) === 'true')
  check('and route B is no longer selected', (await rowB.getAttribute('aria-pressed')) === 'false')

  // 3. dragging the slider with the mouse changes the hour
  const slider = page.getByRole('slider', { name: 'Forecast hour after departure' })
  const box = await slider.boundingBox()
  const y = box.y + box.height / 2
  const x = (fraction) => box.x + 10 + (box.width - 20) * fraction // the thumb travels inside the track
  await page.mouse.move(x(0), y)
  await page.mouse.down()
  const label = page.locator('section[aria-label="Forecast time"]')
  const before = await label.innerText()
  for (let step = 1; step <= 10; step++) await page.mouse.move(x(step / 10 * 0.75), y)
  await page.mouse.up()
  const hour = Number(await slider.inputValue())
  check('dragging the slider with the mouse moves it to about hour 36', hour >= 33 && hour <= 39, `hour=${hour}`)
  check('the label changes with the slider', (await label.innerText()) !== before)

  // 4. keyboard on the slider
  await slider.focus()
  await page.keyboard.press('End')
  check('End key sets hour 48', (await slider.inputValue()) === '48')
  await page.keyboard.press('ArrowLeft')
  check('Left arrow steps back one hour', (await slider.inputValue()) === '47')
  await page.keyboard.press('Home')
  check('Home key sets hour 0', (await slider.inputValue()) === '0')

  // 5. heatmap toggle
  const toggle = page.getByRole('checkbox', { name: 'Heatmap' })
  await toggle.uncheck()
  check('the Heatmap checkbox turns off', !(await toggle.isChecked()))
  await toggle.check()

  // 6. a checkpoint can be chosen from the keyboard-reachable list, and its card opens
  await page.getByText(/^Checkpoints for Route/).click() // open the collapsed list
  const checkpoint = page.getByRole('button', { name: /^Mile \d+/ }).first()
  await checkpoint.focus()
  await page.keyboard.press('Enter')
  check('Enter on a checkpoint in the list selects it', (await checkpoint.getAttribute('aria-pressed')) === 'true')
  check('the checkpoint card opens over the map on a wide screen', (await page.locator('.maplibregl-popup').count()) === 1)

  // 7. a click on the map canvas itself, away from any route, does not break anything
  await page.mouse.click(box.x + 40, 300)
  check('no page errors during the desktop run', errors.length === 0, errors.join(' | '))
  await desktop.close()

  // ---------- phone, touch ----------
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const mobile = await openPage(phone)
  const p = mobile.page
  await p.getByRole('button', { name: 'Show Route B' }).tap()
  check('a tap on the map badge selects route B on a phone', (await p.getByRole('button', { name: /^Route B/ }).getAttribute('aria-pressed')) === 'true')
  const range = p.getByRole('slider', { name: 'Forecast hour after departure' })
  const rb = await range.boundingBox()
  await p.touchscreen.tap(rb.x + rb.width * 0.5, rb.y + rb.height / 2)
  const tapped = Number(await range.inputValue())
  check('a tap on the middle of the slider moves it to about hour 24', tapped >= 20 && tapped <= 28, `hour=${tapped}`)
  await p.getByText(/^Checkpoints for Route/).tap()
  const cp = p.getByRole('button', { name: /^Mile \d+/ }).first()
  await cp.scrollIntoViewIfNeeded()
  await cp.tap()
  check('a tap on a checkpoint shows its card inline (no popup) on a phone', (await p.locator('.maplibregl-popup').count()) === 0 && (await cp.getAttribute('aria-pressed')) === 'true')
  check('no page errors during the phone run', mobile.errors.length === 0, mobile.errors.join(' | '))
  await phone.close()
} finally {
  await browser.close()
  stop()
}

console.log(failures.length === 0 ? '\nAll interaction checks passed.' : `\n${failures.length} check(s) failed: ${failures.join('; ')}`)
process.exit(failures.length === 0 ? 0 : 1)
