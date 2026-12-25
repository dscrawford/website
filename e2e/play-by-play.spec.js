import { test, expect } from '@playwright/test'

// Scoreboard and box score (with its play-by-play feed) come from fixtures
// at the network layer, like the other game-page specs
const GAME = {
  id: '501',
  startTime: '2026-12-06T00:30:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Pistons', abbreviation: 'DET', score: 104, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Celtics', abbreviation: 'BOS', score: 101, logo: null, record: null, homeAway: 'away' },
}

const play = (id, text, replay, extra = {}) => ({ id, text, clock: '11:11', team: 'BOS', awayScore: 0, homeScore: 0, scoring: false, replay, ...extra })

const PLAYS = {
  groups: [
    {
      title: '1st Quarter',
      subtitle: null,
      team: null,
      plays: [
        play('1', 'Derrick White defensive rebound', { kind: 'rebound', side: 'away', spot: { x: 25, y: 8 }, made: null, blocked: false, offensive: false, player: null }),
        play('2', 'Cade Cunningham makes driving layup', { kind: 'layup', side: 'home', spot: { x: 24, y: 6 }, made: true, blocked: false, player: { name: 'Cade Cunningham', headshot: null } }, { team: 'DET', scoring: true, homeScore: 2, clock: '10:48' }),
        play('3', 'Jayson Tatum misses 25-foot three point jumper', { kind: 'three', side: 'away', spot: { x: 5, y: 20 }, made: false, blocked: false, player: null }, { clock: '10:30' }),
      ],
    },
    {
      title: '4th Quarter',
      subtitle: null,
      team: null,
      plays: [
        play('4', 'Jayson Tatum makes 26-foot three point jumper', { kind: 'three', side: 'away', spot: { x: 40, y: 24 }, made: true, blocked: false, player: { name: 'Jayson Tatum', headshot: null, jersey: '0' } }, { scoring: true, awayScore: 101, homeScore: 104, clock: '0:04' }),
      ],
    },
  ],
  // sample colors: Celtics green with a cyan trim found nowhere on the court
  colors: { home: { color: '#c8102e', alternate: '#1d42ba' }, away: { color: '#007a33', alternate: '#00e5ff' } },
}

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
  plays: PLAYS,
}

const ok = (data) => ({ json: { success: true, data, error: null } })

