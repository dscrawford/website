import { test, expect } from '@playwright/test'

// Sample data, served at the network layer like the other game-page specs
const GAME = {
  id: '501',
  startTime: '2026-12-06T00:30:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Pistons', abbreviation: 'DET', score: 104, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Celtics', abbreviation: 'BOS', score: 101, logo: null, record: null, homeAway: 'away' },
}

const play = (id, text, extra = {}) => ({ id, text, clock: '11:11', team: 'BOS', awayScore: 0, homeScore: 0, scoring: false, ...extra })

const BOX = {
  gameId: '501',
  fetchedAt: 'x',
  teams: [
    {
      name: 'Boston Celtics',
      abbreviation: 'BOS',
      groups: [{ name: 'starters', labels: ['PTS'], totals: ['101'], players: [{ name: 'Jayson Tatum', shortName: 'J. Tatum', position: 'SF', stats: ['31'] }] }],
    },
  ],
  plays: {
    groups: [
      {
        title: '1st Quarter',
        subtitle: null,
        team: null,
        plays: [
          play('1', 'Derrick White defensive rebound'),
          play('2', 'Cade Cunningham makes driving layup', { team: 'DET', scoring: true, homeScore: 2, clock: '10:48' }),
        ],
      },
      {
        title: '4th Quarter',
        subtitle: null,
        team: null,
        plays: [play('3', 'Jayson Tatum makes 26-foot three point jumper', { scoring: true, awayScore: 101, homeScore: 104, clock: '0:04' })],
      },
    ],
  },
}

test.describe('Play-by-play', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/scores', (route) =>
      route.fulfill({
        json: { success: true, data: { leagues: { nba: { league: 'nba', sport: 'basketball', label: 'NBA', games: [GAME] } } }, error: null },
      })
    )
    await page.route('**/api/scores/nba/games/501', (route) =>
      route.fulfill({ json: { success: true, data: BOX, error: null } })
    )
  })

  test('opens on scoring plays above the box score and toggles to all plays', async ({ page }) => {
    await page.goto('/sports/501')
    const section = page.getByRole('region', { name: 'PLAY-BY-PLAY' })
    await expect(section).toBeVisible()
    await expect(section.getByRole('button', { name: 'Scoring' })).toHaveAttribute('aria-pressed', 'true')
    await expect(section.getByRole('listitem')).toHaveCount(2)
    await expect(section.getByText('101-104')).toBeVisible()
    await expect(section.getByText('Derrick White defensive rebound')).toHaveCount(0)

    const sectionBox = await section.boundingBox()
    const boxScoreBox = await page.getByText('J. Tatum').boundingBox()
    expect(sectionBox.y).toBeLessThan(boxScoreBox.y)

    await section.getByRole('button', { name: 'All plays' }).click()
    await expect(section.getByRole('listitem')).toHaveCount(3)
    await expect(section.getByText('Derrick White defensive rebound')).toBeVisible()
  })
})
