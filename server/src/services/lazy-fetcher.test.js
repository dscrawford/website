import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./cache.js', () => ({
  get: vi.fn(),
  set: vi.fn(),
}))
vi.mock('./espn-client.js', () => ({
  fetchScoreboard: vi.fn(),
  fetchSummary: vi.fn(),
  fetchTeamSchedule: vi.fn(),
}))
vi.mock('../transformers/schedule-transformer.js', () => ({
  transformSchedule: vi.fn(),
}))
vi.mock('../transformers/game-transformer.js', () => ({
  transformScoreboard: vi.fn(),
}))
vi.mock('../transformers/boxscore-transformer.js', () => ({
  transformBoxScore: vi.fn(),
}))
vi.mock('../transformers/plays-transformer.js', () => ({
  transformPlays: vi.fn(),
}))
vi.mock('./standings-fetcher.js', () => ({
  getStandings: vi.fn(),
}))

import * as cache from './cache.js'
import { fetchScoreboard, fetchSummary, fetchTeamSchedule } from './espn-client.js'
import { transformSchedule } from '../transformers/schedule-transformer.js'
import { transformScoreboard } from '../transformers/game-transformer.js'
import { transformBoxScore } from '../transformers/boxscore-transformer.js'
import { transformPlays } from '../transformers/plays-transformer.js'
import { getStandings } from './standings-fetcher.js'
import { getLeague, getAll, getBoxScore, getTeamSchedule, refreshLeague, refreshBoxScore } from './lazy-fetcher.js'
import { LEAGUES, DATE_CACHE_TTL_SECONDS, RETAIN_TTL_SECONDS, CACHE_TTL_SECONDS, BOX_FRESH_SECONDS } from '../config.js'

