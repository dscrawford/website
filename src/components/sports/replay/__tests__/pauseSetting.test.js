import { describe, it, expect } from 'vitest'
import { readPause, clampPause, PAUSE_KEY, PAUSE_RANGE } from '../pauseSetting.js'
import { DEFAULT_PAUSE } from '../frame.js'

const store = (value) => ({ getItem: (k) => (k === PAUSE_KEY ? value : null) })

describe('pause setting', () => {
  it('reads a saved pause', () => {
    expect(readPause(store('1200'))).toBe(1200)
    expect(readPause(store('0'))).toBe(0)
  })

  it('falls back to the default when nothing usable is saved', () => {
    expect(readPause(store(null))).toBe(DEFAULT_PAUSE)
    expect(readPause(store(''))).toBe(DEFAULT_PAUSE)
    expect(readPause(store('soon'))).toBe(DEFAULT_PAUSE)
    expect(readPause(undefined)).toBe(DEFAULT_PAUSE)
    expect(readPause({ getItem: () => { throw new Error('blocked') } })).toBe(DEFAULT_PAUSE)
  })

  it('keeps a hand-edited value on the slider', () => {
    expect(readPause(store('99999'))).toBe(PAUSE_RANGE.max)
    expect(readPause(store('-5'))).toBe(PAUSE_RANGE.min)
    expect(clampPause(1234)).toBe(1200)
  })
})
