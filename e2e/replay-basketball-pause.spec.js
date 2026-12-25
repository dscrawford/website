import { test, expect } from '@playwright/test'

// A made basket only briefly stops the basketball replay, for as long as the
// visitor sets under advanced settings

const GAME = {
  id: '906',
  startTime: '2026-12-06T18:00:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Pistons', abbreviation: 'DET', score: 0, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Celtics', abbreviation: 'BOS', score: 3, logo: null, record: null, homeAway: 'away' },
}

const play = (id, text, team, replay, extra = {}) => ({ id, text, clock: '9:00', team, awayScore: 0, homeScore: 0, scoring: false, replay, ...extra })
const PLAYS = {
  groups: [
    {
      title: '1st Quarter',
      subtitle: null,
      team: null,
      plays: [
        play('1', 'Jayson Tatum makes 26-foot three point jumper', 'BOS', { kind: 'three', side: 'away', spot: { x: 25, y: 26 }, made: true, blocked: false, player: null }, { scoring: true, awayScore: 3 }),
        play('2', 'Cade Cunningham bad pass', 'DET', { kind: 'turnover', side: 'home', spot: { x: 25, y: 20 }, made: null, player: null }, { awayScore: 3 }),
      ],
    },
  ],
}

const ok = (data) => ({ json: { success: true, data, error: null } })

test('basketball: a basket pauses as long as the advanced setting says', async ({ page }) => {
  // no run-over between plays, so the basket alone sets the timing
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install({ time: new Date('2026-12-07T00:00:00Z') })
  await page.route('**/api/scores', (route) => route.fulfill(ok({ leagues: { nba: { league: 'nba', sport: 'basketball', label: 'NBA', games: [GAME] } } })))
  await page.route('**/api/scores/nba/games/906', (route) => route.fulfill(ok({ gameId: '906', fetchedAt: 'x', teams: [], plays: PLAYS })))
  await page.route('**/api/scores/*/teams/*/schedule', (route) => route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] })))

  await page.goto('/sports/906?tab=plays')
  const replay = page.getByRole('region', { name: 'Play-by-play replay' })
  const canvas = replay.locator('canvas')

  // the ball drops at 60% of the 3200ms play; half a second later it moves on
  await page.clock.pauseAt(new Date('2026-12-07T00:01:00Z'))
  await replay.getByRole('button', { name: /makes 26-foot/ }).click()
  await replay.getByRole('button', { name: 'Play replay' }).click()
  await page.clock.runFor(2300)
  await expect(canvas).toHaveAttribute('aria-label', /makes 26-foot/)
  await page.clock.runFor(300)
  await expect(canvas).toHaveAttribute('aria-label', /bad pass/)
  await page.clock.runFor(2000) // the turnover plays out and the replay stops

  await replay.getByText('Advanced settings').click()
  const pause = replay.getByRole('slider', { name: 'Pause after scores and fouls' })
  await expect(pause).toHaveValue('500')
  await pause.fill('2000')
  await expect(replay.locator('.pbp-setting output')).toHaveText('2.0s')

  await replay.getByRole('button', { name: /makes 26-foot/ }).click()
  await replay.getByRole('button', { name: 'Play replay' }).click()
  await page.clock.runFor(3700)
  await expect(canvas).toHaveAttribute('aria-label', /makes 26-foot/)
  await page.clock.runFor(400)
  await expect(canvas).toHaveAttribute('aria-label', /bad pass/)

  // remembered on the next visit
  await page.reload()
  await page.getByRole('region', { name: 'Play-by-play replay' }).getByText('Advanced settings').click()
  await expect(page.getByRole('slider', { name: 'Pause after scores and fouls' })).toHaveValue('2000')
})
