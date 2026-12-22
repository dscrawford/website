import { test, expect } from '@playwright/test'

// Sample data: the preview server has no API, so every /api call is
// answered from these fixtures at the network layer
const LEBRON = {
  id: '1966',
  name: 'LeBron James',
  league: 'nba',
  position: 'F',
  headshot: null,
  team: { id: '20', name: 'Philadelphia 76ers', abbreviation: 'PHI', logo: null },
}

const game = (id, date, opp, result, teamScore, opponentScore, stats, home = false) => ({
  id,
  date,
  home,
  opponent: { id: opp[0], name: opp[1], abbreviation: opp[2], logo: null },
  result,
  teamScore,
  opponentScore,
  note: null,
  stats,
})

const LOG = {
  league: 'nba',
  playerId: '1966',
  athlete: { name: 'LeBron James', jersey: '23', position: 'F', headshot: null, team: LEBRON.team },
  season: '2027',
  seasons: [
    { value: '2027', label: '2026-27' },
    { value: '2026', label: '2025-26' },
  ],
  category: null,
  categories: [],
  labels: ['MIN', 'FG', 'REB', 'AST', 'PTS'],
  descriptions: ['Minutes', 'Field Goals Made-Attempted', 'Rebounds', 'Assists', 'Points'],
  sections: [
    {
      name: '2026-27 Regular Season',
      type: 'regular',
      games: [
        game('401909450', '2026-12-05T00:30:00Z', ['1', 'Atlanta Hawks', 'ATL'], 'L', '98', '107', ['36', '10-16', '4', '4', '28']),
        game('401909328', '2026-12-02T00:30:00Z', ['2', 'Boston Celtics', 'BOS'], 'W', '112', '104', ['27', '8-13', '7', '6', '21'], true),
      ],
    },
  ],
}

const ok = (data) => ({ json: { success: true, data, error: null } })

const BOARD_GAME = {
  id: '401909450',
  startTime: '2026-12-05T00:30:00Z',
  status: { state: 'post', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { id: '1', name: 'Atlanta Hawks', abbreviation: 'ATL', score: 107, logo: null, homeAway: 'home' },
  awayTeam: { id: '20', name: 'Philadelphia 76ers', abbreviation: 'PHI', score: 98, logo: null, homeAway: 'away' },
}

test.describe('Player search and pages', () => {
  let searches
  test.beforeEach(async ({ page }) => {
    searches = []
    const scores = { success: true, data: { leagues: { nba: { league: 'nba', label: 'NBA', games: [] } } }, error: null }
    await page.route('**/api/scores', (route) => route.fulfill({ json: scores }))
    await page.route('**/api/scores/teams', (route) => route.fulfill(ok({ leagues: { nfl: [], ncaaf: [], nba: [], cbb: [], mlb: [] } })))
    await page.route('**/api/scores/players/search*', (route) => {
      const q = new URL(route.request().url()).searchParams.get('q')
      searches.push(q)
      return route.fulfill(ok({ query: q, players: q.startsWith('leb') ? [LEBRON] : [], fetchedAt: 'now' }))
    })
    await page.route('**/api/scores/*/teams/*/schedule*', (route) =>
      route.fulfill(ok({ teamId: '1', team: null, season: null, games: [], fetchedAt: null }))
    )
    await page.route('**/api/scores/nba/players/1966*', (route) => route.fulfill(ok(LOG)))
  })

  test('search asks once typing pauses and lists players after teams', async ({ page }) => {
    await page.goto('/sports')
    const box = page.getByRole('searchbox')
    await box.pressSequentially('le', { delay: 20 })
    await page.waitForTimeout(500)
    expect(searches).toEqual([])
    await expect(page.getByRole('region', { name: 'PLAYERS' })).toHaveCount(0)

    await box.pressSequentially('bron', { delay: 20 })
    const players = page.getByRole('region', { name: 'PLAYERS' })
    await expect(players.getByRole('link', { name: 'LeBron James' })).toBeVisible()
    expect(searches).toEqual(['lebron'])
    const teams = await page.getByRole('region', { name: 'TEAMS' }).boundingBox()
    expect((await players.boundingBox()).y).toBeGreaterThan(teams.y)

    await players.getByRole('link', { name: 'LeBron James' }).click()
    await expect(page).toHaveURL(/\/sports\/players\/nba\/1966$/)
  })

  test('player page lists each game with its box score line', async ({ page }) => {
    await page.goto('/sports/players/nba/1966')
    await expect(page.getByRole('heading', { name: /LeBron James/ })).toBeVisible()
    const log = page.getByRole('region', { name: '2026-27 Regular Season' })
    await expect(log.getByRole('row')).toHaveCount(3)
    const first = log.getByRole('row').nth(1)
    await expect(first).toContainText('@ ATL')
    await expect(first).toContainText('10-16')

    await page.getByRole('combobox', { name: 'Season' }).selectOption('2026')
    await expect(page).toHaveURL(/\/sports\/players\/nba\/1966\?season=2026$/)

    await first.getByRole('link', { name: /box score/ }).click()
    await expect(page).toHaveURL(/\/sports\/401909450\?league=nba&date=2026-12-04$/)
  })

  test('player page sums up the season above the games', async ({ page }) => {
    const summary = [
      { label: 'Totals', source: 'espn', stats: ['63', '18-29', '11', '10', '49'] },
      { label: 'Averages', source: 'espn', stats: ['31.5', '9.0-14.5', '5.5', '5.0', '24.5'] },
      { label: 'Median', source: 'games', stats: ['31.5', '9-14.5', '5.5', '5', '24.5'] },
      { label: 'Min', source: 'games', stats: ['27', '8-13', '4', '4', '21'] },
      { label: 'Max', source: 'games', stats: ['36', '10-16', '7', '6', '28'] },
    ]
    const withSummary = { ...LOG, sections: [{ ...LOG.sections[0], summary }] }
    await page.route('**/api/scores/nba/players/1966*', (route) => route.fulfill(ok(withSummary)))
    await page.goto('/sports/players/nba/1966')
    const log = page.getByRole('region', { name: '2026-27 Regular Season' })
    await expect(log.getByRole('row')).toHaveCount(8)
    const max = log.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Max' }) })
    await expect(max).toContainText('10-16')
    await expect(log.getByRole('row').nth(1)).toContainText('Totals')
    await expect(log.getByRole('row').nth(6)).toContainText('@ ATL')
  })

  test('box score names link to player pages', async ({ page }) => {
    const box = {
      gameId: '401909450',
      fetchedAt: 'x',
      teams: [
        {
          name: 'Philadelphia 76ers',
          abbreviation: 'PHI',
          groups: [{ name: 'starters', labels: ['PTS'], totals: [''], players: [{ id: '1966', name: 'LeBron James', shortName: 'L. James', position: 'F', stats: ['28'] }] }],
        },
      ],
    }
    await page.route('**/api/scores/nba/games/401909450', (route) => route.fulfill(ok(box)))
    await page.route('**/api/scores?date=*', (route) => route.fulfill(ok({ leagues: { nba: { league: 'nba', sport: 'basketball', label: 'NBA', games: [BOARD_GAME] } } })))
    await page.goto('/sports/401909450?league=nba&date=2026-12-04')
    await page.getByRole('link', { name: 'L. James' }).click()
    await expect(page).toHaveURL(/\/sports\/players\/nba\/1966$/)
  })
})