describe('lazy-fetcher', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('serves from cache without touching ESPN when fresh', async () => {
    const cached = { league: 'nfl', label: 'NFL', games: [], fetchedAt: new Date().toISOString() }
    cache.get.mockResolvedValue(cached)
    const result = await getLeague('nfl')
    expect(result).toBe(cached)
    expect(fetchScoreboard).not.toHaveBeenCalled()
  })

  it('fetches, transforms and caches on a miss', async () => {
    cache.get.mockResolvedValue(null)
    fetchScoreboard.mockResolvedValue({ events: [] })
    transformScoreboard.mockReturnValue([{ id: 'g1' }])

    const result = await getLeague('nba')

    expect(fetchScoreboard).toHaveBeenCalledWith('basketball', 'nba', '')
    expect(cache.set).toHaveBeenCalledWith('nba', expect.objectContaining({
      league: 'nba',
      sport: 'basketball',
      label: 'NBA',
      games: [{ id: 'g1' }],
      fetchedAt: expect.any(String),
    }), RETAIN_TTL_SECONDS)
    expect(result.games).toEqual([{ id: 'g1' }])
  })

  describe('division ranks', () => {
    const team = (id) => ({ id, abbreviation: `T${id}`, rank: null })
    const games = [{ id: 'g1', homeTeam: team('21'), awayTeam: team('6') }, { id: 'g2', homeTeam: team('8'), awayTeam: { id: null, abbreviation: '???', rank: null } }]
    const standings = {
      groups: [{ name: 'NFC', groups: [{ name: 'NFC East', entries: [{ team: { id: '6' } }, { team: { id: '21' } }] }, { name: 'NFC North', entries: [{ team: { id: '8' } }] }], entries: [] }],
    }

    it("stamps each pro team with its place in its division from today's standings", async () => {
      cache.get.mockResolvedValue(null)
      fetchScoreboard.mockResolvedValue({ events: [] })
      transformScoreboard.mockReturnValue(games)
      getStandings.mockResolvedValue(standings)

      const result = await getLeague('nfl')
      expect(getStandings).toHaveBeenCalledWith('nfl')
      expect(result.games.map((g) => [g.awayTeam.rank, g.homeTeam.rank])).toEqual([
        [1, 2],
        [null, 1],
      ])
      expect(cache.set).toHaveBeenCalledWith('nfl', expect.objectContaining({ games: result.games }), RETAIN_TTL_SECONDS)
    })

    it('leaves college boards and past days to their own ranks, and copes without standings', async () => {
      cache.get.mockResolvedValue(null)
      fetchScoreboard.mockResolvedValue({ events: [] })
      transformScoreboard.mockReturnValue(games)
      getStandings.mockResolvedValue(standings)

      expect((await getLeague('ncaaf')).games).toBe(games)
      expect((await getLeague('nfl', '2020-01-15')).games).toBe(games)
      expect(getStandings).not.toHaveBeenCalled()

      getStandings.mockResolvedValue(null)
      expect((await getLeague('nba')).games).toBe(games)
    })
  })

  it('dedups concurrent misses into one ESPN request', async () => {
    cache.get.mockResolvedValue(null)
    let release
    fetchScoreboard.mockReturnValue(new Promise((r) => { release = r }))
    transformScoreboard.mockReturnValue([])

    const [a, b] = [getLeague('mlb'), getLeague('mlb')]
    release({ events: [] })
    const [ra, rb] = await Promise.all([a, b])

    expect(fetchScoreboard).toHaveBeenCalledTimes(1)
    expect(ra).toEqual(rb)
  })

  it('allows a fresh fetch after the previous one settles', async () => {
    cache.get.mockResolvedValue(null)
    fetchScoreboard.mockResolvedValue({ events: [] })
    transformScoreboard.mockReturnValue([])
    await getLeague('nfl')
    await getLeague('nfl')
    expect(fetchScoreboard).toHaveBeenCalledTimes(2)
  })

  it('returns null when ESPN gives nothing, without caching', async () => {
    cache.get.mockResolvedValue(null)
    fetchScoreboard.mockResolvedValue(null)
    const result = await getLeague('cbb')
    expect(result).toBeNull()
    expect(cache.set).not.toHaveBeenCalled()
  })

  it('returns null when the fetch throws, without caching', async () => {
    cache.get.mockResolvedValue(null)
    fetchScoreboard.mockRejectedValue(new Error('boom'))
    const result = await getLeague('nfl')
    expect(result).toBeNull()
    expect(cache.set).not.toHaveBeenCalled()
  })

  it('rejects unknown leagues without fetching', async () => {
    const result = await getLeague('cricket')
    expect(result).toBeNull()
    expect(fetchScoreboard).not.toHaveBeenCalled()
    expect(cache.get).not.toHaveBeenCalled()
  })

  it('getAll covers every configured league keyed by league key', async () => {
    cache.get.mockResolvedValue(null)
    fetchScoreboard.mockResolvedValue({ events: [] })
    transformScoreboard.mockReturnValue([])
    const all = await getAll()
    expect(Object.keys(all).sort()).toEqual(LEAGUES.map((l) => l.key).sort())
    expect(fetchScoreboard).toHaveBeenCalledTimes(LEAGUES.length)
  })

  describe('for a specific date', () => {
    it("asks ESPN for that day, keeps the league's own params, and caches under a dated key", async () => {
      cache.get.mockResolvedValue(null)
      fetchScoreboard.mockResolvedValue({ events: [] })
      transformScoreboard.mockReturnValue([{ id: 'g1' }])
      const result = await getLeague('ncaaf', '2026-09-05')
      expect(fetchScoreboard).toHaveBeenCalledWith('football', 'college-football', 'groups=80&limit=300&dates=20260905')
      expect(cache.get).toHaveBeenCalledWith('ncaaf@2026-09-05')
      expect(cache.set).toHaveBeenCalledWith('ncaaf@2026-09-05', expect.objectContaining({ league: 'ncaaf', date: '2026-09-05', games: [{ id: 'g1' }] }), expect.any(Number))
      expect(result.date).toBe('2026-09-05')
    })

    it('caches past days for much longer than live scores', async () => {
      cache.get.mockResolvedValue(null)
      fetchScoreboard.mockResolvedValue({ events: [] })
      transformScoreboard.mockReturnValue([])
      await getLeague('nba', '2020-01-15')
      const [, , pastTtl] = cache.set.mock.calls[0]
      await getLeague('nba', '2999-01-15')
      const [, , futureTtl] = cache.set.mock.calls[1]
      expect(pastTtl).toBeGreaterThan(futureTtl)
      expect(pastTtl).toBe(DATE_CACHE_TTL_SECONDS)
    })

    it('rejects malformed dates without fetching', async () => {
      for (const bad of ['2026-9-5', '20260905', '2026-13-01', '2026-02-30', 'x', '2026-09-05; rm']) {
        expect(await getLeague('nba', bad)).toBeNull()
      }
      expect(fetchScoreboard).not.toHaveBeenCalled()
      expect(cache.get).not.toHaveBeenCalled()
    })

    it('getAll(date) fans the date out to every league', async () => {
      cache.get.mockResolvedValue(null)
      fetchScoreboard.mockResolvedValue({ events: [] })
      transformScoreboard.mockReturnValue([])
      await getAll('2026-09-05')
      for (const call of fetchScoreboard.mock.calls) expect(call[2]).toContain('dates=20260905')
      expect(fetchScoreboard).toHaveBeenCalledTimes(LEAGUES.length)
    })
  })
})

