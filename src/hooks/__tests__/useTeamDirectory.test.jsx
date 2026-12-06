// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import useTeamDirectory, { resetTeamDirectory } from '../useTeamDirectory.js'

const LEAGUES = { nfl: [{ id: '1', name: 'Dallas Cowboys', abbreviation: 'DAL', logo: null }] }
const ok = () => ({ ok: true, json: async () => ({ success: true, data: { leagues: LEAGUES }, error: null }) })

describe('useTeamDirectory', () => {
  beforeEach(() => {
    resetTeamDirectory()
    globalThis.fetch = vi.fn()
  })

  afterEach(() => {
    delete globalThis.fetch
  })

  it('waits until enabled, then fetches the directory once', async () => {
    globalThis.fetch.mockResolvedValue(ok())
    const { result, rerender } = renderHook(({ on }) => useTeamDirectory(on), { initialProps: { on: false } })
    expect(globalThis.fetch).not.toHaveBeenCalled()
    expect(result.current.directory).toBeNull()

    rerender({ on: true })
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.directory).toEqual(LEAGUES))
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/scores/teams')
    expect(result.current.loading).toBe(false)

    rerender({ on: false })
    rerender({ on: true })
    const again = renderHook(() => useTeamDirectory(true))
    expect(again.result.current.directory).toEqual(LEAGUES)
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('reports a failure and retries on the next enable', async () => {
    globalThis.fetch.mockResolvedValueOnce({ ok: false, status: 502 })
    const { result, unmount } = renderHook(() => useTeamDirectory(true))
    await waitFor(() => expect(result.current.error).toBe(true))
    expect(result.current.loading).toBe(false)
    unmount()

    globalThis.fetch.mockResolvedValue(ok())
    const retry = renderHook(() => useTeamDirectory(true))
    await waitFor(() => expect(retry.result.current.directory).toEqual(LEAGUES))
  })
})
