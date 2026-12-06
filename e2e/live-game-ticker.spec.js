import { test, expect } from '@playwright/test'

// The game page fetches from /api; the preview server has no proxy, so the
// scoreboard and box score are served from fixtures at the network layer
const GAME = {
  id: '402',
  startTime: '2026-12-06T20:00:00Z',
  status: { state: 'in', period: 3, clock: '8:12', detail: '8:12 - 3rd', completed: false },
  broadcasts: [],
  homeTeam: { name: 'Houston Rockets', abbreviation: 'HOU', score: 72, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Phoenix Suns', abbreviation: 'PHX', score: 51, logo: null, record: null, homeAway: 'away' },
}

const liveBox = (homeScore, clock) => ({
  gameId: '402',
  fetchedAt: new Date().toISOString(),
  teams: [],
  live: { status: { state: 'in', period: 3, clock, detail: `${clock} - 3rd`, completed: false }, homeScore, awayScore: 51 },
})

test('a live game page ticks its score on the 5s box score poll', async ({ page }) => {
  await page.clock.install()
  await page.route('**/api/scores', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { leagues: { nba: { league: 'nba', sport: 'basketball', label: 'NBA', fetchedAt: '2026-12-06T20:00:00Z', games: [GAME] } } },
        error: null,
      },
    })
  )
  let polls = 0
  await page.route('**/api/scores/nba/games/402', (route) => {
    polls += 1
    const box = polls === 1 ? liveBox(72, '8:12') : liveBox(75, '7:40')
    return route.fulfill({ json: { success: true, data: box, error: null } })
  })

  await page.goto('/sports/402')
  const header = page.locator('.game-page-header')
  await expect(header).toContainText('72')
  await expect(header).toContainText('8:12 - 3rd')

  await page.clock.runFor(5_000)
  await expect(header).toContainText('75')
  await expect(header).toContainText('7:40 - 3rd')
  expect(polls).toBeGreaterThanOrEqual(2)
})