describe('lazy-fetcher — box scores', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('serves a cached box score without touching ESPN', async () => {
    const cached = { gameId: '401', teams: [], fetchedAt: new Date().toISOString() }
    cache.get.mockResolvedValue(cached)
    const result = await getBoxScore('mlb', '401')
    expect(result).toBe(cached)
    expect(cache.get).toHaveBeenCalledWith('box:mlb:401')
    expect(fetchSummary).not.toHaveBeenCalled()
  })

  it('fetches, transforms and caches on a miss under a box-scoped key', async () => {
    cache.get.mockResolvedValue(null)
    fetchSummary.mockResolvedValue({ boxscore: {} })
    transformBoxScore.mockReturnValue({ teams: [{ name: 'Reds' }] })
    transformPlays.mockReturnValue({ groups: [{ title: 'Top 1st Inning' }] })

    const result = await getBoxScore('mlb', '401816711')

    expect(fetchSummary).toHaveBeenCalledWith('baseball', 'mlb', '401816711')
    expect(cache.set).toHaveBeenCalledWith('box:mlb:401816711', expect.objectContaining({
      gameId: '401816711',
      teams: [{ name: 'Reds' }],
      fetchedAt: expect.any(String),
    }), RETAIN_TTL_SECONDS)
    expect(result.teams).toEqual([{ name: 'Reds' }])
    expect(transformPlays).toHaveBeenCalledWith({ boxscore: {} }, 'baseball')
    expect(result.plays).toEqual({ groups: [{ title: 'Top 1st Inning' }] })
  })

  it('dedups concurrent misses for the same game', async () => {
    cache.get.mockResolvedValue(null)
    let release
    fetchSummary.mockReturnValue(new Promise((r) => { release = r }))
    transformBoxScore.mockReturnValue({ teams: [] })
    const [a, b] = [getBoxScore('nba', '77'), getBoxScore('nba', '77')]
    release({ boxscore: {} })
    await Promise.all([a, b])
    expect(fetchSummary).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid league or game id without fetching', async () => {
    expect(await getBoxScore('cricket', '123')).toBeNull()
    expect(await getBoxScore('mlb', 'DROP TABLE')).toBeNull()
    expect(await getBoxScore('mlb', '1'.repeat(20))).toBeNull()
    expect(await getBoxScore('mlb', '')).toBeNull()
    expect(fetchSummary).not.toHaveBeenCalled()
    expect(cache.get).not.toHaveBeenCalled()
  })

  it('returns null on upstream failure without caching', async () => {
    cache.get.mockResolvedValue(null)
    fetchSummary.mockResolvedValue(null)
    expect(await getBoxScore('nfl', '55')).toBeNull()
    fetchSummary.mockRejectedValue(new Error('boom'))
    expect(await getBoxScore('nfl', '56')).toBeNull()
    expect(cache.set).not.toHaveBeenCalled()
  })
})

describe('lazy-fetcher — college scoreboard params', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it.each([
    ['ncaaf', 'football', 'college-football', 'groups=80&limit=300'],
    ['cbb', 'basketball', 'mens-college-basketball', 'groups=50&limit=300'],
  ])('%s requests the full division, not just featured games', async (key, sport, league, params) => {
    cache.get.mockResolvedValue(null)
    fetchScoreboard.mockResolvedValue({ events: [] })
    transformScoreboard.mockReturnValue([])
    await getLeague(key)
    expect(fetchScoreboard).toHaveBeenCalledWith(sport, league, params)
  })
})

