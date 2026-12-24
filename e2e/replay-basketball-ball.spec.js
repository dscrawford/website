import { test, expect } from '@playwright/test'

// The basketball art has no ball in it; the replay simulates and draws one on
// every frame. The canvas reports the ball it just drew in data-ball.

const GAME = {
  id: '904',
  startTime: '2026-12-06T18:00:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Pistons', abbreviation: 'DET', score: 2, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Celtics', abbreviation: 'BOS', score: 0, logo: null, record: null, homeAway: 'away' },
}

const play = (id, text, team, replay, extra = {}) => ({ id, text, clock: '9:00', team, awayScore: 0, homeScore: 0, scoring: false, replay, ...extra })
const PLAYS = {
  groups: [
    {
      title: '1st Quarter',
      subtitle: null,
      team: null,
      plays: [
        play('1', 'Jayson Tatum misses 18-foot jumper', 'BOS', { kind: 'jumper', side: 'away', spot: { x: 30, y: 18 }, made: false, blocked: false, player: null }),
        play('2', 'Cade Cunningham defensive rebound', 'DET', { kind: 'rebound', side: 'home', spot: null, made: null, offensive: false, player: null }),
        play(
          '3',
          'Jalen Duren makes driving layup (Cade Cunningham assists)',
          'DET',
          { kind: 'layup', side: 'home', spot: { x: 25, y: 6 }, made: true, assisted: true, player: { name: 'Jalen Duren', jersey: '0' }, assister: { name: 'Cade Cunningham', jersey: '2' } },
          { scoring: true, homeScore: 2 }
        ),
      ],
    },
  ],
}

const ok = (data) => ({ json: { success: true, data, error: null } })
const BALL = [240, 124, 30] // drawReplay's basketball orange

// What the canvas says it drew, and how many ball-orange pixels sit there
function sample(canvas) {
  return canvas.evaluate((c, rgb) => {
    const [x, y, lift] = c.dataset.ball.split(',').map(Number)
    const scale = c.width / 800 // RES x the court art
    const cx = Math.round(x * c.width)
    const cy = Math.round((y - lift) * c.height)
    const r = Math.round(8 * scale)
    const data = c.getContext('2d').getImageData(cx - r, cy - r, r * 2, r * 2).data
    let orange = 0
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - rgb[0]) + Math.abs(data[i + 1] - rgb[1]) + Math.abs(data[i + 2] - rgb[2]) < 24) orange++
    }
    return { x, y, lift, orange, pose: c.dataset.pose, label: c.getAttribute('aria-label') }
  }, BALL)
}

test('basketball: the ball is drawn on every frame, and a rebound animates', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-07T00:00:00Z') })
  await page.route('**/api/scores', (route) => route.fulfill(ok({ leagues: { nba: { league: 'nba', sport: 'basketball', label: 'NBA', games: [GAME] } } })))
  await page.route('**/api/scores/nba/games/904', (route) => route.fulfill(ok({ gameId: '904', fetchedAt: 'x', teams: [], plays: PLAYS })))
  await page.route('**/api/scores/*/teams/*/schedule', (route) => route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] })))

  await page.goto('/sports/904?tab=plays')
  const replay = page.getByRole('region', { name: 'Play-by-play replay' })
  const canvas = replay.locator('canvas')
  await expect(canvas).toHaveAttribute('aria-label', /driving layup/)
  // the court art has to be in before pixels mean anything
  await expect.poll(() => canvas.evaluate((c) => c.getContext('2d').getImageData(c.width / 4, c.height / 2, 1, 1).data[3])).toBe(255)

  await replay.getByRole('button', { name: /misses 18-foot jumper/ }).click()
  await page.clock.pauseAt(new Date('2026-12-07T00:01:00Z'))
  await replay.getByRole('button', { name: 'Play replay' }).click()

  const frames = []
  // the miss, the hand-off, the rebound, the hand-off and the assisted layup
  for (let i = 0; i < 160; i++) {
    await page.clock.runFor(60)
    frames.push(await sample(canvas))
  }

  for (const f of frames) {
    expect(Number.isFinite(f.x) && Number.isFinite(f.y), f.label).toBe(true)
    expect(f.orange, `${f.label} ball at ${f.x},${f.y},${f.lift}`).toBeGreaterThan(20)
  }

  const rebound = frames.filter((f) => /defensive rebound/.test(f.label))
  expect(rebound.length).toBeGreaterThan(10)
  // down on the floor, and up into the rebounder's leap
  const lifts = rebound.map((f) => f.lift)
  expect(Math.max(...lifts)).toBeGreaterThan(0.25)
  expect(Math.min(...lifts)).toBeLessThan(0.08)
  // it follows the miss, so there is no second clank: the ball lies loose on
  // the floor, then only rises, off its last hop into the rebounder's leap
  const leap = rebound.findIndex((f) => f.pose === 'rebound')
  expect(leap).toBeGreaterThan(3)
  const before = rebound.slice(0, leap).map((f) => f.lift)
  const up = before.findIndex((lift) => lift > 0.08)
  expect(up).toBeGreaterThan(3)
  for (let i = up + 1; i < before.length; i++) expect(before[i], `frame ${i}: ${before}`).toBeGreaterThan(before[i - 1])
  const poses = new Set(rebound.map((f) => f.pose))
  expect(poses).toContain('run')
  expect(poses).toContain('rebound')
  const xs = rebound.map((f) => f.x)
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.03)
  // the layup comes after, so the whole sequence played through
  expect(frames.some((f) => /driving layup/.test(f.label))).toBe(true)
})
