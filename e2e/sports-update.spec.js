import { test, expect } from '@playwright/test'

// An installed /sports app moves itself onto a newer deploy

const SCORES = { success: true, data: { leagues: {} }, error: null }
const NEW_BUILD = { build: 'a-newer-deploy' }

test.beforeEach(async ({ context }) => {
  await context.route('**/api/**', (route) => route.fulfill({ json: SCORES }))
})

async function openSports(page) {
  await page.goto('/sports')
  await expect(page.locator('.sports-title')).toBeVisible()
  await page.evaluate(() => (window.__sameDocument = true))
}

const sameDocument = (page) => page.evaluate(() => window.__sameDocument === true)

test('the deployed build reports the id its bundle carries', async ({ page, request }) => {
  const res = await request.get('/version.json')
  expect(res.ok()).toBe(true)
  const { build } = await res.json()
  expect(build).toEqual(expect.any(String))

  // A matching id means a fresh load never reloads itself
  await openSports(page)
  await page.waitForTimeout(500)
  expect(await sameDocument(page)).toBe(true)
})

test('an app resumed on a newer deploy reloads into it', async ({ page }) => {
  await openSports(page)
  await page.waitForTimeout(3_500)
  await page.route('**/version.json', (route) => route.fulfill({ json: NEW_BUILD }))

  const reloaded = page.waitForEvent('load')
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await reloaded
  expect(await sameDocument(page)).toBe(false)
})

test('an app in use offers the update instead of reloading', async ({ page }) => {
  await page.clock.install()
  await openSports(page)
  await page.route('**/version.json', (route) => route.fulfill({ json: NEW_BUILD }))

  await page.clock.fastForward('10:00')
  const banner = page.getByRole('button', { name: /update available/i })
  await expect(banner).toBeVisible()
  expect(await sameDocument(page)).toBe(true)

  const reloaded = page.waitForEvent('load')
  await banner.click()
  await reloaded
  expect(await sameDocument(page)).toBe(false)
})

test.describe('installed app', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test.beforeEach(async ({ page }) => {
    // Playwright can't launch a real standalone window, so fake its display mode
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window)
      window.matchMedia = (q) =>
        q === '(display-mode: standalone)' ? { ...real(q), matches: true, media: q } : real(q)
    })
  })

  test('pull-to-refresh reloads the page', async ({ page }) => {
    await openSports(page)
    const cdp = await page.context().newCDPSession(page)
    const point = (y) => [{ x: 195, y }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(120) })
    for (let y = 140; y <= 320; y += 20) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(y) })
    }
    await expect(page.getByRole('status', { name: 'Release to refresh' })).toBeVisible()

    const reloaded = page.waitForEvent('load')
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await reloaded
    expect(await sameDocument(page)).toBe(false)
  })
})
