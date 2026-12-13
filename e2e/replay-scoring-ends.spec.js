import { test, expect } from '@playwright/test'

// Solid-color stand-in logos, served same-origin so the canvas stays readable
const AWAY_RGB = [255, 0, 255]
const HOME_RGB = [0, 255, 255]
const svg = ([r, g, b]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="rgb(${r},${g},${b})"/></svg>`

const team = (name, abbreviation, homeAway) => ({ name, abbreviation, score: 0, logo: `/test-logos/${homeAway}.svg`, record: null, homeAway })
const game = (id) => ({
  id,
  startTime: '2026-10-10T16:30:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: team('Sooners', 'OU', 'home'),
  awayTeam: team('Longhorns', 'TEX', 'away'),
})

const feed = (replay) => ({
  groups: [{ title: '1st Quarter', subtitle: null, team: null, plays: [{ id: '1', text: 'Sample play', clock: '9:00', team: 'TEX', awayScore: 0, homeScore: 0, scoring: false, replay }] }],
})

const SPORTS = {
  football: { league: 'ncaaf', id: '801', replay: { kind: 'run', side: 'away', start: 50, end: 46, down: 1, distance: 10, player: null } },
  basketball: { league: 'cbb', id: '802', replay: { kind: 'rebound', side: 'away', spot: { x: 25, y: 8 }, made: null, blocked: false, offensive: false, player: null } },
}

const ok = (data) => ({ json: { success: true, data, error: null } })

// Pixels of a logo's color in a vertical strip of the canvas
function logoPixels(canvas, { from, to, rgb }) {
  return canvas.evaluate((c, { from, to, rgb }) => {
    const x = Math.round(from * c.width)
    const data = c.getContext('2d').getImageData(x, 0, Math.round(to * c.width) - x, c.height).data
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - rgb[0]) + Math.abs(data[i + 1] - rgb[1]) + Math.abs(data[i + 2] - rgb[2]) < 40) n++
    }
    return n
  }, { from, to, rgb })
}

for (const [sport, { league, id, replay }] of Object.entries(SPORTS)) {
  test(`${sport}: each end carries the logo of the team scoring there`, async ({ page }) => {
    await page.route('**/test-logos/*.svg', (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: svg(route.request().url().includes('away') ? AWAY_RGB : HOME_RGB) })
    )
    await page.route('**/api/scores', (route) =>
      route.fulfill(ok({ leagues: { [league]: { league, sport, label: league.toUpperCase(), games: [game(id)] } } }))
    )
    await page.route(`**/api/scores/${league}/games/${id}`, (route) => route.fulfill(ok({ gameId: id, fetchedAt: 'x', teams: [], plays: feed(replay) })))
    await page.route('**/api/scores/*/teams/*/schedule', (route) =>
      route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] }))
    )

    await page.goto(`/sports/${id}?tab=plays`)
    const canvas = page.getByRole('region', { name: 'Play-by-play replay' }).locator('canvas')
    await expect(canvas).toHaveAttribute('aria-label', /Sample play/)

    // away (TEX) scores left, home (OU) scores right
    const left = { from: 0, to: 0.15 }
    const right = { from: 0.85, to: 1 }
    await expect.poll(() => logoPixels(canvas, { ...left, rgb: AWAY_RGB })).toBeGreaterThan(100)
    await expect.poll(() => logoPixels(canvas, { ...right, rgb: HOME_RGB })).toBeGreaterThan(100)
    expect(await logoPixels(canvas, { ...left, rgb: HOME_RGB })).toBe(0)
    expect(await logoPixels(canvas, { ...right, rgb: AWAY_RGB })).toBe(0)
  })
}
