import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./cache.js', () => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('./espn-client.js', () => ({ fetchPlayerSearch: vi.fn(), fetchAthlete: vi.fn(), fetchGamelog: vi.fn() }))

import * as cache from './cache.js'
import { fetchPlayerSearch, fetchAthlete, fetchGamelog } from './espn-client.js'
import { normalizePlayerQuery, searchPlayers, getPlayer } from './player-fetcher.js'
import { PLAYER_SEARCH_TTL_SECONDS, PLAYER_CACHE_TTL_SECONDS, DATE_CACHE_TTL_SECONDS, ATHLETE_CACHE_TTL_SECONDS } from '../config.js'

const HIT = { id: '1966', type: 'player', displayName: 'LeBron James', sport: 'basketball', league: 'nba' }
const ATHLETE = { athlete: { displayName: 'LeBron James', jersey: '23' } }
const LOG = { labels: ['PTS'], filters: [{ name: 'season', value: '2027', options: [{ value: '2027', displayValue: '2026-27' }] }] }

beforeEach(() => {
  vi.resetAllMocks()
  cache.get.mockResolvedValue(null)
})

describe('normalizePlayerQuery', () => {
  it('lowercases and collapses whitespace', () => {
    expect(normalizePlayerQuery('  LeBron   James ')).toBe('lebron james')
    expect(normalizePlayerQuery("D'Angelo Russell Jr.")).toBe("d'angelo russell jr.")
    expect(normalizePlayerQuery('Luka Dončić')).toBe('luka dončić')
  })

  it('rejects short, long and symbol-laden queries', () => {
    expect(normalizePlayerQuery('le')).toBeNull()
    expect(normalizePlayerQuery('x'.repeat(41))).toBeNull()
    expect(normalizePlayerQuery('lebron&type=team')).toBeNull()
    expect(normalizePlayerQuery(undefined)).toBeNull()
  })
})

describe('searchPlayers', () => {
  it('fetches on a miss and caches per normalized query', async () => {
    fetchPlayerSearch.mockResolvedValue({ items: [HIT] })
    const out = await searchPlayers('LeBron')
    expect(fetchPlayerSearch).toHaveBeenCalledWith('lebron')
    expect(out.players).toEqual([expect.objectContaining({ id: '1966', league: 'nba' })])
    expect(cache.set).toHaveBeenCalledWith('psearch:lebron', out, PLAYER_SEARCH_TTL_SECONDS)
  })

  it('serves the cache and never calls ESPN for a bad query', async () => {
    const hit = { query: 'lebron', players: [], fetchedAt: new Date().toISOString() }
    cache.get.mockResolvedValueOnce(hit)
    expect(await searchPlayers('lebron')).toBe(hit)
    expect(await searchPlayers('le')).toBeNull()
    expect(fetchPlayerSearch).not.toHaveBeenCalled()
  })

  it('returns null and caches nothing when ESPN fails', async () => {
    fetchPlayerSearch.mockResolvedValue(null)
    expect(await searchPlayers('lebron')).toBeNull()
    expect(cache.set).not.toHaveBeenCalled()
  })
})

describe('getPlayer', () => {
  it('joins the bio and game log for the current season', async () => {
    fetchAthlete.mockResolvedValue(ATHLETE)
    fetchGamelog.mockResolvedValue(LOG)
    const out = await getPlayer('nba', '1966')
    expect(fetchAthlete).toHaveBeenCalledWith('basketball', 'nba', '1966')
    expect(fetchGamelog).toHaveBeenCalledWith('basketball', 'nba', '1966', undefined, undefined)
    expect(out).toMatchObject({ league: 'nba', playerId: '1966', athlete: { name: 'LeBron James' }, season: '2027', labels: ['PTS'] })
    expect(cache.set).toHaveBeenCalledWith('athlete:nba:1966', out.athlete, ATHLETE_CACHE_TTL_SECONDS)
    expect(cache.set).toHaveBeenCalledWith('player:nba:1966', expect.objectContaining({ season: '2027' }), PLAYER_CACHE_TTL_SECONDS)
  })

  it('keys seasons and categories separately and holds past seasons longer', async () => {
    fetchAthlete.mockResolvedValue(ATHLETE)
    fetchGamelog.mockResolvedValue(LOG)
    await getPlayer('mlb', '39832', '2024', 'pitching')
    expect(fetchGamelog).toHaveBeenCalledWith('baseball', 'mlb', '39832', '2024', 'pitching')
    expect(cache.set).toHaveBeenCalledWith('player:mlb:39832@2024:pitching', expect.anything(), DATE_CACHE_TTL_SECONDS)
  })

  it('still answers without a bio, without caching the miss, but not without a game log', async () => {
    fetchAthlete.mockResolvedValue(null)
    fetchGamelog.mockResolvedValue(LOG)
    expect((await getPlayer('nba', '1966')).athlete).toBeNull()
    expect(cache.set).not.toHaveBeenCalledWith('athlete:nba:1966', expect.anything(), expect.anything())
    fetchGamelog.mockResolvedValue(null)
    expect(await getPlayer('nba', '1967')).toBeNull()
  })

  it('rejects bad input without calling ESPN', async () => {
    expect(await getPlayer('cricket', '1')).toBeNull()
    expect(await getPlayer('nba', '01')).toBeNull()
    expect(await getPlayer('nba', '1', '20x4')).toBeNull()
    expect(await getPlayer('nba', '1', undefined, 'pitching')).toBeNull()
    expect(await getPlayer('mlb', '1', undefined, 'fielding')).toBeNull()
    expect(fetchGamelog).not.toHaveBeenCalled()
  })
})
