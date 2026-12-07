import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'

vi.mock('../services/lazy-fetcher.js', () => ({
  getAll: vi.fn(),
  getLeague: vi.fn(),
  getBoxScore: vi.fn(),
  getTeamSchedule: vi.fn(),
}))
vi.mock('../services/rankings-fetcher.js', () => ({ getRankings: vi.fn() }))
vi.mock('../services/standings-fetcher.js', () => ({ getStandings: vi.fn() }))
vi.mock('../services/player-fetcher.js', async (importOriginal) => ({
  ...(await importOriginal()),
  searchPlayers: vi.fn(),
  getPlayer: vi.fn(),
}))
vi.mock('../services/team-directory.js', () => ({ getTeamDirectory: vi.fn() }))

import * as lazyFetcher from '../services/lazy-fetcher.js'
import { getRankings } from '../services/rankings-fetcher.js'
import { getStandings } from '../services/standings-fetcher.js'
import { getTeamDirectory } from '../services/team-directory.js'
import { searchPlayers, getPlayer } from '../services/player-fetcher.js'
import * as activity from '../services/activity.js'
import scoresRoutes from './scores.js'

async function buildApp() {
  const app = Fastify({ logger: false })
  await app.register(scoresRoutes)
  await app.ready()
  return app
}

describe('GET /api/scores', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns lazyFetcher.getAll() in the success envelope with cache headers', async () => {
    lazyFetcher.getAll.mockResolvedValue({ nfl: { games: [] }, nba: null })
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toContain('max-age')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.json()).toEqual({
      success: true,
      data: { leagues: { nfl: { games: [] }, nba: null } },
      error: null,
    })
  })

  it('serves the snapshot without re-reading the cache within its window', async () => {
    lazyFetcher.getAll.mockResolvedValue({ nfl: null })
    const app = await buildApp()
    await app.inject({ method: 'GET', url: '/api/scores' })
    await app.inject({ method: 'GET', url: '/api/scores' })
    expect(lazyFetcher.getAll).toHaveBeenCalledTimes(1)
  })

  it('?date= fetches that day, bypasses the live snapshot, and echoes the date', async () => {
    lazyFetcher.getAll.mockResolvedValue({ nfl: { games: [] } })
    const app = await buildApp()
    await app.inject({ method: 'GET', url: '/api/scores' })
    const res = await app.inject({ method: 'GET', url: '/api/scores?date=2026-09-05' })
    expect(res.statusCode).toBe(200)
    expect(lazyFetcher.getAll).toHaveBeenLastCalledWith('2026-09-05')
    expect(res.json()).toEqual({ success: true, data: { date: '2026-09-05', leagues: { nfl: { games: [] } } }, error: null })
    const again = await app.inject({ method: 'GET', url: '/api/scores?date=2026-09-06' })
    expect(again.json().data.date).toBe('2026-09-06')
    expect(lazyFetcher.getAll).toHaveBeenCalledTimes(3)
  })

  it('lets browsers hold a past day far longer than the live board', async () => {
    lazyFetcher.getAll.mockResolvedValue({})
    const app = await buildApp()
    const past = await app.inject({ method: 'GET', url: '/api/scores?date=2020-01-15' })
    const live = await app.inject({ method: 'GET', url: '/api/scores' })
    const maxAge = (r) => Number(r.headers['cache-control'].match(/max-age=(\d+)/)[1])
    expect(maxAge(past)).toBeGreaterThan(maxAge(live))
  })

  it('400s a malformed date without fetching or echoing it', async () => {
    const app = await buildApp()
    for (const bad of ['2026-9-5', 'tomorrow', '2026-02-30', '<script>']) {
      const res = await app.inject({ method: 'GET', url: `/api/scores?date=${encodeURIComponent(bad)}` })
      expect(res.statusCode).toBe(400)
      expect(res.body).not.toContain('script')
    }
    expect(lazyFetcher.getAll).not.toHaveBeenCalled()
  })
})