describe('getTeamSchedule', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('serves a cached schedule without touching ESPN', async () => {
    const cached = { teamId: '5', games: [], fetchedAt: 'x' }
    cache.get.mockResolvedValue(cached)
    expect(await getTeamSchedule('mlb', '5')).toBe(cached)
    expect(cache.get).toHaveBeenCalledWith('sched:mlb:5')
    expect(fetchTeamSchedule).not.toHaveBeenCalled()
  })

  it('fetches, transforms and caches on a miss with a longer TTL than scores', async () => {
    cache.get.mockResolvedValue(null)
    fetchTeamSchedule.mockResolvedValue({ events: [] })
    transformSchedule.mockReturnValue({ teamId: '5', games: [{ id: 'g' }] })
    const result = await getTeamSchedule('mlb', '5')
    expect(fetchTeamSchedule).toHaveBeenCalledWith('baseball', 'mlb', '5')
    expect(transformSchedule).toHaveBeenCalledWith({ events: [] }, '5')
    expect(cache.set).toHaveBeenCalledWith(
      'sched:mlb:5',
      expect.objectContaining({ teamId: '5', games: [{ id: 'g' }], fetchedAt: expect.any(String) }),
      expect.any(Number)
    )
    expect(cache.set.mock.calls[0][2]).toBeGreaterThan(60)
    expect(result.games).toEqual([{ id: 'g' }])
  })

  it('fetches a past season under its own key, for far longer, and tells the transformer which year', async () => {
    cache.get.mockResolvedValue(null)
    fetchTeamSchedule.mockResolvedValue({ events: [] })
    transformSchedule.mockReturnValue({ teamId: '5', games: [] })
    await getTeamSchedule('nfl', '12', '2024')
    expect(fetchTeamSchedule).toHaveBeenCalledWith('football', 'nfl', '12', '2024')
    expect(cache.get).toHaveBeenCalledWith('sched:nfl:12@2024')
    expect(transformSchedule).toHaveBeenCalledWith({ events: [] }, '12', '2024')
    expect(cache.set).toHaveBeenCalledWith('sched:nfl:12@2024', expect.any(Object), DATE_CACHE_TTL_SECONDS)
  })

  it('rejects seasons that are not a plausible year without fetching', async () => {
    for (const bad of ['24', '20240', '1899', String(new Date().getFullYear() + 2), 'abcd', '2024; drop']) {
      expect(await getTeamSchedule('nfl', '12', bad)).toBeNull()
    }
    expect(fetchTeamSchedule).not.toHaveBeenCalled()
  })

  it('dedups concurrent misses for the same team', async () => {
    cache.get.mockResolvedValue(null)
    let release
    fetchTeamSchedule.mockReturnValue(new Promise((r) => { release = r }))
    transformSchedule.mockReturnValue({ teamId: '13', games: [] })
    const [a, b] = [getTeamSchedule('nba', '13'), getTeamSchedule('nba', '13')]
    release({ events: [] })
    await Promise.all([a, b])
    expect(fetchTeamSchedule).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid league or team id without fetching', async () => {
    expect(await getTeamSchedule('cricket', '5')).toBeNull()
    expect(await getTeamSchedule('mlb', '../x')).toBeNull()
    expect(await getTeamSchedule('mlb', '007')).toBeNull()
    expect(await getTeamSchedule('mlb', '1'.repeat(20))).toBeNull()
    expect(await getTeamSchedule('mlb', '')).toBeNull()
    expect(await getTeamSchedule('mlb', 5)).toBeNull()
    expect(fetchTeamSchedule).not.toHaveBeenCalled()
    expect(cache.get).not.toHaveBeenCalled()
  })

  it('returns null on upstream failure without caching', async () => {
    cache.get.mockResolvedValue(null)
    fetchTeamSchedule.mockResolvedValue(null)
    expect(await getTeamSchedule('mlb', '5')).toBeNull()
    expect(cache.set).not.toHaveBeenCalled()
    fetchTeamSchedule.mockRejectedValue(new Error('boom'))
    expect(await getTeamSchedule('mlb', '5')).toBeNull()
  })

  it('returns null rather than partial data when the cache write fails after a good fetch', async () => {
    cache.get.mockResolvedValue(null)
    fetchTeamSchedule.mockResolvedValue({ events: [] })
    transformSchedule.mockReturnValue({ teamId: '5', games: [] })
    cache.set.mockRejectedValue(new Error('redis down'))
    expect(await getTeamSchedule('mlb', '5')).toBeNull()
  })
})

