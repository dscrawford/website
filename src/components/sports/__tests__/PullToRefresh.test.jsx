// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, act, cleanup } from '@testing-library/react'
import PullToRefresh, { PULL_THRESHOLD } from '../PullToRefresh.jsx'
import { isStandalone } from '../../../hooks/useSportsApp.js'

const touch = (type, y) => {
  const e = new Event(type)
  e.touches = y === undefined ? [] : [{ clientY: y }]
  act(() => window.dispatchEvent(e))
}

// Finger travel is halved, so this many px clears the threshold
const PAST = PULL_THRESHOLD * 2 + 10

describe('isStandalone', () => {
  afterEach(() => {
    delete window.matchMedia
    delete navigator.standalone
  })

  it('detects an installed app by its display mode', () => {
    window.matchMedia = vi.fn(() => ({ matches: true }))
    expect(isStandalone()).toBe(true)
    expect(window.matchMedia).toHaveBeenCalledWith('(display-mode: standalone)')
  })

  it('detects an iOS home-screen app', () => {
    window.matchMedia = vi.fn(() => ({ matches: false }))
    navigator.standalone = true
    expect(isStandalone()).toBe(true)
  })

  it('is false in a browser tab', () => {
    window.matchMedia = vi.fn(() => ({ matches: false }))
    expect(isStandalone()).toBe(false)
  })
})

describe('PullToRefresh', () => {
  afterEach(() => {
    cleanup()
    window.scrollY = 0
  })

  it('stays out of browser tabs, which have their own reload', () => {
    const onRefresh = vi.fn()
    render(<PullToRefresh onRefresh={onRefresh} enabled={false} />)
    touch('touchstart', 0)
    touch('touchmove', PAST)
    touch('touchend')
    expect(onRefresh).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('refreshes after a pull past the threshold', () => {
    const onRefresh = vi.fn()
    render(<PullToRefresh onRefresh={onRefresh} enabled />)
    touch('touchstart', 0)
    touch('touchmove', 40)
    expect(screen.getByRole('status').getAttribute('aria-label')).toBe('Pull to refresh')
    touch('touchmove', PAST)
    expect(screen.getByRole('status').getAttribute('aria-label')).toBe('Release to refresh')
    touch('touchend')
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').getAttribute('aria-label')).toBe('Refreshing')
  })

  it('springs back from a short pull', () => {
    const onRefresh = vi.fn()
    render(<PullToRefresh onRefresh={onRefresh} enabled />)
    touch('touchstart', 0)
    touch('touchmove', 40)
    touch('touchend')
    expect(onRefresh).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('ignores pulls that start below the top of the page', () => {
    const onRefresh = vi.fn()
    window.scrollY = 200
    render(<PullToRefresh onRefresh={onRefresh} enabled />)
    touch('touchstart', 0)
    touch('touchmove', PAST)
    touch('touchend')
    expect(onRefresh).not.toHaveBeenCalled()
  })

  it('ignores upward swipes and multi-finger gestures', () => {
    const onRefresh = vi.fn()
    render(<PullToRefresh onRefresh={onRefresh} enabled />)
    touch('touchstart', 300)
    touch('touchmove', 0)
    touch('touchend')
    const pinch = new Event('touchstart')
    pinch.touches = [{ clientY: 0 }, { clientY: 50 }]
    act(() => window.dispatchEvent(pinch))
    touch('touchmove', PAST)
    touch('touchcancel')
    expect(onRefresh).not.toHaveBeenCalled()
  })
})