describe('GET /api/scores/:league', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns cached data as-is when present', async () => {
    const cached = {
      league: 'nfl',
      label: 'NFL',
      games: [{ id: '1' }],
      fetchedAt: '2026-08-21T00:00:00Z',
    }
    lazyFetcher.getLeague.mockResolvedValue(cached)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nfl' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ success: true, data: cached, error: null })
  })

  it('returns an empty-but-successful shape before the first poll', async () => {
    lazyFetcher.getLeague.mockResolvedValue(null)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nfl' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({
      success: true,
      data: { league: 'nfl', label: 'NFL', games: [], fetchedAt: null },
      error: null,
    })
  })

  it.each([
    ['unknown key', 'xyz'],
    ['uppercase variant (case-sensitive)', 'NFL'],
  ])('404s without echoing the input for %s', async (_label, league) => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: `/api/scores/${league}` })
    expect(res.statusCode).toBe(404)
    const body = res.json()
    expect(body.success).toBe(false)
    expect(body.data).toBeNull()
    expect(body.error).not.toContain(league)
    expect(lazyFetcher.getLeague).not.toHaveBeenCalled()
  })

  it('traversal segments never reach the cache', async () => {
    // Fastify's router rejects the path before our handler runs
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/..' })
    expect(res.statusCode).toBe(404)
    expect(lazyFetcher.getLeague).not.toHaveBeenCalled()
  })

  it.each(['nfl', 'ncaaf', 'nba', 'cbb', 'mlb'])('accepts valid key %s', async (league) => {
    lazyFetcher.getLeague.mockResolvedValue(null)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: `/api/scores/${league}` })
    expect(res.statusCode).toBe(200)
    expect(lazyFetcher.getLeague).toHaveBeenCalledWith(league)
  })

  it('?date= passes through to the league fetch', async () => {
    lazyFetcher.getLeague.mockResolvedValue({ league: 'mlb', date: '2026-09-04', games: [] })
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/mlb?date=2026-09-04' })
    expect(res.statusCode).toBe(200)
    expect(lazyFetcher.getLeague).toHaveBeenCalledWith('mlb', '2026-09-04')
    const bad = await app.inject({ method: 'GET', url: '/api/scores/mlb?date=nope' })
    expect(bad.statusCode).toBe(400)
  })

  it('an unexpected cache rejection surfaces as a 500 (documents current contract)', async () => {
    lazyFetcher.getLeague.mockRejectedValue(new Error('unexpected'))
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nfl' })
    expect(res.statusCode).toBe(500)
  })
})

describe('GET /api/scores/:league/games/:gameId', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns the box score envelope with cache headers', async () => {
    const box = { gameId: '401', teams: [{ name: 'Reds' }], fetchedAt: 'x' }
    lazyFetcher.getBoxScore.mockResolvedValue(box)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/mlb/games/401' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toContain('max-age')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.json()).toEqual({ success: true, data: box, error: null })
    expect(lazyFetcher.getBoxScore).toHaveBeenCalledWith('mlb', '401')
  })

  it('404s unknown leagues without fetching', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/cricket/games/401' })
    expect(res.statusCode).toBe(404)
    expect(lazyFetcher.getBoxScore).not.toHaveBeenCalled()
  })

  it('400s malformed game ids without fetching', async () => {
    const app = await buildApp()
    for (const bad of ['abc', '12x', '1'.repeat(20)]) {
      const res = await app.inject({ method: 'GET', url: `/api/scores/mlb/games/${bad}` })
      expect(res.statusCode).toBe(400)
    }
    expect(lazyFetcher.getBoxScore).not.toHaveBeenCalled()
  })

  it('serves hash-form ids an empty box score without fetching', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/mlb/games/h1a2b3c4d' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({
      success: true,
      data: { gameId: 'h1a2b3c4d', teams: [], fetchedAt: null },
      error: null,
    })
    expect(lazyFetcher.getBoxScore).not.toHaveBeenCalled()
  })

  it('returns an empty box score when the fetch yields nothing', async () => {
    lazyFetcher.getBoxScore.mockResolvedValue(null)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nba/games/77' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.json()).toEqual({
      success: true,
      data: { gameId: '77', teams: [], fetchedAt: null },
      error: null,
    })
  })
})

