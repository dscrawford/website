// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import useSportsApp, { isSportsPath, useOnlineStatus, SPORTS_MANIFEST } from '../useSportsApp.js'

const manifestLink = () => document.head.querySelector('link[rel="manifest"]')

function stubServiceWorker() {
  const register = vi.fn(() => Promise.resolve({}))
  Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true })
  return register
}

describe('isSportsPath', () => {
  it.each([
    ['/sports', true],
    ['/sports/401', true],
    ['/sports/teams/nfl/6', true],
    ['/', false],
    ['/sportsball', false],
    ['/sports-replay/x.png', false],
  ])('%s → %s', (path, expected) => {
    expect(isSportsPath(path)).toBe(expected)
  })
})

describe('useSportsApp', () => {
  afterEach(() => {
    delete navigator.serviceWorker
  })

  it('links the manifest, theme color and touch icon on sports pages', () => {
    const { unmount } = renderHook(() => useSportsApp('/sports', { registerWorker: false }))
    expect(manifestLink().getAttribute('href')).toBe(SPORTS_MANIFEST)
    expect(document.head.querySelector('meta[name="theme-color"]')).not.toBeNull()
    expect(document.head.querySelector('link[rel="apple-touch-icon"]')).not.toBeNull()
    unmount()
    expect(manifestLink()).toBeNull()
  })

  it('does not link the manifest off the sports pages', () => {
    renderHook(() => useSportsApp('/', { registerWorker: false }))
    expect(manifestLink()).toBeNull()
  })

  it('removes the manifest when navigating away from sports', () => {
    const { rerender, unmount } = renderHook(({ path }) => useSportsApp(path, { registerWorker: false }), {
      initialProps: { path: '/sports' },
    })
    rerender({ path: '/sports/401' })
    expect(document.head.querySelectorAll('link[rel="manifest"]')).toHaveLength(1)
    rerender({ path: '/' })
    expect(manifestLink()).toBeNull()
    unmount()
  })

  it('registers the service worker scoped to /sports', () => {
    const register = stubServiceWorker()
    const { unmount } = renderHook(() => useSportsApp('/sports', { registerWorker: true }))
    expect(register).toHaveBeenCalledWith('/sports-sw.js', { scope: '/sports' })
    unmount()
  })

  it('does not register the service worker off sports or when disabled', () => {
    const register = stubServiceWorker()
    renderHook(() => useSportsApp('/', { registerWorker: true })).unmount()
    renderHook(() => useSportsApp('/sports', { registerWorker: false })).unmount()
    expect(register).not.toHaveBeenCalled()
  })

  it('swallows a failed registration', async () => {
    const register = vi.fn(() => Promise.reject(new Error('insecure')))
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true })
    const { unmount } = renderHook(() => useSportsApp('/sports', { registerWorker: true }))
    await Promise.resolve()
    expect(register).toHaveBeenCalled()
    unmount()
  })

  it('skips registration when service workers are unsupported', () => {
    expect('serviceWorker' in navigator).toBe(false)
    const { unmount } = renderHook(() => useSportsApp('/sports', { registerWorker: true }))
    expect(manifestLink()).not.toBeNull()
    unmount()
  })
})

describe('useOnlineStatus', () => {
  it('follows online and offline events', () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    const { result } = renderHook(() => useOnlineStatus())
    expect(result.current).toBe(true)
    onLine.mockReturnValue(false)
    act(() => window.dispatchEvent(new Event('offline')))
    expect(result.current).toBe(false)
    onLine.mockReturnValue(true)
    act(() => window.dispatchEvent(new Event('online')))
    expect(result.current).toBe(true)
    onLine.mockRestore()
  })
})
