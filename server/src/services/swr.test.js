import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./cache.js', () => ({ get: vi.fn(), set: vi.fn() }))

import * as cache from './cache.js'
import { swr, refresh, isStale } from './swr.js'

const agedBy = (seconds) => new Date(Date.now() - seconds * 1000).toISOString()

describe('swr', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('isStale judges by fetchedAt and treats a missing or bad one as stale', () => {
    expect(isStale({ fetchedAt: agedBy(5) }, 10)).toBe(false)
    expect(isStale({ fetchedAt: agedBy(10) }, 10)).toBe(true)
    expect(isStale({ fetchedAt: 'x' }, 10)).toBe(true)
    expect(isStale({}, 10)).toBe(true)
  })

  it('waits on the upstream only for a cold miss, then caches for the retain TTL', async () => {
    cache.get.mockResolvedValue(null)
    const produce = vi.fn().mockResolvedValue({ v: 1 })
    expect(await swr('k', { freshSeconds: 10, retainSeconds: 100 }, produce)).toEqual({ v: 1 })
    expect(cache.set).toHaveBeenCalledWith('k', { v: 1 }, 100)
  })

  it('returns a fresh hit without producing', async () => {
    const hit = { fetchedAt: agedBy(1) }
    cache.get.mockResolvedValue(hit)
    const produce = vi.fn()
    expect(await swr('k', { freshSeconds: 10, retainSeconds: 100 }, produce)).toBe(hit)
    expect(produce).not.toHaveBeenCalled()
  })

  it('returns a stale hit at once and refreshes once behind it', async () => {
    const hit = { fetchedAt: agedBy(20) }
    cache.get.mockResolvedValue(hit)
    const produce = vi.fn().mockResolvedValue({ v: 2 })
    const [a, b] = await Promise.all([
      swr('k', { freshSeconds: 10, retainSeconds: 100 }, produce),
      swr('k', { freshSeconds: 10, retainSeconds: 100 }, produce),
    ])
    expect(a).toBe(hit)
    expect(b).toBe(hit)
    await vi.waitFor(() => expect(cache.set).toHaveBeenCalledWith('k', { v: 2 }, 100))
    expect(produce).toHaveBeenCalledTimes(1)
  })

  it('without a longer retain TTL behaves as a plain TTL cache', async () => {
    cache.get.mockResolvedValue({ fetchedAt: agedBy(20) })
    const produce = vi.fn()
    await swr('k', { freshSeconds: 10 }, produce)
    expect(produce).not.toHaveBeenCalled()
  })

  it('refresh never caches a null and turns a throw into null', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await refresh('k', 100, async () => null)).toBeNull()
    expect(await refresh('k', 100, async () => { throw new Error('boom') })).toBeNull()
    expect(cache.set).not.toHaveBeenCalled()
  })
})
