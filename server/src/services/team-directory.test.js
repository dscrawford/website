import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./cache.js', () => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('./espn-client.js', () => ({ fetchTeams: vi.fn() }))

import * as cache from './cache.js'
import { fetchTeams } from './espn-client.js'
import { getTeamIndex, getTeamDirectory } from './team-directory.js'
import { LEAGUES, SEASON_CACHE_TTL_SECONDS } from '../config.js'

const raw = (...teams) => ({ sports: [{ leagues: [{ teams: teams.map((team) => ({ team })) }] }] })
const NCAAF = LEAGUES.find((l) => l.key === 'ncaaf')

describe('getTeamIndex', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    cache.get.mockResolvedValue(null)
  })

  it('fetches, transforms and caches a league directory for a day', async () => {
    fetchTeams.mockResolvedValue(raw({ id: '201', abbreviation: 'OU', displayName: 'Oklahoma Sooners' }))
    const index = await getTeamIndex(NCAAF)
    expect(fetchTeams).toHaveBeenCalledWith('football', 'college-football')
    expect(index['201']).toMatchObject({ abbreviation: 'OU', name: 'Oklahoma Sooners' })
    expect(cache.set).toHaveBeenCalledWith('teams:ncaaf', index, SEASON_CACHE_TTL_SECONDS)
  })

  it('serves a cached directory without going upstream', async () => {
    cache.get.mockResolvedValue({ 1: { abbreviation: 'A', name: 'A', logo: null } })
    await getTeamIndex(NCAAF)
    expect(fetchTeams).not.toHaveBeenCalled()
  })

  it('returns null and caches nothing when ESPN fails', async () => {
    fetchTeams.mockResolvedValue(null)
    expect(await getTeamIndex(NCAAF)).toBeNull()
    expect(cache.set).not.toHaveBeenCalled()
  })
})

describe('getTeamDirectory', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    cache.get.mockResolvedValue(null)
  })

  it('lists every league as id-tagged teams sorted by name', async () => {
    fetchTeams.mockImplementation(async (sport, league) =>
      league === 'college-football'
        ? raw(
            { id: '251', abbreviation: 'TEX', displayName: 'Texas Longhorns' },
            { id: '201', abbreviation: 'OU', displayName: 'Oklahoma Sooners' }
          )
        : raw()
    )
    const dir = await getTeamDirectory()
    expect(Object.keys(dir)).toEqual(LEAGUES.map((l) => l.key))
    expect(dir.ncaaf.map((t) => t.id)).toEqual(['201', '251'])
    expect(dir.ncaaf[0]).toEqual({ id: '201', abbreviation: 'OU', name: 'Oklahoma Sooners', logo: null })
    expect(dir.nfl).toEqual([])
  })

  it('leaves a failed league null without sinking the others', async () => {
    fetchTeams.mockImplementation(async (sport, league) => {
      if (league === 'nba') throw new Error('boom')
      return league === 'mlb' ? null : raw()
    })
    const dir = await getTeamDirectory()
    expect(dir.nba).toBeNull()
    expect(dir.mlb).toBeNull()
    expect(dir.nfl).toEqual([])
  })
})
