import { test, expect } from '@playwright/test'

// A miss goes straight on to its rebound, and the replay art is fetched from
// content-hashed URLs, so a redrawn sprite strip never meets a stale cached one

const GAME = {
  id: '905',
  startTime: '2026-12-06T18:00:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Pistons', abbreviation: 'DET', score: 0, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Celtics', abbreviation: 'BOS', score: 0, logo: null, record: null, homeAway: 'away' },
}

const play = (id, text, team, replay) => ({ id, text, clock: '9:00', team, awayScore: 0, homeScore: 0, scoring: false, replay })
const PLAYS = {
  groups: [
    {
      title: '1st Quarter',
      subtitle: null,
      team: null,
      plays: [
        play('1', 'Jayson Tatum misses 18-foot jumper', 'BOS', { kind: 'jumper', side: 'away', spot: { x: 30, y: 18 }, made: false, blocked: false, player: null }),
        play('2', 'Cade Cunningham defensive rebound', 'DET', { kind: 'rebound', side: 'home', spot: null, made: null, offensive: false, player: null }),
      ],
    },
  ],
}

const ok = (data) => ({ json: { success: true, data, error: null } })

test('basketball: a miss runs into the rebound, on hashed sprite art', async ({ page }) => {
  // no run-over between plays, so the miss alone sets the timing
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install({ time: new Date('2026-12-07T00:00:00Z') })
  const art = []
  page.on('request', (r) => /basketball-player/.test(r.url()) && art.push(new URL(r.url()).pathname))
  await page.route('**/api/scores', (route) => route.fulfill(ok({ leagues: { nba: { league: 'nba', sport: 'basketball', label: 'NBA', games: [GAME] } } })))
  await page.route('**/api/scores/nba/games/905', (route) => route.fulfill(ok({ gameId: '905', fetchedAt: 'x', teams: [], plays: PLAYS })))
  await page.route('**/api/scores/*/teams/*/schedule', (route) => route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] })))

  await page.goto('/sports/905?tab=plays')
  const replay = page.getByRole('region', { name: 'Play-by-play replay' })
  const canvas = replay.locator('canvas')
  await expect(canvas).toHaveAttribute('aria-label', /defensive rebound/)

  await expect.poll(() => art.length).toBeGreaterThan(0)
  for (const path of art) expect(path).toMatch(/^\/assets\/basketball-player(-kit)?-[\w-]{6,}\.png$/)

  await replay.getByRole('button', { name: /misses 18-foot jumper/ }).click()
  await page.clock.pauseAt(new Date('2026-12-07T00:01:00Z'))
  await replay.getByRole('button', { name: 'Play replay' }).click()
  await page.clock.runFor(1200)
  await expect(canvas).toHaveAttribute('aria-label', /misses/)
  // the miss lands at 80% of its 1700ms, and the rebound starts right then
  await page.clock.runFor(300)
  await expect(canvas).toHaveAttribute('aria-label', /defensive rebound/)
})