describe('GET /api/scores/:league/teams/:teamId/schedule', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns the schedule envelope with cache headers', async () => {
    const schedule = { teamId: '5', team: { abbreviation: 'CLE' }, games: [], fetchedAt: 'x' }
    lazyFetcher.getTeamSchedule.mockResolvedValue(schedule)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/mlb/teams/5/schedule' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toContain('max-age')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.json()).toEqual({ success: true, data: schedule, error: null })
    expect(lazyFetcher.getTeamSchedule).toHaveBeenCalledWith('mlb', '5')
  })

  it('?season= selects a past year and 400s anything that is not a year', async () => {
    lazyFetcher.getTeamSchedule.mockResolvedValue({ teamId: '5', games: [], fetchedAt: 'x' })
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/mlb/teams/5/schedule?season=2024' })
    expect(res.statusCode).toBe(200)
    expect(lazyFetcher.getTeamSchedule).toHaveBeenCalledWith('mlb', '5', '2024')
    for (const bad of ['24', 'last', '1800', '<x>']) {
      const r = await app.inject({ method: 'GET', url: `/api/scores/mlb/teams/5/schedule?season=${encodeURIComponent(bad)}` })
      expect(r.statusCode).toBe(400)
      expect(r.body).not.toContain('<x>')
    }
    expect(lazyFetcher.getTeamSchedule).toHaveBeenCalledTimes(1)
  })

  it('404s unknown leagues without fetching', async () => {
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/cricket/teams/5/schedule' })
    expect(res.statusCode).toBe(404)
    expect(lazyFetcher.getTeamSchedule).not.toHaveBeenCalled()
  })

  it('400s malformed team ids without echoing them', async () => {
    const app = await buildApp()
    for (const bad of ['abc', '12x', '007', '1'.repeat(20), 'h1a2b3c4d']) {
      const res = await app.inject({ method: 'GET', url: `/api/scores/mlb/teams/${bad}/schedule` })
      expect(res.statusCode).toBe(400)
      expect(res.body).not.toContain(bad)
    }
    expect(lazyFetcher.getTeamSchedule).not.toHaveBeenCalled()
  })

  it('returns an empty schedule when the fetch yields nothing', async () => {
    lazyFetcher.getTeamSchedule.mockResolvedValue(null)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nba/teams/13/schedule' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.json()).toEqual({
      success: true,
      data: { teamId: '13', team: null, season: null, games: [], fetchedAt: null },
      error: null,
    })
  })
})

describe('GET /api/scores/:league/rankings', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("returns today's polls for a college league with a short cache", async () => {
    const data = { league: 'ncaaf', date: '2026-10-13', polls: [{ id: '1' }] }
    getRankings.mockResolvedValue(data)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/ncaaf/rankings' })
    expect(res.statusCode).toBe(200)
    expect(getRankings).toHaveBeenCalledWith('ncaaf')
    expect(res.json()).toEqual({ success: true, data, error: null })
    expect(res.headers['cache-control']).toBe('public, max-age=300')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
  })

  it('passes ?date= through and lets a past day be held much longer', async () => {
    getRankings.mockResolvedValue({ league: 'cbb', date: '2026-03-10', polls: [] })
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/cbb/rankings?date=2026-03-10' })
    expect(getRankings).toHaveBeenCalledWith('cbb', '2026-03-10')
    expect(Number(res.headers['cache-control'].match(/max-age=(\d+)/)[1])).toBeGreaterThan(300)
  })

  it('404s unknown leagues and leagues without polls, 400s a bad date, all without fetching', async () => {
    const app = await buildApp()
    expect((await app.inject({ method: 'GET', url: '/api/scores/cricket/rankings' })).statusCode).toBe(404)
    const pro = await app.inject({ method: 'GET', url: '/api/scores/nfl/rankings' })
    expect(pro.statusCode).toBe(404)
    expect(pro.json().error).toMatch(/no polls/i)
    const bad = await app.inject({ method: 'GET', url: '/api/scores/ncaaf/rankings?date=2026-02-30' })
    expect(bad.statusCode).toBe(400)
    const ancient = await app.inject({ method: 'GET', url: '/api/scores/ncaaf/rankings?date=1990-10-01' })
    expect(ancient.statusCode).toBe(400)
    expect(ancient.json().error).toMatch(/out of range/i)
    expect(getRankings).not.toHaveBeenCalled()
  })

  it('answers an upstream failure with an empty, uncacheable envelope', async () => {
    getRankings.mockResolvedValue(null)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/ncaaf/rankings?date=2025-11-29' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ success: true, data: { league: 'ncaaf', date: '2025-11-29', polls: [], fetchedAt: null }, error: null })
    expect(res.headers['cache-control']).toBe('no-store')
  })
})