describe('lazy-fetcher — stale-while-revalidate', () => {
  const agedBy = (seconds) => new Date(Date.now() - seconds * 1000).toISOString()

  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("serves a stale copy of today's board at once and refreshes it behind the response", async () => {
    const stale = { league: 'nba', games: [], fetchedAt: agedBy(CACHE_TTL_SECONDS + 1) }
    cache.get.mockResolvedValue(stale)
    let release
    fetchScoreboard.mockReturnValue(new Promise((r) => { release = r }))
    transformScoreboard.mockReturnValue([{ id: 'fresh' }])

    // Resolves while ESPN is still pending: nobody waits on the upstream
    expect(await getLeague('nba')).toBe(stale)
    expect(fetchScoreboard).toHaveBeenCalledTimes(1)
    release({ events: [] })
    await vi.waitFor(() =>
      expect(cache.set).toHaveBeenCalledWith('nba', expect.objectContaining({ games: [{ id: 'fresh' }] }), RETAIN_TTL_SECONDS)
    )
  })

  it("keeps the last good copy when the background refresh fails", async () => {
    cache.get.mockResolvedValue({ league: 'nba', games: [], fetchedAt: agedBy(CACHE_TTL_SECONDS + 1) })
    fetchScoreboard.mockRejectedValue(new Error('boom'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await getLeague('nba')
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled())
    expect(cache.set).not.toHaveBeenCalled()
  })

  it('treats a dated board as a plain TTL entry with no background refresh', async () => {
    cache.get.mockResolvedValue({ league: 'nba', games: [], fetchedAt: agedBy(CACHE_TTL_SECONDS + 1) })
    const future = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
    await getLeague('nba', future)
    expect(fetchScoreboard).not.toHaveBeenCalled()
  })

  it("refreshLeague re-fetches today's board past a fresh cache entry", async () => {
    cache.get.mockResolvedValue({ league: 'nba', fetchedAt: new Date().toISOString() })
    fetchScoreboard.mockResolvedValue({ events: [] })
    transformScoreboard.mockReturnValue([])
    const out = await refreshLeague('nba')
    expect(out).toMatchObject({ league: 'nba', games: [] })
    expect(cache.get).not.toHaveBeenCalled()
    expect(cache.set).toHaveBeenCalledWith('nba', out, RETAIN_TTL_SECONDS)
    expect(await refreshLeague('cricket')).toBeNull()
  })

  it('refreshes a stale box score in the background', async () => {
    const stale = { gameId: '401', teams: [], fetchedAt: agedBy(BOX_FRESH_SECONDS + 1) }
    cache.get.mockResolvedValue(stale)
    fetchSummary.mockResolvedValue({})
    transformBoxScore.mockReturnValue({ teams: [], live: null })
    expect(await getBoxScore('mlb', '401')).toBe(stale)
    await vi.waitFor(() => expect(cache.set).toHaveBeenCalledWith('box:mlb:401', expect.any(Object), RETAIN_TTL_SECONDS))
  })

  it('refreshBoxScore fetches now and passes the live block through', async () => {
    fetchSummary.mockResolvedValue({})
    const live = { status: { state: 'in' }, homeScore: 3, awayScore: 1 }
    transformBoxScore.mockReturnValue({ teams: [], live })
    const out = await refreshBoxScore('mlb', '401')
    expect(out).toMatchObject({ gameId: '401', live })
    expect(cache.get).not.toHaveBeenCalled()
    expect(await refreshBoxScore('mlb', 'nope')).toBeNull()
    expect(await refreshBoxScore('cricket', '401')).toBeNull()
  })
})
