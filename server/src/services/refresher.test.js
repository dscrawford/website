import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('./lazy-fetcher.js', () => ({ refreshLeague: vi.fn(), refreshBoxScore: vi.fn() }))
vi.mock('./standings-fetcher.js', () => ({ refreshStandings: vi.fn() }))
vi.mock('./rankings-fetcher.js', () => ({ refreshRankings: vi.fn() }))

import { refreshLeague, refreshBoxScore } from './lazy-fetcher.js'
import { refreshStandings } from './standings-fetcher.js'
import { refreshRankings } from './rankings-fetcher.js'
import * as activity from './activity.js'
import * as refresher from './refresher.js'
import {
  LEAGUES,
  IDLE_REFRESH_MS,
  ACTIVE_REFRESH_MS,
  LIVE_GAME_REFRESH_MS,
  STANDINGS_CACHE_TTL_SECONDS,
  REFRESHER_TICK_MS,
} from '../config.js'

const boxWith = (state) => ({ gameId: '9', live: { status: { state } } })

describe('refresher', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    refreshLeague.mockResolvedValue({})
    refreshStandings.mockResolvedValue({})
    refreshRankings.mockResolvedValue({})
    refreshBoxScore.mockResolvedValue(null)
    activity.reset()
    refresher.reset()
  })

  afterEach(() => {
    refresher.reset()
    vi.useRealTimers()
  })

  it('warms every board, standings table and poll on the first pass', async () => {
    await refresher.tick(0)
    expect(refreshLeague.mock.calls.map(([k]) => k)).toEqual(LEAGUES.map((l) => l.key))
    expect(refreshStandings).toHaveBeenCalledTimes(LEAGUES.length)
    expect(refreshRankings.mock.calls.map(([k]) => k)).toEqual(['ncaaf', 'cbb'])
  })

  it('refreshes boards on the idle cadence when nobody is browsing', async () => {
    await refresher.tick(0)
    vi.clearAllMocks()
    await refresher.tick(IDLE_REFRESH_MS - 1)
    expect(refreshLeague).not.toHaveBeenCalled()
    await refresher.tick(IDLE_REFRESH_MS)
    expect(refreshLeague).toHaveBeenCalledTimes(LEAGUES.length)
  })

  it('speeds boards up while someone is browsing, but not standings or polls', async () => {
    await refresher.tick(0)
    activity.touch(1)
    vi.clearAllMocks()
    await refresher.tick(ACTIVE_REFRESH_MS - 1)
    expect(refreshLeague).not.toHaveBeenCalled()
    await refresher.tick(ACTIVE_REFRESH_MS)
    expect(refreshLeague).toHaveBeenCalledTimes(LEAGUES.length)
    expect(refreshStandings).not.toHaveBeenCalled()
    expect(refreshRankings).not.toHaveBeenCalled()
    await refresher.tick(STANDINGS_CACHE_TTL_SECONDS * 1000)
    expect(refreshStandings).toHaveBeenCalledTimes(LEAGUES.length)
  })

  it('follows an open live game every 5s', async () => {
    refreshBoxScore.mockResolvedValue(boxWith('in'))
    activity.watchGame('nba', '9', 0)
    await refresher.tick(0)
    expect(refreshBoxScore).toHaveBeenCalledWith('nba', '9')
    activity.watchGame('nba', '9', LIVE_GAME_REFRESH_MS - 1)
    await refresher.tick(LIVE_GAME_REFRESH_MS - 1)
    expect(refreshBoxScore).toHaveBeenCalledTimes(1)
    await refresher.tick(LIVE_GAME_REFRESH_MS)
    expect(refreshBoxScore).toHaveBeenCalledTimes(2)
  })

  it('slows an open game down before tip-off and further once final', async () => {
    refreshBoxScore.mockResolvedValue(boxWith('pre'))
    const poll = async (at) => {
      activity.watchGame('nba', '9', at)
      await refresher.tick(at)
    }
    await poll(0)
    await poll(LIVE_GAME_REFRESH_MS)
    expect(refreshBoxScore).toHaveBeenCalledTimes(1)
    refreshBoxScore.mockResolvedValue(boxWith('post'))
    await poll(ACTIVE_REFRESH_MS)
    expect(refreshBoxScore).toHaveBeenCalledTimes(2)
    for (let at = 2 * ACTIVE_REFRESH_MS; at < ACTIVE_REFRESH_MS + IDLE_REFRESH_MS; at += ACTIVE_REFRESH_MS) await poll(at)
    expect(refreshBoxScore).toHaveBeenCalledTimes(2)
    await poll(ACTIVE_REFRESH_MS + IDLE_REFRESH_MS)
    expect(refreshBoxScore).toHaveBeenCalledTimes(3)
  })

  it('stops following a game once its page is closed', async () => {
    refreshBoxScore.mockResolvedValue(boxWith('in'))
    activity.watchGame('nba', '9', 0)
    await refresher.tick(0)
    await refresher.tick(60_000)
    expect(refreshBoxScore).toHaveBeenCalledTimes(1)
  })

  it('keeps going when a refresh fails', async () => {
    refreshLeague.mockRejectedValue(new Error('boom'))
    await expect(refresher.tick(0)).resolves.toBeUndefined()
    expect(refreshStandings).toHaveBeenCalled()
  })

  describe('start/stop', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    it('warms on start, ticks on an interval and stops cleanly', async () => {
      refresher.start()
      await vi.advanceTimersByTimeAsync(0)
      expect(refreshLeague).toHaveBeenCalledTimes(LEAGUES.length)
      activity.watchGame('nba', '9')
      await vi.advanceTimersByTimeAsync(REFRESHER_TICK_MS)
      expect(refreshBoxScore).toHaveBeenCalledTimes(1)
      refresher.stop()
      activity.watchGame('nba', '10')
      await vi.advanceTimersByTimeAsync(REFRESHER_TICK_MS * 3)
      expect(refreshBoxScore).toHaveBeenCalledTimes(1)
    })

    it('refreshes the boards at once when a visitor arrives after an idle stretch', async () => {
      refresher.start()
      await vi.advanceTimersByTimeAsync(0)
      vi.clearAllMocks()
      activity.touch()
      await vi.advanceTimersByTimeAsync(0)
      expect(refreshLeague).toHaveBeenCalledTimes(LEAGUES.length)
    })
  })
})
