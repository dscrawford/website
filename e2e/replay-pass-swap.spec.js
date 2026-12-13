import { test, expect } from '@playwright/test'
import { teamKits } from '../src/components/sports/replay/kit.js'
import { SPORTS } from '../src/components/sports/replay/surfaces.js'
import { fromFeed } from '../src/components/sports/replay/fromFeed.js'
import { frameAt, handoffDuration, playDuration } from '../src/components/sports/replay/frame.js'

const GAME = {
  id: '703',
  startTime: '2026-12-06T18:00:00Z',
  status: { state: 'post', period: 4, clock: '0:00', detail: 'Final', completed: true },
  broadcasts: [],
  homeTeam: { name: 'Chiefs', abbreviation: 'KC', score: 0, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Bills', abbreviation: 'BUF', score: 0, logo: null, record: null, homeAway: 'away' },
}

const PASS = { kind: 'pass', side: 'home', start: 30, end: 45, down: 1, distance: 10, player: null }
const PLAYS = {
  groups: [
    {
      title: '1st Quarter',
      subtitle: null,
      team: null,
      plays: [{ id: '1', text: 'P. Mahomes pass short right to T. Kelce for 15 yards', clock: '9:00', team: 'KC', awayScore: 0, homeScore: 0, scoring: false, replay: PASS }],
    },
  ],
}

const ok = (data) => ({ json: { success: true, data, error: null } })
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

// Kit-colored pixels in the box a full-size player standing at `at` fills
function kitPixels(canvas, at, rgb) {
  const { surface, actorHeight, sprite } = SPORTS.football
  const h = actorHeight
  const w = (h * sprite.frameWidth * surface.height) / sprite.frameHeight / surface.width
  const box = { x: at.x - w * 0.4, y: at.y - h, w: w * 0.8, h }
  return canvas.evaluate((c, { box, rgb }) => {
    const data = c.getContext('2d').getImageData(Math.round(box.x * c.width), Math.round(box.y * c.height), Math.round(box.w * c.width), Math.round(box.h * c.height)).data
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - rgb[0]) + Math.abs(data[i + 1] - rgb[1]) + Math.abs(data[i + 2] - rgb[2]) < 60) n++
    }
    return n
  }, { box, rgb })
}

test('the QB shrinks while his pass is in the air, not all at once at the catch', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-07T00:00:00Z') })
  await page.route('**/api/scores', (route) =>
    route.fulfill(ok({ leagues: { nfl: { league: 'nfl', sport: 'football', label: 'NFL', games: [GAME] } } }))
  )
  await page.route('**/api/scores/nfl/games/703', (route) => route.fulfill(ok({ gameId: '703', fetchedAt: 'x', teams: [], plays: PLAYS })))
  await page.route('**/api/scores/*/teams/*/schedule', (route) =>
    route.fulfill(ok({ teamId: '1', team: {}, season: '2026', fetchedAt: 'x', games: [] }))
  )

  await page.goto('/sports/703?tab=plays')
  const replay = page.getByRole('region', { name: 'Play-by-play replay' })
  const canvas = replay.locator('canvas')
  await expect(canvas).toHaveAttribute('aria-label', /15 yards/)

  // the same play the page builds, to know where the QB stands and when the snap is
  const [play] = fromFeed(PLAYS, 'football', { home: 'KC', away: 'BUF' }).plays
  const qb = frameAt('football', play, 0).players.find((p) => p.role === 'qb')
  const lead = handoffDuration('football', { players: frameAt('football', play, 1).players }, play)
  const at = (t) => lead + t * playDuration(play)
  const rgb = hex(teamKits('KC', 'BUF').home.primary)

  // frozen, so each step below is exactly the replay time it names
  await page.clock.pauseAt(new Date('2026-12-07T00:01:00Z'))
  await replay.getByRole('button', { name: 'Play replay' }).click()
  await page.clock.runFor(at(0.15))
  const before = await kitPixels(canvas, qb, rgb)
  // late in the flight, still short of the catch at 0.55
  await page.clock.runFor(at(0.5) - at(0.15))
  const late = await kitPixels(canvas, qb, rgb)
  expect(before).toBeGreaterThan(200)
  expect(late).toBeLessThan(before * 0.6)
})
