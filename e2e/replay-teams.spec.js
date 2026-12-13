import { test, expect } from '@playwright/test'
import { teamKits } from '../src/components/sports/replay/kit.js'

const GAME = {
  id: '702',
  startTime: '2026-12-06T18:00:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Chiefs', abbreviation: 'KC', score: 0, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Bills', abbreviation: 'BUF', score: 0, logo: null, record: null, homeAway: 'away' },
}

const play = (id, text, replay) => ({ id, text, clock: '9:00', team: 'KC', awayScore: 0, homeScore: 0, scoring: false, replay })
const PLAYS = {
  groups: [
    {
      title: '1st Quarter',
      subtitle: null,
      team: null,
      plays: [play('1', 'P. Mahomes pass short right to T. Kelce for 15 yards', { kind: 'pass', side: 'home', start: 30, end: 45, down: 1, distance: 10, player: null })],
    },
  ],
}

const ok = (data) => ({ json: { success: true, data, error: null } })
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

// Pixels close to a kit color anywhere on the canvas
function kitPixels(canvas, rgb) {
  return canvas.evaluate((c, rgb) => {
    const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - rgb[0]) + Math.abs(data[i + 1] - rgb[1]) + Math.abs(data[i + 2] - rgb[2]) < 60) n++
    }
    return n
  }, rgb)
}

test('both teams take the field, the defense in its own kit', async ({ page }) => {
  await page.route('**/api/scores', (route) =>
    route.fulfill(ok({ leagues: { nfl: { league: 'nfl', sport: 'football', label: 'NFL', games: [GAME] } } }))
  )
  await page.route('**/api/scores/nfl/games/702', (route) => route.fulfill(ok({ gameId: '702', fetchedAt: 'x', teams: [], plays: PLAYS })))
  await page.route('**/api/scores/*/teams/*/schedule', (route) =>
    route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] }))
  )

  await page.goto('/sports/702?tab=plays')
  const canvas = page.getByRole('region', { name: 'Play-by-play replay' }).locator('canvas')
  await expect(canvas).toHaveAttribute('aria-label', /15 yards/)
  const kits = teamKits('KC', 'BUF')
  // a home play used to show only the home carrier; now the away defense is out there too
  await expect.poll(() => kitPixels(canvas, hex(kits.away.primary))).toBeGreaterThan(200)
  await expect.poll(() => kitPixels(canvas, hex(kits.home.primary))).toBeGreaterThan(200)
})