describe('GET /api/scores/:league/standings', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns the current standings for any league', async () => {
    const data = { league: 'nfl', season: { year: 2026, label: '2026' }, columns: [], groups: [] }
    getStandings.mockResolvedValue(data)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nfl/standings' })
    expect(res.statusCode).toBe(200)
    expect(getStandings).toHaveBeenCalledWith('nfl')
    expect(res.json()).toEqual({ success: true, data, error: null })
    expect(res.headers['cache-control']).toBe('public, max-age=300')
  })

  it('passes a valid ?season= through, holds a finished one longer, and 400s a malformed one', async () => {
    getStandings.mockResolvedValue({ league: 'mlb', groups: [] })
    const app = await buildApp()
    const past = await app.inject({ method: 'GET', url: '/api/scores/mlb/standings?season=2024' })
    expect(getStandings).toHaveBeenCalledWith('mlb', '2024')
    expect(Number(past.headers['cache-control'].match(/max-age=(\d+)/)[1])).toBeGreaterThan(300)
    const bad = await app.inject({ method: 'GET', url: '/api/scores/mlb/standings?season=24' })
    expect(bad.statusCode).toBe(400)
    expect(getStandings).toHaveBeenCalledTimes(1)
  })

  it('404s unknown leagues and answers upstream failure with an empty, uncacheable envelope', async () => {
    const app = await buildApp()
    expect((await app.inject({ method: 'GET', url: '/api/scores/cricket/standings' })).statusCode).toBe(404)
    getStandings.mockResolvedValue(null)
    const res = await app.inject({ method: 'GET', url: '/api/scores/nba/standings' })
    expect(res.json()).toEqual({ success: true, data: { league: 'nba', season: null, columns: [], groups: [], fetchedAt: null }, error: null })
    expect(res.headers['cache-control']).toBe('no-store')
  })
})

describe('GET /api/scores/teams', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('serves the team directory, cacheable for an hour', async () => {
    const leagues = { nfl: [{ id: '1', abbreviation: 'ATL', name: 'Atlanta Falcons', logo: null }], nba: [] }
    getTeamDirectory.mockResolvedValue(leagues)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/teams' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['cache-control']).toBe('public, max-age=3600')
    expect(res.json()).toEqual({ success: true, data: { leagues }, error: null })
    expect(lazyFetcher.getLeague).not.toHaveBeenCalled()
  })

  it('tells browsers not to hold a directory missing a league', async () => {
    getTeamDirectory.mockResolvedValue({ nfl: [], nba: null })
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/teams' })
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.json().data.leagues.nba).toBeNull()
  })
})

