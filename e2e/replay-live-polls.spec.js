import { test, expect } from '@playwright/test'

// A live game page refetches the box score every 5s; a touchdown with its
// hold runs longer than that, so it must survive a poll without restarting
const team = (name, abbreviation, homeAway) => ({ name, abbreviation, score: 7, logo: null, record: null, homeAway })
const status = { state: 'in', period: 2, clock: '14:14', detail: '14:14 - 2nd Quarter', completed: false }
const GAME = { id: '901', startTime: '2026-12-19T20:00:00Z', status, broadcasts: [], homeTeam: team('Longhorns', 'TEX', 'home'), awayTeam: team('Broncos', 'BOIS', 'away') }

const play = (id, text, replay, extra = {}) => ({ id, text, clock: 'Q1 0:39', team: 'TEX', awayScore: 0, homeScore: 0, scoring: false, replay, ...extra })

// sample data shaped like Boise State @ Texas
const PLAYS = {
  groups: [
    {
      title: 'TEX · Touchdown',
      subtitle: '8 plays, 83 yards',
      team: 'TEX',
      plays: [
        play('1', 'A.Manning pass complete to R.Brown for 7 yards', { kind: 'pass', side: 'home', start: 71, end: 78, down: 2, distance: 10, via: null, player: null }),
        play('2', 'A.Manning pass complete to R.Wingo for 22 yds for a TD', { kind: 'touchdown', side: 'home', start: 78, end: 105, via: 'pass', player: { name: 'Ryan Wingo', headshot: null } }, { scoring: true, homeScore: 7 }),
      ],
    },
    {
      title: 'BOIS',
      subtitle: null,
      team: 'BOIS',
      plays: [play('3', 'G.Spetic kickoff 65 yards, Touchback', { kind: 'kickoff', side: 'home', start: 35, end: 75, player: null }, { homeScore: 7 })],
    },
  ],
}

const ok = (data) => ({ json: { success: true, data, error: null } })

test('a live poll does not restart the touchdown being replayed', async ({ page }) => {
  let polls = 0
  await page.route('**/api/scores', (route) => route.fulfill(ok({ leagues: { ncaaf: { league: 'ncaaf', sport: 'football', label: 'NCAAF', games: [GAME] } } })))
  await page.route('**/api/scores/ncaaf/games/901', (route) => {
    polls++
    return route.fulfill(ok({ gameId: '901', fetchedAt: String(polls), teams: [], plays: PLAYS, live: { status } }))
  })
  await page.route('**/api/scores/*/teams/*/schedule', (route) => route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] })))

  await page.goto('/sports/901?tab=plays')
  const replay = page.getByRole('region', { name: 'Play-by-play replay' })
  await replay.getByRole('button', { name: /for a TD/ }).click()
  await replay.getByRole('button', { name: 'Play replay' }).click()
  const start = polls

  // ~7s of touchdown and hold; before the fix each 5s poll sent it back to the snap
  await expect(replay.locator('[aria-current="true"]')).toContainText('kickoff', { timeout: 15000 })
  expect(polls).toBeGreaterThan(start)
})
