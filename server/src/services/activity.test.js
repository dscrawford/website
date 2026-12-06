import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as activity from './activity.js'
import { ACTIVE_WINDOW_MS, WATCH_WINDOW_MS, MAX_WATCHED_GAMES } from '../config.js'

describe('activity', () => {
  beforeEach(() => {
    activity.reset()
  })

  it('is idle until a request, then active for the window', () => {
    expect(activity.isActive(1000)).toBe(false)
    activity.touch(1000)
    expect(activity.isActive(1000 + ACTIVE_WINDOW_MS - 1)).toBe(true)
    expect(activity.isActive(1000 + ACTIVE_WINDOW_MS)).toBe(false)
  })

  it('wakes listeners only on the first request after an idle stretch', () => {
    const wake = vi.fn()
    const off = activity.onWake(wake)
    activity.touch(1000)
    activity.touch(2000)
    expect(wake).toHaveBeenCalledTimes(1)
    activity.touch(2000 + ACTIVE_WINDOW_MS)
    expect(wake).toHaveBeenCalledTimes(2)
    off()
    activity.touch(10 * ACTIVE_WINDOW_MS)
    expect(wake).toHaveBeenCalledTimes(2)
  })

  it('lists open games until they miss their polls, then forgets them', () => {
    activity.watchGame('nba', '1', 0)
    activity.watchGame('nba', '2', 10_000)
    activity.watchGame('nba', '1', 20_000)
    expect(activity.watchedGames(20_000)).toEqual([
      { league: 'nba', gameId: '2' },
      { league: 'nba', gameId: '1' },
    ])
    expect(activity.watchedGames(10_000 + WATCH_WINDOW_MS)).toEqual([{ league: 'nba', gameId: '1' }])
    expect(activity.watchedGames(20_000 + WATCH_WINDOW_MS)).toEqual([])
  })

  it('caps open games, dropping the least recently polled', () => {
    for (let i = 0; i <= MAX_WATCHED_GAMES; i++) activity.watchGame('nfl', String(i), i)
    const open = activity.watchedGames(MAX_WATCHED_GAMES)
    expect(open).toHaveLength(MAX_WATCHED_GAMES)
    expect(open.map((g) => g.gameId)).not.toContain('0')
  })
})