describe('activity tracking for the refresher', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    activity.reset()
  })

  it('marks the site active on any scores request, even a rejected one', async () => {
    const app = await buildApp()
    expect(activity.isActive()).toBe(false)
    await app.inject({ method: 'GET', url: '/api/scores/cricket' })
    expect(activity.isActive()).toBe(true)
  })

  it('ignores requests outside /api/scores', async () => {
    const app = await buildApp()
    await app.inject({ method: 'GET', url: '/elsewhere' })
    expect(activity.isActive()).toBe(false)
  })

  it('watches a game ESPN answered for, with a short browser cache while it is live', async () => {
    lazyFetcher.getBoxScore.mockResolvedValue({ gameId: '401', teams: [], live: { status: { state: 'in' } } })
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nba/games/401' })
    expect(res.headers['cache-control']).toBe('public, max-age=2')
    expect(activity.watchedGames()).toEqual([{ league: 'nba', gameId: '401' }])
  })

  it('keeps the 30s browser cache for a game that is not live', async () => {
    lazyFetcher.getBoxScore.mockResolvedValue({ gameId: '401', teams: [], live: { status: { state: 'post' } } })
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nba/games/401' })
    expect(res.headers['cache-control']).toBe('public, max-age=30')
  })

  it('does not watch ids ESPN had nothing for', async () => {
    lazyFetcher.getBoxScore.mockResolvedValue(null)
    const app = await buildApp()
    await app.inject({ method: 'GET', url: '/api/scores/nba/games/999999' })
    await app.inject({ method: 'GET', url: '/api/scores/nba/games/h1a2b3c4d' })
    expect(activity.watchedGames()).toEqual([])
  })
})

describe('GET /api/scores/players/search', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns matching players with an hour of caching', async () => {
    const data = { query: 'lebron', players: [{ id: '1966', name: 'LeBron James', league: 'nba' }], fetchedAt: 'now' }
    searchPlayers.mockResolvedValue(data)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/players/search?q=LeBron' })
    expect(res.statusCode).toBe(200)
    expect(searchPlayers).toHaveBeenCalledWith('lebron')
    expect(res.headers['cache-control']).toBe('public, max-age=3600')
    expect(res.json()).toEqual({ success: true, data, error: null })
  })

  it('rejects short or odd queries without searching', async () => {
    const app = await buildApp()
    for (const q of ['', 'le', 'a%26b%3Dc', 'x'.repeat(41)]) {
      const res = await app.inject({ method: 'GET', url: `/api/scores/players/search?q=${q}` })
      expect(res.statusCode).toBe(400)
    }
    expect(searchPlayers).not.toHaveBeenCalled()
  })

  it('answers an empty list, uncached, when ESPN fails', async () => {
    searchPlayers.mockResolvedValue(null)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/players/search?q=lebron' })
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.json().data.players).toEqual([])
  })
})

describe('GET /api/scores/:league/players/:playerId', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns the game log, cached briefly for the current season and long for past ones', async () => {
    const data = { league: 'nba', playerId: '1966', sections: [] }
    getPlayer.mockResolvedValue(data)
    const app = await buildApp()
    let res = await app.inject({ method: 'GET', url: '/api/scores/nba/players/1966' })
    expect(getPlayer).toHaveBeenCalledWith('nba', '1966', undefined, undefined)
    expect(res.headers['cache-control']).toBe('public, max-age=300')
    expect(res.json()).toEqual({ success: true, data, error: null })

    res = await app.inject({ method: 'GET', url: '/api/scores/mlb/players/39832?season=2024&category=pitching' })
    expect(getPlayer).toHaveBeenLastCalledWith('mlb', '39832', '2024', 'pitching')
    expect(res.headers['cache-control']).toMatch(/max-age=\d{4,}/)
  })

  it('validates league, id, season and category', async () => {
    const app = await buildApp()
    expect((await app.inject({ method: 'GET', url: '/api/scores/cricket/players/1' })).statusCode).toBe(404)
    for (const url of [
      '/api/scores/nba/players/01',
      '/api/scores/nba/players/abc',
      '/api/scores/nba/players/1?season=20x4',
      '/api/scores/nba/players/1?category=pitching',
      '/api/scores/mlb/players/1?category=fielding',
    ]) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(400)
    }
    expect(getPlayer).not.toHaveBeenCalled()
  })

  it('answers an empty log, uncached, when ESPN fails', async () => {
    getPlayer.mockResolvedValue(null)
    const app = await buildApp()
    const res = await app.inject({ method: 'GET', url: '/api/scores/nba/players/1966' })
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.json().data).toMatchObject({ athlete: null, sections: [] })
  })
})
