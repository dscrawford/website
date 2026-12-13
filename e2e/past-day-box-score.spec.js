import { test, expect } from '@playwright/test'

// A game from a past day is only on that day's board, so its BOX SCORE
// link must carry the day; today's live board no longer has it

const GAME = {
  id: '401909456',
  startTime: '2026-12-12T00:30:00Z',
  status: { state: 'post', period: 4, clock: '0.0', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { id: '2', name: 'Boston Celtics', abbreviation: 'BOS', score: 94, logo: null, record: null, homeAway: 'home' },
  awayTeam: { id: '24', name: 'San Antonio Spurs', abbreviation: 'SA', score: 84, logo: null, record: null, homeAway: 'away' },
}

const BOX = {
  gameId: GAME.id,
  fetchedAt: 'x',
  live: { status: GAME.status, homeScore: 94, awayScore: 84 },
  teams: [
    {
      name: 'Boston Celtics',
      abbreviation: 'BOS',
      groups: [
        {
          name: 'starters',
          labels: ['MIN', 'PTS'],
          descriptions: ['Minutes', 'Points'],
          totals: ['240', '94'],
          players: [{ name: 'Jayson Tatum', shortName: 'J. Tatum', position: 'F', stats: ['38', '31'] }],
        },
      ],
    },
  ],
}

const envelope = (data) => ({ json: { success: true, data, error: null } })
const board = (games, date) => ({
  ...(date ? { date } : {}),
  leagues: { nba: { league: 'nba', sport: 'basketball', label: 'NBA', games } },
})

test.beforeEach(async ({ page }) => {
  await page.route('**/api/scores', (route) => route.fulfill(envelope(board([]))))
  await page.route('**/api/scores?date=*', (route) => {
    const date = new URL(route.request().url()).searchParams.get('date')
    route.fulfill(envelope(board(date === '2026-12-11' ? [GAME] : [], date)))
  })
  await page.route('**/api/scores/nba/games/*', (route) => route.fulfill(envelope(BOX)))
  await page.route('**/api/scores/nba/teams/*/schedule', (route) =>
    route.fulfill(envelope({ teamId: '2', team: null, season: '2027', fetchedAt: 'x', games: [] }))
  )
})

test("searching a past day's board opens that game's box score", async ({ page }) => {
  await page.goto('/sports?date=2026-12-11')
  await page.getByRole('searchbox').fill('celtics')
  await page.locator('#nba').getByRole('link', { name: /box score/i }).click()
  await expect(page).toHaveURL(/\/sports\/401909456\?league=nba&date=2026-12-11$/)
  await expect(page.getByText(/game not found/i)).toHaveCount(0)
  await expect(page.locator('.game-page-header')).toContainText('BOS')
  await expect(page.getByText('J. Tatum')).toBeVisible()
})

test("a linked game missing from its day's board still shows the box score", async ({ page }) => {
  await page.goto('/sports/401909456?league=nba&date=2026-12-10')
  await expect(page.getByText('J. Tatum')).toBeVisible()
  await expect(page.getByText(/game not found/i)).toHaveCount(0)
})
