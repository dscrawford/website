import { test, expect } from '@playwright/test'

// An interception is celebrated like a score: the defender's face on a top
// banner, and a pause before the next play. The return is run back on screen.
const GAME = {
  id: '701',
  startTime: '2026-12-06T18:00:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Ravens', abbreviation: 'BAL', score: 10, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Lions', abbreviation: 'DET', score: 3, logo: null, record: null, homeAway: 'away' },
}

const PICK_TEXT = 'J.Goff pass short right intended for A.St. Brown INTERCEPTED by K.Hamilton at BLT 30. K.Hamilton to BLT 45 for 15 yards'
const SIX_TEXT = 'J.Goff pass short left intended for S.LaPorta INTERCEPTED by K.Hamilton at BLT 30. K.Hamilton for 75 yards, TOUCHDOWN'
const HAMILTON = { name: 'Kyle Hamilton', headshot: '/e2e-headshot.svg', jersey: '14' }
const play = (id, text, replay, extra = {}) => ({ id, text, clock: 'Q2 8:12', team: 'DET', awayScore: 3, homeScore: 10, scoring: false, replay, ...extra })
const PLAYS = {
  groups: [
    {
      title: 'DET · Interception',
      subtitle: null,
      team: 'DET',
      plays: [
        play('1', PICK_TEXT, { kind: 'interception', side: 'away', start: 40, end: 45, down: 2, distance: 6, player: HAMILTON }),
        play('2', 'D.Henry up the middle to BAL 47 for 2 yards', { kind: 'run', side: 'home', start: 45, end: 47, down: 1, distance: 10, player: null }, { team: 'BAL' }),
      ],
    },
    {
      title: 'DET · Interception Touchdown',
      subtitle: null,
      team: 'DET',
      plays: [
        play('3', SIX_TEXT, { kind: 'interception', side: 'away', start: 40, end: 105, down: 3, distance: 4, player: HAMILTON }, { scoring: true, homeScore: 16 }),
        // not last, so Play doesn't start over from the top
        play('4', 'J.Tucker kicks 65 yards from BAL 35', { kind: 'kickoff', side: 'home', start: 35, end: 100, player: null }, { team: 'BAL', homeScore: 16 }),
      ],
    },
  ],
}

const ok = (data) => ({ json: { success: true, data, error: null } })

// Pixels of the flat-blue stand-in headshot in a horizontal band of the canvas
const bluePixels = (canvas, from, to) =>
  canvas.evaluate(
    (c, [from, to]) => {
      const y = Math.round(c.height * from)
      const { data } = c.getContext('2d').getImageData(0, y, c.width, Math.round(c.height * to) - y)
      let n = 0
      for (let i = 0; i < data.length; i += 4) if (data[i] < 40 && data[i + 1] < 40 && data[i + 2] > 200) n++
      return n
    },
    [from, to]
  )

// Mean x (0..1) of those pixels: where the interceptor's big head is
const blueCenter = (canvas, from) =>
  canvas.evaluate(
    (c, from) => {
      const y = Math.round(c.height * from)
      const { data } = c.getContext('2d').getImageData(0, y, c.width, c.height - y)
      let n = 0
      let sum = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 40 && data[i + 1] < 40 && data[i + 2] > 200) {
          n++
          sum += (i / 4) % c.width
        }
      }
      return n > 50 ? sum / n / c.width : null
    },
    from
  )

test.describe('Interception celebration', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/e2e-headshot.svg', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="350" height="254"><rect width="350" height="254" fill="#0000ff"/></svg>',
      })
    )
    await page.route('**/api/scores', (route) => route.fulfill(ok({ leagues: { nfl: { league: 'nfl', sport: 'football', label: 'NFL', games: [GAME] } } })))
    await page.route('**/api/scores/nfl/games/701', (route) => route.fulfill(ok({ gameId: '701', fetchedAt: 'x', teams: [], plays: PLAYS })))
    await page.route('**/api/scores/*/teams/*/schedule', (route) => route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] })))
  })

  test("shows the interceptor's face on a banner and on his sprite, score unchanged", async ({ page }) => {
    await page.goto('/sports/701?tab=plays')
    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /to BLT 45 for 15 yards/ }).click()
    const canvas = replay.locator('canvas')
    await expect(canvas).toHaveAttribute('aria-label', /INTERCEPTED/)

    // football banners run from 4% to 24% down; below that the face is the big head
    await expect.poll(() => bluePixels(canvas, 0.04, 0.24)).toBeGreaterThan(2000)
    await expect.poll(() => bluePixels(canvas, 0.245, 1)).toBeGreaterThan(200)
    await expect(replay.getByTestId('pbp-score')).toHaveText('DET 3 – BAL 10')

    // a plain run gets neither
    await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /D.Henry/ }).click()
    await expect.poll(() => bluePixels(canvas, 0, 1)).toBe(0)
  })

  test('runs a pick six back into the end zone, the points on the board', async ({ page }) => {
    await page.clock.install()
    await page.goto('/sports/701?tab=plays')
    await page.clock.pauseAt(new Date('2030-01-01T00:00:00Z'))
    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /TOUCHDOWN/ }).click()
    await replay.getByRole('button', { name: 'Play replay' }).click()
    const canvas = replay.locator('canvas')

    // the face shows from 60% into the 3.2s play, while the home defender is
    // still running right; he stops in the end zone
    let early = null
    for (let i = 0; i < 120 && early == null; i++) {
      await page.clock.runFor(50)
      early = await blueCenter(canvas, 0.245)
    }
    await page.clock.runFor(700)
    const late = await blueCenter(canvas, 0.245)
    expect(early).not.toBeNull()
    expect(late - early).toBeGreaterThan(0.15)
    expect(late).toBeGreaterThan(0.8)
    await expect(replay.getByTestId('pbp-score')).toHaveText('DET 3 – BAL 16')
  })

  test('pauses on the pick like a score before moving on', async ({ page }) => {
    await page.clock.install()
    await page.goto('/sports/701?tab=plays')
    await page.clock.pauseAt(new Date('2030-01-01T00:00:00Z'))
    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    const slider = replay.getByRole('slider', { name: 'Replay position' })

    await replay.getByRole('button', { name: '4×' }).click()
    await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /to BLT 45 for 15 yards/ }).click()
    await replay.getByRole('button', { name: 'Play replay' }).click()

    // at 4x a plain play is gone in well under a second; the pick holds 1.8s more
    await page.clock.runFor(1500)
    await expect(slider).toHaveValue('0')
    await page.clock.runFor(1500)
    await expect(slider).toHaveValue('1')
  })
})
