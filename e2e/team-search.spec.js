import { test, expect } from '@playwright/test'

const GAME = {
  id: '401',
  startTime: '2026-09-04T20:00:00Z',
  status: { state: 'pre', detail: '7:00 PM', completed: false },
  broadcasts: [],
  homeTeam: { id: '6', name: 'Dallas Cowboys', abbreviation: 'DAL', score: 0, logo: null, homeAway: 'home' },
  awayTeam: { id: '21', name: 'Philadelphia Eagles', abbreviation: 'PHI', score: 0, logo: null, homeAway: 'away' },
}

// 14 "State" teams in college football, one in the NFL: two pages
const STATES = Array.from({ length: 14 }, (_, i) => ({
  id: String(100 + i),
  name: `State ${String.fromCharCode(65 + i)} Wildcats`,
  abbreviation: `ST${String.fromCharCode(65 + i)}`,
  logo: null,
}))
const DIRECTORY = {
  nfl: [
    { id: '6', name: 'Dallas Cowboys', abbreviation: 'DAL', logo: null },
    { id: '21', name: 'Philadelphia Eagles', abbreviation: 'PHI', logo: null },
  ],
  ncaaf: [{ id: '197', name: 'Oklahoma State Cowboys', abbreviation: 'OKST', logo: null }, ...STATES],
  nba: [],
  cbb: [],
  mlb: [],
}

test.describe('Team results in scoreboard search', () => {
  let directoryRequests
  test.beforeEach(async ({ page }) => {
    directoryRequests = 0
    const scores = { success: true, data: { leagues: { nfl: { league: 'nfl', label: 'NFL', games: [GAME] } } }, error: null }
    await page.route('**/api/scores', (route) => route.fulfill({ json: scores }))
    await page.route('**/api/scores?date=*', (route) => route.fulfill({ json: scores }))
    await page.route('**/api/scores/teams', (route) => {
      directoryRequests += 1
      return route.fulfill({ json: { success: true, data: { leagues: DIRECTORY }, error: null } })
    })
    await page.route('**/api/scores/players/search*', (route) =>
      route.fulfill({ json: { success: true, data: { query: '', players: [], fetchedAt: 'now' }, error: null } })
    )
    await page.route('**/api/scores/*/teams/*/schedule*', (route) =>
      route.fulfill({ json: { success: true, data: { teamId: '6', team: null, season: null, games: [], fetchedAt: null }, error: null } })
    )
  })

  test('appear after the games only while searching, and open the team page', async ({ page }) => {
    await page.goto('/sports')
    await expect(page.getByRole('heading', { name: 'NFL' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'TEAMS' })).toHaveCount(0)
    expect(directoryRequests).toBe(0)

    await page.getByRole('searchbox').fill('cowboys')
    const teams = page.getByRole('region', { name: 'TEAMS' })
    await expect(teams.getByRole('listitem')).toHaveCount(2)
    const nfl = await page.getByRole('heading', { name: 'NFL' }).boundingBox()
    expect((await teams.boundingBox()).y).toBeGreaterThan(nfl.y)

    await teams.getByRole('link', { name: 'Dallas Cowboys' }).click()
    await expect(page).toHaveURL(/\/sports\/teams\/nfl\/6$/)
  })

  test('page ten at a time and restart on a new query', async ({ page }) => {
    await page.goto('/sports')
    await page.getByRole('searchbox').fill('state')
    const teams = page.getByRole('region', { name: 'TEAMS' })
    await expect(teams.getByRole('listitem')).toHaveCount(10)
    await expect(teams.getByText('Teams 1–10 of 15')).toBeVisible()

    await teams.getByRole('button', { name: /next/i }).click()
    await expect(teams.getByRole('listitem')).toHaveCount(5)
    await expect(teams.getByText('Teams 11–15 of 15')).toBeVisible()

    await page.getByRole('searchbox').fill('state w')
    await expect(teams.getByText('Teams 1–10 of 14')).toBeVisible()
    expect(directoryRequests).toBe(1)
  })

  test('link to the season of a past day', async ({ page }) => {
    await page.goto('/sports?date=2024-01-08')
    await page.getByRole('searchbox').fill('okst')
    const link = page.getByRole('region', { name: 'TEAMS' }).getByRole('link', { name: 'Oklahoma State Cowboys' })
    await expect(link).toHaveAttribute('href', '/sports/teams/ncaaf/197?season=2023')
  })
})
