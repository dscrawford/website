import { describe, it, expect } from 'vitest'
import { replayReducer, initialReplay } from '../replayState.js'

const run = (state, ...actions) => actions.reduce(replayReducer, state)

describe('replayReducer', () => {
  it('opens paused on the final play', () => {
    expect(initialReplay(10)).toMatchObject({ index: 9, count: 10, playing: false, speed: 1 })
    expect(initialReplay(0).index).toBe(0)
  })

  it('restarts from the first play when played at the end', () => {
    const s = run(initialReplay(5), { type: 'toggle' })
    expect(s).toMatchObject({ index: 0, playing: true })
    expect(run(s, { type: 'toggle' }).playing).toBe(false)
    expect(run(initialReplay(0), { type: 'toggle' }).playing).toBe(false)
  })

  it('marks the moment a play scores, forgetting it on the next play', () => {
    const s = run(initialReplay(5), { type: 'toggle' }, { type: 'land' })
    expect(s.landed).toBe(true)
    expect(run(s, { type: 'advance' }).landed).toBe(false)
    expect(run(s, { type: 'seek', index: 3 }).landed).toBe(false)
  })

  it('resumes mid-game from the current play', () => {
    const s = run(initialReplay(5), { type: 'seek', index: 2 }, { type: 'toggle' })
    expect(s).toMatchObject({ index: 2, playing: true })
  })

  it('advances while playing and stops at the last play', () => {
    let s = run(initialReplay(3), { type: 'toggle' }, { type: 'advance' })
    expect(s).toMatchObject({ index: 1, playing: true })
    s = run(s, { type: 'advance' }, { type: 'advance' })
    expect(s).toMatchObject({ index: 2, playing: false })
  })

  it('steps and seeks within bounds, bumping seekedAt so the play restarts', () => {
    const s0 = initialReplay(4)
    const s1 = run(s0, { type: 'next' })
    expect(s1.index).toBe(3)
    expect(s1.seekedAt).toBe(s0.seekedAt + 1)
    expect(run(s0, { type: 'seek', index: 0 }, { type: 'prev' }).index).toBe(0)
    expect(run(s0, { type: 'seek', index: 99 }).index).toBe(3)
    expect(run(s0, { type: 'prev' }).index).toBe(2)
  })

  it('follows new live plays only when parked on the latest one', () => {
    expect(run(initialReplay(3), { type: 'resize', count: 5 }).index).toBe(4)
    expect(run(initialReplay(3), { type: 'seek', index: 1 }, { type: 'resize', count: 5 }).index).toBe(1)
    const playing = run(initialReplay(3), { type: 'toggle' }, { type: 'advance' }, { type: 'advance' })
    expect(run(playing, { type: 'resize', count: 5 })).toMatchObject({ index: 2, count: 5 })
    expect(run(initialReplay(5), { type: 'resize', count: 0 }).index).toBe(0)
  })

  it('only accepts listed speeds, and pauses and resets', () => {
    expect(run(initialReplay(3), { type: 'speed', speed: 4 }).speed).toBe(4)
    expect(run(initialReplay(3), { type: 'speed', speed: 3 }).speed).toBe(1)
    expect(run(initialReplay(3), { type: 'toggle' }, { type: 'pause' }).playing).toBe(false)
    const s = initialReplay(3)
    expect(replayReducer(s, { type: 'nope' })).toBe(s)
  })
})
