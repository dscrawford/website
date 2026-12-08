// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import usePlayerSearch, { resetPlayerSearch, normalizePlayerQuery, PLAYER_SEARCH_DEBOUNCE_MS } from '../usePlayerSearch.js'

const PLAYERS = [{ id: '1966', name: 'LeBron James', league: 'nba' }]
const ok = (players = PLAYERS, fetchedAt = 'now') => ({
  ok: true,
  json: async () => ({ success: true, data: { players, fetchedAt }, error: null }),
})

async function settle() {
  await act(async () => {
    vi.advanceTimersByTime(PLAYER_SEARCH_DEBOUNCE_MS)
  })
  await act(async () => {})
}

describe('normalizePlayerQuery', () => {
  it('accepts names of three or more characters', () => {
    expect(normalizePlayerQuery('  LeBron  James')).toBe('lebron james')
    expect(normalizePlayerQuery("D'Angelo")).toBe("d'angelo")
    expect(normalizePlayerQuery('ou')).toBeNull()
    expect(normalizePlayerQuery('a&b')).toBeNull()
    expect(normalizePlayerQuery(null)).toBeNull()
  })
})

describe('usePlayerSearch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetPlayerSearch()
    globalThis.fetch = vi.fn()
  })

  afterEach(() => {
    vi.useRealTimers()
    delete globalThis.fetch
  })

  it('stays idle for short queries', () => {
    const { result } = renderHook(() => usePlayerSearch('le'))
    vi.advanceTimersByTime(PLAYER_SEARCH_DEBOUNCE_MS * 2)
    expect(result.current).toEqual({ active: false, players: [], loading: false, error: false })
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('waits for typing to pause, then asks once for the last query', async () => {
    globalThis.fetch.mockResolvedValue(ok())
    const { result, rerender } = renderHook(({ q }) => usePlayerSearch(q), { initialProps: { q: 'leb' } })
    expect(result.current.loading).toBe(true)
    rerender({ q: 'lebr' })
    rerender({ q: 'LeBron' })
    await settle()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/scores/players/search?q=lebron')
    expect(result.current).toEqual({ active: true, players: PLAYERS, loading: false, error: false })
  })

  it('remembers answers for the visit', async () => {
    globalThis.fetch.mockResolvedValue(ok())
    const first = renderHook(() => usePlayerSearch('lebron'))
    await settle()
    first.unmount()
    const again = renderHook(() => usePlayerSearch('LEBRON '))
    expect(again.result.current.players).toEqual(PLAYERS)
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('reports failures and does not remember an outage', async () => {
    globalThis.fetch.mockResolvedValueOnce({ ok: false, status: 502 })
    const { result, unmount } = renderHook(() => usePlayerSearch('lebron'))
    await settle()
    expect(result.current).toMatchObject({ loading: false, error: true })
    unmount()

    globalThis.fetch.mockResolvedValueOnce(ok([], null))
    const empty = renderHook(() => usePlayerSearch('lebron'))
    await settle()
    expect(empty.result.current).toMatchObject({ players: [], error: false })
    empty.unmount()
    globalThis.fetch.mockResolvedValueOnce(ok())
    const later = renderHook(() => usePlayerSearch('lebron'))
    await settle()
    expect(later.result.current.players).toEqual(PLAYERS)
    expect(globalThis.fetch).toHaveBeenCalledTimes(3)
  })

  it('aborts a request the user typed past', async () => {
    let signal
    globalThis.fetch.mockImplementation((_, init) => {
      signal = init.signal
      return new Promise(() => {})
    })
    const { rerender } = renderHook(({ q }) => usePlayerSearch(q), { initialProps: { q: 'lebron' } })
    await act(async () => vi.advanceTimersByTime(PLAYER_SEARCH_DEBOUNCE_MS))
    rerender({ q: 'lebron j' })
    expect(signal.aborted).toBe(true)
  })
})
