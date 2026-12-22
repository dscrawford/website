import { test, expect } from '@playwright/test'

// /sports installs as a standalone Chrome app and still opens offline

test.use({ serviceWorkers: 'allow' })

const SCORES = { success: true, data: { leagues: {} }, error: null }

test.beforeEach(async ({ context }) => {
  await context.route('**/api/**', (route) => route.fulfill({ json: SCORES }))
})

test('only the sports pages link the app manifest', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0)

  await page.goto('/sports')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/sports.webmanifest')
})

test('Chrome considers /sports installable', async ({ page, request }) => {
  await page.goto('/sports')
  await page.evaluate(() => navigator.serviceWorker.ready)

  const cdp = await page.context().newCDPSession(page)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  // Playwright contexts are always incognito, where Chrome never installs apps
  expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([])

  const manifest = await (await request.get('/sports.webmanifest')).json()
  expect(manifest).toMatchObject({ start_url: '/sports', scope: '/sports', display: 'standalone' })
  for (const icon of manifest.icons) {
    const res = await request.get(icon.src)
    expect(res.ok()).toBe(true)
    expect(res.headers()['content-type']).toBe('image/png')
  }
})

test('the installed app opens offline and never caches scores', async ({ page, context }) => {
  await page.goto('/sports')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
  // A controlled load puts the hashed bundle in the cache
  await page.reload()
  await expect(page.locator('.sports-title')).toBeVisible()

  await context.setOffline(true)
  await page.goto('/sports/teams/nfl/6')
  await expect(page.locator('.offline-banner')).toBeVisible()

  const cached = await page.evaluate(async () => {
    const urls = []
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname)
    }
    return urls
  })
  expect(cached).toContain('/sports')
  expect(cached.some((p) => p.startsWith('/assets/'))).toBe(true)
  expect(cached.some((p) => p.startsWith('/api/'))).toBe(false)
  await context.setOffline(false)
})