test.describe('Play-by-play replay', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/scores', (route) =>
      route.fulfill(ok({ leagues: { nba: { league: 'nba', sport: 'basketball', label: 'NBA', games: [GAME] } } }))
    )
    await page.route('**/api/scores/nba/games/501', (route) => route.fulfill(ok(BOX)))
    await page.route('**/api/scores/*/teams/*/schedule', (route) =>
      route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] }))
    )
  })

  test('the tab paints the court and lists plays with a scoring filter', async ({ page }) => {
    await page.goto('/sports/501')
    await expect(page.getByText('J. Tatum')).toBeVisible()
    await page.getByRole('tab', { name: 'PLAY-BY-PLAY' }).click()
    await expect(page).toHaveURL(/tab=plays/)
    await expect(page.getByText('J. Tatum')).toHaveCount(0)

    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    // The court art is painted (same-origin, so the canvas is readable); the
    // top margin, since a basket's score banner sits along the bottom
    const canvas = replay.locator('canvas')
    await expect
      .poll(() => canvas.evaluate((c) => c.getContext('2d').getImageData(c.width / 2, 10, 1, 1).data[0]))
      .toBeGreaterThan(150)

    const list = replay.getByRole('list', { name: 'Plays' })
    await expect(list.getByRole('button')).toHaveCount(4)
    await expect(list.locator('[aria-current="true"]')).toContainText('26-foot three point jumper')
    await expect(replay.getByTestId('pbp-score')).toHaveText('BOS 101 – DET 104')

    await replay.getByRole('button', { name: 'Scoring' }).click()
    await expect(list.getByRole('button')).toHaveCount(2)
    await expect(list.getByText('Derrick White defensive rebound')).toHaveCount(0)
    await list.getByRole('button', { name: /driving layup/ }).click()
    await expect(replay.getByTestId('pbp-score')).toHaveText('BOS 0 – DET 2')
    await expect(replay.locator('.pbp-hud-clock')).toHaveText('1st Quarter · 10:48')

    await replay.getByRole('button', { name: 'All plays' }).click()
    await expect(list.getByRole('button')).toHaveCount(4)
  })

  test('pauses on a basket at 4x just long enough to read the score', async ({ page }) => {
    await page.clock.install()
    await page.goto('/sports/501?tab=plays')
    await page.clock.pauseAt(new Date('2030-01-01T00:00:00Z'))
    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    const slider = replay.getByRole('slider', { name: 'Replay position' })
    const score = replay.getByTestId('pbp-score')

    await replay.getByRole('button', { name: '4×' }).click()
    await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /driving layup/ }).click()
    await replay.getByRole('button', { name: 'Play replay' }).click()
    await expect(score).toHaveText('BOS 0 – DET 0')

    // at 4x the ball drops 0.48s into the layup, after a run-over of at most 0.23s
    await page.clock.runFor(800)
    await expect(slider).toHaveValue('1')
    await expect(score).toHaveText('BOS 0 – DET 2')
    await expect(score).toHaveClass(/pbp-hud-score--scored/)

    // then the half-second pause, which speed does not shorten
    await page.clock.runFor(500)
    await expect(slider).toHaveValue('2')
  })

  test("puts the scorer's headshot on the player sprite once the basket lands", async ({ page }) => {
    // a same-origin, flat-blue "photo" so the canvas stays readable and the
    // face is easy to find in its pixels
    await page.route('**/e2e-headshot.svg', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="350" height="254"><rect width="350" height="254" fill="#0000ff"/></svg>',
      })
    )
    const [rebound, layup, miss] = PLAYS.groups[0].plays
    const withFace = { ...layup, replay: { ...layup.replay, player: { name: 'Cade Cunningham', headshot: '/e2e-headshot.svg' } } }
    const plays = { groups: [{ ...PLAYS.groups[0], plays: [rebound, withFace, miss] }, PLAYS.groups[1]] }
    await page.route('**/api/scores/nba/games/501', (route) => route.fulfill(ok({ ...BOX, plays })))

    await page.goto('/sports/501?tab=plays')
    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /driving layup/ }).click()
    const canvas = replay.locator('canvas')
    // blue pixels above the bottom score banner can only be the big head
    const blueAboveBanner = () =>
      canvas.evaluate((c) => {
        const { data } = c.getContext('2d').getImageData(0, 0, c.width, Math.round(c.height * 0.7))
        let n = 0
        for (let i = 0; i < data.length; i += 4) if (data[i] < 40 && data[i + 1] < 40 && data[i + 2] > 200) n++
        return n
      })
    await expect.poll(blueAboveBanner).toBeGreaterThan(200)
    expect(await canvas.evaluate((c) => [c.width, c.height])).toEqual([2400, 1341])
  })

  // Lowest near-white (net) pixel under a rim, or -1; rims stand 30% of the
  // court height above their floor spots at x 6.2% / 93.8%
  const netBottom = (canvas, side) =>
    canvas.evaluate((c, side) => {
      const cx = Math.round(c.width * (side === 'left' ? 0.062 : 0.938))
      const top = Math.round(c.height * 0.18)
      const data = c.getContext('2d').getImageData(cx - 12, top, 24, Math.round(c.height * 0.15)).data
      let low = -1
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 225 && data[i + 1] > 225 && data[i + 2] > 225) low = Math.max(low, Math.floor(i / 4 / 24))
      }
      return low
    }, side)

  test('stands a hoop with a net at each end, and the net swishes on a make', async ({ page }) => {
    await page.clock.install()
    await page.goto('/sports/501?tab=plays')
    await page.clock.pauseAt(new Date('2030-01-01T00:00:00Z'))
    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    const canvas = replay.locator('canvas')
    await expect.poll(() => netBottom(canvas, 'left')).toBeGreaterThan(0)
    const rest = await netBottom(canvas, 'right')
    expect(rest).toBeGreaterThan(0)

    // DET's layup drops through the right rim; mid-swish the net hangs lower
    await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /driving layup/ }).click()
    await replay.getByRole('button', { name: 'Play replay' }).click()
    // the player first jogs back to start the play, so step through it
    let low = rest
    for (let i = 0; i < 60 && low <= rest + 3; i++) {
      await page.clock.runFor(50)
      low = Math.max(low, await netBottom(canvas, 'right'))
    }
    expect(low).toBeGreaterThan(rest + 3)
  })

  // Middle x of the Celtics-green pixels, clear of the corner decals and banner
  const celticsAt = (canvas) =>
    canvas.evaluate((c) => {
      const [x0, y0] = [Math.round(c.width * 0.08), Math.round(c.height * 0.15)]
      const w = Math.round(c.width * 0.84)
      const { data } = c.getContext('2d').getImageData(x0, y0, w, Math.round(c.height * 0.55))
      let n = 0
      let sum = 0
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
        if (g > 35 && g > r + 30 && g > b + 15) {
          n++
          sum += x0 + ((i / 4) % w)
        }
      }
      return n > 20 ? sum / n / c.width : null
    })

  test('after a basket both teams run up the court to the other end', async ({ page }) => {
    await page.clock.install()
    await page.goto('/sports/501?tab=plays')
    await page.clock.pauseAt(new Date('2030-01-01T00:00:00Z'))
    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    const canvas = replay.locator('canvas')
    const slider = replay.getByRole('slider', { name: 'Replay position' })

    // DET's layup: the Celtics are back defending the right rim
    await replay.getByRole('list', { name: 'Plays' }).getByRole('button', { name: /driving layup/ }).click()
    await expect(canvas).toHaveAttribute('aria-label', /driving layup/)
    await expect.poll(() => celticsAt(canvas)).toBeGreaterThan(0.6)
    await replay.getByRole('button', { name: 'Play replay' }).click()
    for (let i = 0; i < 100 && (await slider.inputValue()) !== '2'; i++) await page.clock.runFor(50)
    await expect(slider).toHaveValue('2')

    // then they bring it up for Tatum's three: never a jump to the left end
    const path = []
    for (let i = 0; i < 12; i++) {
      await page.clock.runFor(100)
      path.push(await celticsAt(canvas))
    }
    expect(path.filter((x) => x > 0.4 && x < 0.6).length).toBeGreaterThan(0)
    expect(path.at(-1)).toBeLessThan(0.4)
  })

  test('play runs the game forward and pause stops it', async ({ page }) => {
    await page.goto('/sports/501?tab=plays')
    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    const slider = replay.getByRole('slider', { name: 'Replay position' })

    await replay.getByRole('button', { name: '4×' }).click()
    await replay.getByRole('button', { name: 'Play replay' }).click()
    await expect(slider).toHaveValue('0')
    await expect.poll(async () => Number(await slider.inputValue()), { timeout: 10000 }).toBeGreaterThan(1)

    await replay.getByRole('button', { name: 'Pause replay' }).click()
    const paused = await slider.inputValue()
    await page.waitForTimeout(1500)
    await expect(slider).toHaveValue(paused)

    await replay.getByRole('button', { name: 'Previous play' }).click()
    await expect(replay.getByRole('button', { name: 'Next play' })).toBeEnabled()
  })

  // Canvas pixels within `tol` of a color
  const pixelsNear = (canvas, [r, g, b], tol = 40) =>
    canvas.evaluate(
      (c, { r, g, b, tol }) => {
        const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
        let n = 0
        for (let i = 0; i < data.length; i += 4) {
          if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < tol) n++
        }
        return n
      },
      { r, g, b, tol }
    )

  test("dresses the scorer in their team's colors, wearing their number", async ({ page }) => {
    await page.goto('/sports/501?tab=plays')
    const canvas = page.getByRole('region', { name: 'Play-by-play replay' }).locator('canvas')
    // it opens on Tatum's three: a green kit with cyan trim and a cyan #0
    await expect.poll(() => pixelsNear(canvas, [0, 122, 51], 60)).toBeGreaterThan(100)
    expect(await pixelsNear(canvas, [0, 229, 255])).toBeGreaterThan(20)
  })

  test('lists substitutions but the replay steps over them', async ({ page }) => {
    const sub = (id, text) => play(id, text, { kind: 'substitution', side: 'away', spot: null, made: null, blocked: false, player: null })
    const [rebound, layup] = PLAYS.groups[0].plays
    const withSubs = { ...PLAYS, groups: [{ ...PLAYS.groups[0], plays: [rebound, sub('s1', 'Sam Hauser enters the game for Jaylen Brown'), sub('s2', 'Ausar Thompson enters the game for Ron Holland'), layup] }] }
    await page.route('**/api/scores/nba/games/501', (route) => route.fulfill(ok({ ...BOX, plays: withSubs })))
    await page.clock.install()
    await page.goto('/sports/501?tab=plays')
    await page.clock.pauseAt(new Date('2030-01-01T00:00:00Z'))

    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    const list = replay.getByRole('list', { name: 'Plays' })
    const slider = replay.getByRole('slider', { name: 'Replay position' })
    await expect(list.getByRole('button')).toHaveCount(4)
    await expect(slider).toHaveAttribute('max', '1')

    await list.getByRole('button', { name: /Sam Hauser enters/ }).click()
    await expect(list.locator('[aria-current="true"]')).toContainText('driving layup')

    await replay.getByRole('button', { name: 'Previous play' }).click()
    await expect(list.locator('[aria-current="true"]')).toContainText('defensive rebound')
    await replay.getByRole('button', { name: 'Play replay' }).click()
    await page.clock.runFor(2500)
    await expect(slider).toHaveValue('1')
    await expect(list.locator('[aria-current="true"]')).toContainText('driving layup')
  })

  test('lists timeouts and period ends but the replay steps over them', async ({ page }) => {
    const stop = (id, text, kind) => play(id, text, { kind, side: null, spot: null, made: null, blocked: false, player: null })
    const [rebound, layup] = PLAYS.groups[0].plays
    const [late] = PLAYS.groups[1].plays
    const withStops = {
      ...PLAYS,
      groups: [
        { ...PLAYS.groups[0], plays: [rebound, stop('t1', 'Official TV timeout', 'timeout'), layup, stop('e1', 'End of the 1st Quarter', 'end-period')] },
        { ...PLAYS.groups[1], plays: [stop('t2', 'Celtics Full timeout', 'timeout'), late, stop('e4', 'End of Game', 'end-period')] },
      ],
    }
    await page.route('**/api/scores/nba/games/501', (route) => route.fulfill(ok({ ...BOX, plays: withStops })))
    await page.clock.install()
    await page.goto('/sports/501?tab=plays')
    await page.clock.pauseAt(new Date('2030-01-01T00:00:00Z'))

    const replay = page.getByRole('region', { name: 'Play-by-play replay' })
    const list = replay.getByRole('list', { name: 'Plays' })
    const slider = replay.getByRole('slider', { name: 'Replay position' })
    await expect(list.getByRole('button')).toHaveCount(7)
    await expect(slider).toHaveAttribute('max', '2')

    await list.getByRole('button', { name: /Official TV timeout/ }).click()
    await expect(list.locator('[aria-current="true"]')).toContainText('driving layup')
    await list.getByRole('button', { name: /Celtics Full timeout/ }).click()
    await expect(list.locator('[aria-current="true"]')).toContainText('26-foot three point jumper')

    await replay.getByRole('button', { name: 'Previous play' }).click()
    await expect(list.locator('[aria-current="true"]')).toContainText('driving layup')
    await replay.getByRole('button', { name: 'Play replay' }).click()
    await page.clock.runFor(6000)
    await expect(slider).toHaveValue('2')
    await expect(list.locator('[aria-current="true"]')).toContainText('26-foot three point jumper')
  })
})
