import { test, expect } from '@playwright/test'
import { teamKits } from '../src/components/sports/replay/kit.js'
import { SPORTS, yardToX } from '../src/components/sports/replay/surfaces.js'

const GAME = {
  id: '701',
  startTime: '2026-12-06T18:00:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Chiefs', abbreviation: 'KC', score: 0, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Bills', abbreviation: 'BUF', score: 0, logo: null, record: null, homeAway: 'away' },
}

const play = (id, text, replay) => ({ id, text, clock: '9:00', team: 'KC', awayScore: 0, homeScore: 0, scoring: false, replay })
const run = (id, text, start, end) => play(id, text, { kind: 'run', side: 'home', start, end, down: 1, distance: 10, player: null })

const PLAYS = {
  groups: [
    {
      title: '1st Quarter',
      subtitle: null,
      team: null,
      plays: [run('1', 'I. Pacheco run for 18 yards', 30, 48), run('2', 'I. Pacheco run for loss of 8', 48, 40)],
    },
  ],
}

const BOX = { gameId: '701', fetchedAt: 'x', teams: [], plays: PLAYS }
const ok = (data) => ({ json: { success: true, data, error: null } })

// Same hash fromFeed uses to give each drive its own row
function lane(id) {
  let h = 0
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return 0.38 + (h % 25) / 100
}

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

// Pixels close to the team color along the play's lane, between two yard
// lines, counted in surface pixels whatever the canvas resolution
function trailPixels(canvas, { y, from, to, rgb }) {
  const surfaceWidth = SPORTS.football.surface.width
  return canvas.evaluate((c, { y, from, to, rgb, surfaceWidth }) => {
    const res = c.width / surfaceWidth
    const row = c.getContext('2d').getImageData(Math.round(from * c.width), Math.round(y * c.height - 2 * res), Math.round((to - from) * c.width), 1).data
    let n = 0
    for (let i = 0; i < row.length; i += 4) {
      if (Math.abs(row[i] - rgb[0]) + Math.abs(row[i + 1] - rgb[1]) + Math.abs(row[i + 2] - rgb[2]) < 90) n++
    }
    return n / res
  }, { y, from, to, rgb, surfaceWidth })
}

test('a gaining play leaves a dotted trail from the snap to the tackle', async ({ page }) => {
  await page.route('**/api/scores', (route) =>
    route.fulfill(ok({ leagues: { nfl: { league: 'nfl', sport: 'football', label: 'NFL', games: [GAME] } } }))
  )
  await page.route('**/api/scores/nfl/games/701', (route) => route.fulfill(ok(BOX)))
  await page.route('**/api/scores/*/teams/*/schedule', (route) =>
    route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] }))
  )

  await page.goto('/sports/701?tab=plays')
  const replay = page.getByRole('region', { name: 'Play-by-play replay' })
  const canvas = replay.locator('canvas')
  const rgb = hex(teamKits('KC', 'BUF').home.primary)

  // Paused on the last play: a loss, so no trail
  await expect(canvas).toHaveAttribute('aria-label', /loss of 8/)
  const loss = { y: lane('0:1st Quarter'), from: yardToX(44), to: yardToX(48), rgb }
  // a stray pixel or two of the small offense's kits may cross the row, but no dots
  await expect.poll(() => trailPixels(canvas, loss)).toBeLessThan(5)

  await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /18 yards/ }).click()
  await expect(canvas).toHaveAttribute('aria-label', /18 yards/)
  // between the snap and the carrier's feet, clear of the sprite
  const gain = { y: lane('0:1st Quarter'), from: yardToX(32), to: yardToX(43), rgb }
  await expect.poll(() => trailPixels(canvas, gain)).toBeGreaterThan(10)
})
