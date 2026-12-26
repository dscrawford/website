// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, cleanup } from '@testing-library/react'
import useAppUpdate, { fetchBuild, hardReload, POLL_MS, RESUME_GRACE_MS, RELOADED_KEY, VERSION_URL } from '../useAppUpdate.js'

const serve = (body, ok = true) => vi.fn(() => Promise.resolve({ ok, json: () => Promise.resolve(body) }))

let visibility
function setVisibility(state) {
  visibility = state
  document.dispatchEvent(new Event('visibilitychange'))
}

const flush = () => act(async () => {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
})

function mount(build, opts = {}) {
  globalThis.fetch = serve({ build })
  const reload = vi.fn()
  const hook = renderHook(() => useAppUpdate({ enabled: true, currentBuild: 'old', reload, ...opts }))
  return { ...hook, reload }
}

describe('fetchBuild', () => {
  afterEach(() => vi.restoreAllMocks())

  it('reads the live build id without the HTTP cache', async () => {
    globalThis.fetch = serve({ build: 'abc' })
    expect(await fetchBuild()).toBe('abc')
    expect(fetch).toHaveBeenCalledWith(VERSION_URL, { cache: 'no-store' })
  })

  it.each([
    ['an error status', serve({ build: 'abc' }, false)],
    ['a non-string id', serve({ build: 3 })],
    ['an HTML fallback', vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError()) }))],
    ['a network failure', vi.fn(() => Promise.reject(new TypeError('offline')))],
  ])('gives null for %s', async (_, impl) => {
    globalThis.fetch = impl
    expect(await fetchBuild()).toBeNull()
  })
})

describe('hardReload', () => {
  const location = window.location
  beforeEach(() => {
    Object.defineProperty(window, 'location', { value: { reload: vi.fn() }, configurable: true })
  })
  afterEach(() => {
    Object.defineProperty(window, 'location', { value: location, configurable: true })
    delete navigator.serviceWorker
  })

  it('checks for a new service worker before reloading', async () => {
    const update = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistration: () => Promise.resolve({ update }) },
      configurable: true,
    })
    await hardReload()
    expect(update).toHaveBeenCalled()
    expect(window.location.reload).toHaveBeenCalled()
  })

  it('still reloads when the worker check fails', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { getRegistration: () => Promise.reject(new Error('nope')) },
      configurable: true,
    })
    await hardReload()
    expect(window.location.reload).toHaveBeenCalled()
  })

  it('reloads where service workers are unsupported', async () => {
    await hardReload()
    expect(window.location.reload).toHaveBeenCalled()
  })
})

describe('useAppUpdate', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
    visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    sessionStorage.clear()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('does nothing while disabled', async () => {
    const { result, reload } = mount('new', { enabled: false })
    await flush()
    expect(fetch).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    expect(result.current.updateAvailable).toBe(false)
  })

  it('stays put when the live build matches', async () => {
    const { result, reload } = mount('old')
    await flush()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
    expect(result.current.updateAvailable).toBe(false)
  })

  it('reloads straight away when a launch finds a newer build', async () => {
    const { reload } = mount('new')
    await flush()
    expect(reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem(RELOADED_KEY)).toBe('new')
  })

  it('reloads when the app comes back to the foreground on a newer build', async () => {
    const { reload } = mount('old')
    await flush()
    vi.advanceTimersByTime(RESUME_GRACE_MS + 1)
    fetch.mockImplementation(serve({ build: 'new' }))
    act(() => setVisibility('hidden'))
    act(() => setVisibility('visible'))
    await flush()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('offers the update instead of reloading mid-use', async () => {
    const { result, reload } = mount('old')
    await flush()
    fetch.mockImplementation(serve({ build: 'new' }))
    act(() => vi.advanceTimersByTime(POLL_MS))
    await flush()
    expect(reload).not.toHaveBeenCalled()
    expect(result.current.updateAvailable).toBe(true)

    act(() => result.current.applyUpdate())
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('skips the poll while hidden', async () => {
    mount('old')
    await flush()
    visibility = 'hidden'
    act(() => vi.advanceTimersByTime(POLL_MS))
    await flush()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('never auto-reloads twice for the same build', async () => {
    sessionStorage.setItem(RELOADED_KEY, 'new')
    const { result, reload } = mount('new')
    await flush()
    expect(reload).not.toHaveBeenCalled()
    expect(result.current.updateAvailable).toBe(true)
  })

  it('stops listening once unmounted', async () => {
    const { unmount } = mount('old')
    await flush()
    unmount()
    act(() => setVisibility('visible'))
    act(() => vi.advanceTimersByTime(POLL_MS))
    await flush()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
