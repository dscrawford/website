// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import useSportsData from '../useSportsData.js'

function jsonResponse(body, ok = true, status = 200) {
  return { ok, status, json: () => Promise.resolve(body) }
}

describe('useSportsData', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('starts loading with no data or error', () => {
    fetch.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useSportsData())
    expect(result.current.loading).toBe(true)
    expect(result.current.leagues).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('populates leagues on success', async () => {
    fetch.mockResolvedValue(jsonResponse({ success: true, data: { leagues: { nfl: {} } } }))
    const { result } = renderHook(() => useSportsData())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.leagues).toEqual({ nfl: {} })
    expect(result.current.error).toBeNull()
    expect(result.current.lastUpdated).toBeInstanceOf(Date)
  })

  it('keeps the previous reference for identical payloads', async () => {
    fetch.mockResolvedValue(jsonResponse({ success: true, data: { leagues: { nfl: { games: [] } } } }))
    const { result } = renderHook(() => useSportsData())
    await waitFor(() => expect(result.current.loading).toBe(false))
    const first = result.current.leagues
    await act(async () => {
      await result.current.refetch()
    })
    expect(result.current.leagues).toBe(first)
  })

  it.each([
    ['non-OK HTTP', jsonResponse({}, false, 503), 'HTTP 503'],
    ['success false with message', jsonResponse({ success: false, error: 'cache offline' }), 'cache offline'],
    ['success false without message', jsonResponse({ success: false }), 'Unknown error'],
  ])('sets error for %s', async (_label, response, expected) => {
    fetch.mockResolvedValue(response)
    const { result } = renderHook(() => useSportsData())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe(expected)
  })

  it('sets error on network rejection', async () => {
    fetch.mockRejectedValue(new Error('network down'))
    const { result } = renderHook(() => useSportsData())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('network down')
  })

  it('does not set error on abort', async () => {
    const abortErr = new Error('aborted')
    abortErr.name = 'AbortError'
    fetch.mockRejectedValue(abortErr)
    const { result } = renderHook(() => useSportsData())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBeNull()
  })

  it('refetch() triggers an immediate fetch', async () => {
    fetch.mockResolvedValue(jsonResponse({ success: true, data: { leagues: {} } }))
    const { result } = renderHook(() => useSportsData())
    await waitFor(() => expect(result.current.loading).toBe(false))
    const before = fetch.mock.calls.length
    await act(async () => {
      await result.current.refetch()
    })
    expect(fetch.mock.calls.length).toBe(before + 1)
  })

  it('aborts the in-flight request on unmount', async () => {
    let capturedSignal
    fetch.mockImplementation((_url, opts) => {
      capturedSignal = opts.signal
      return new Promise(() => {})
    })
    const { unmount } = renderHook(() => useSportsData())
    await act(async () => {
      await Promise.resolve()
    })
    unmount()
    expect(capturedSignal.aborted).toBe(true)
  })

  it('stops polling after unmount', async () => {
    vi.useFakeTimers()
    fetch.mockResolvedValue(jsonResponse({ success: true, data: { leagues: {} } }))
    const { unmount } = renderHook(() => useSportsData())
    await act(async () => {
      await Promise.resolve()
    })
    const callsBefore = fetch.mock.calls.length
    unmount()
    vi.advanceTimersByTime(120_000)
    expect(fetch.mock.calls.length).toBe(callsBefore)
  })

  it('fetches a specific day without polling, and refetches when the day changes', async () => {
    vi.useFakeTimers()
    fetch.mockResolvedValue(jsonResponse({ success: true, data: { date: '2026-09-04', leagues: { mlb: { games: [] } } } }))
    const { result, rerender } = renderHook(({ date }) => useSportsData(date), { initialProps: { date: '2026-09-04' } })
    await act(async () => {})
    expect(fetch).toHaveBeenCalledWith('/api/scores?date=2026-09-04', expect.anything())
    expect(result.current.leagues).toEqual({ mlb: { games: [] } })
    await act(async () => {
      vi.advanceTimersByTime(120_000)
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    rerender({ date: '2026-09-05' })
    await act(async () => {})
    expect(fetch).toHaveBeenLastCalledWith('/api/scores?date=2026-09-05', expect.anything())
  })

  describe('catching up after an idle stretch', () => {
    const board = (ageMs) => jsonResponse({
      success: true,
      data: { leagues: { nfl: { games: [], fetchedAt: new Date(Date.now() - ageMs).toISOString() } } },
    })

    it('re-fetches once, past the browser cache, when the server answered with an old copy', async () => {
      vi.useFakeTimers()
      fetch.mockResolvedValueOnce(board(5 * 60_000)).mockResolvedValue(board(1000))
      renderHook(() => useSportsData())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      expect(fetch).toHaveBeenCalledTimes(1)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(6000)
      })
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(fetch).toHaveBeenLastCalledWith('/api/scores', expect.objectContaining({ cache: 'no-cache' }))
    })

    it('catches up at most once even if the server stays stale', async () => {
      vi.useFakeTimers()
      fetch.mockResolvedValue(board(5 * 60_000))
      renderHook(() => useSportsData())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000)
      })
      expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('does not catch up on a fresh board or a dated one', async () => {
      vi.useFakeTimers()
      fetch.mockResolvedValue(board(1000))
      const { unmount } = renderHook(() => useSportsData())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000)
      })
      expect(fetch).toHaveBeenCalledTimes(1)
      unmount()
      fetch.mockClear()
      fetch.mockResolvedValue(board(5 * 60_000))
      renderHook(() => useSportsData('2026-09-05'))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000)
      })
      expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('cancels a pending catch-up on unmount', async () => {
      vi.useFakeTimers()
      fetch.mockResolvedValue(board(5 * 60_000))
      const { unmount } = renderHook(() => useSportsData())
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0)
      })
      unmount()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000)
      })
      expect(fetch).toHaveBeenCalledTimes(1)
    })
  })
})
