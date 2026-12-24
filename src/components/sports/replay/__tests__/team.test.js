import { describe, it, expect } from 'vitest'
import { frameAt, SCORE_AT } from '../frame.js'
import { holderAt, holdWeight, SMALL, basketballCast, playHoop } from '../team.js'
import { yardToX, hoopFor } from '../surfaces.js'

const fb = (over) => ({ id: '1', side: 'home', text: '', scoring: null, lane: 0.5, ...over })
const bb = (over) => ({ id: '1', side: 'home', text: '', scoring: null, spot: { x: 0.7, y: 0.4 }, ...over })
const big = (frame) => frame.players.filter((p) => p.size === 1)
const count = (players, side) => players.filter((p) => p.side === side).length

describe('who has the ball', () => {
  const holders = [['qb', 0], ['wr1', 0.5]]

  it('passes it along the holders in order', () => {
    expect(holderAt(holders, 0.2)).toBe('qb')
    expect(holderAt(holders, 0.5)).toBe('wr1')
    expect(holderAt([['actor', 0.3]], 0.1)).toBeNull()
  })

  it('swaps sizes smoothly at the catch', () => {
    expect(holdWeight(holders, 'qb', 0.4)).toBe(1)
    expect(holdWeight(holders, 'wr1', 0.4)).toBe(0)
    const mid = holdWeight(holders, 'wr1', 0.53)
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1)
    expect(holdWeight(holders, 'qb', 0.53)).toBeCloseTo(1 - mid)
    expect(holdWeight(holders, 'wr1', 0.7)).toBe(1)
    expect(holdWeight(holders, 'qb', 0.7)).toBe(0)
    expect(holdWeight(holders, 'rb', 0.7)).toBe(0)
  })

  it('spreads the swap over a throw when the holder says when it started', () => {
    const thrown = [['qb', 0], ['wr1', 0.5, 0.2]]
    expect(holdWeight(thrown, 'wr1', 0.2)).toBe(0)
    expect(holdWeight(thrown, 'qb', 0.2)).toBe(1)
    expect(holdWeight(thrown, 'wr1', 0.35)).toBeCloseTo(0.5)
    expect(holdWeight(thrown, 'qb', 0.35)).toBeCloseTo(0.5)
    expect(holdWeight(thrown, 'wr1', 0.5)).toBe(1)
    expect(holdWeight(thrown, 'qb', 0.5)).toBe(0)
  })
})

describe('football teams', () => {
  it('lines up eleven a side, offense in its kit behind the ball', () => {
    const f = frameAt('football', fb({ kind: 'run', start: 30, end: 34 }), 0)
    expect(count(f.players, 'home')).toBe(11)
    expect(count(f.players, 'away')).toBe(11)
    const line = yardToX(30)
    expect(f.players.filter((p) => p.side === 'home').every((p) => p.x < line)).toBe(true)
    expect(f.players.filter((p) => p.side === 'away').every((p) => p.x > line)).toBe(true)
    expect(f.players.filter((p) => p.side === 'away').every((p) => p.flip)).toBe(true)
  })

  it('draws the QB big until the catch, then the receiver', () => {
    const play = fb({ kind: 'pass', start: 20, end: 35 })
    const set = frameAt('football', play, 0.15)
    expect(big(set).map((p) => p.role)).toEqual(['qb'])
    expect(set.players.filter((p) => p.size === SMALL.football)).toHaveLength(21)
    const caught = frameAt('football', play, 0.8)
    expect(big(caught)).toEqual([caught.actor])
    expect(caught.actor.role).toMatch(/^wr/)
    expect(caught.actor.x).toBeCloseTo(yardToX(35))
  })

  it('shrinks the QB and grows the receiver while the pass is in the air', () => {
    const play = fb({ kind: 'pass', start: 20, end: 35 })
    const size = (t, role) => frameAt('football', play, t).players.find((p) => p.role === role).size
    const receiver = frameAt('football', play, 0.8).actor.role
    for (const t of [0.25, 0.35, 0.45]) {
      expect(size(t, 'qb')).toBeLessThan(1)
      expect(size(t, receiver)).toBeGreaterThan(SMALL.football)
    }
    expect(size(0.25, receiver)).toBeLessThan(size(0.45, receiver))
    expect(size(0.25, 'qb')).toBeGreaterThan(size(0.45, 'qb'))
    expect(size(0.55, receiver)).toBe(1)
  })

  it('grows the intended receiver on an incompletion', () => {
    const play = fb({ kind: 'incomplete', start: 20, end: 35 })
    const end = frameAt('football', play, 1)
    expect(big(end)).toHaveLength(1)
    expect(big(end)[0].role).toMatch(/^wr/)
    const mid = frameAt('football', play, 0.4).players.find((p) => p.role === big(end)[0].role)
    expect(mid.size).toBeGreaterThan(SMALL.football)
    expect(mid.size).toBeLessThan(1)
  })

  it('grows the defender as the ball flies to him on an interception', () => {
    const play = fb({ kind: 'interception', start: 20, end: 45 })
    const picker = frameAt('football', play, 1).actor.role
    const mid = frameAt('football', play, 0.4).players.find((p) => p.role === picker)
    expect(mid.size).toBeGreaterThan(SMALL.football)
    expect(mid.size).toBeLessThan(1)
  })

  it('hands an interception to the defender who catches it', () => {
    const pick = frameAt('football', fb({ kind: 'interception', start: 20, end: 45 }), 1)
    expect(pick.actor).toMatchObject({ side: 'away', size: 1 })
    expect(pick.actor.role).toMatch(/^cb/)
  })

  it('gives a fumble to the defender who recovers it', () => {
    expect(frameAt('football', fb({ kind: 'fumble', start: 20, end: 24 }), 1).actor).toMatchObject({ role: 'mlb', side: 'away' })
  })

  it('closes the defense in on the ball during a live play', () => {
    const play = fb({ kind: 'run', start: 30, end: 42 })
    const gap = (t) => {
      const f = frameAt('football', play, t)
      const d = f.players.filter((p) => p.side === 'away')
      return d.reduce((sum, p) => sum + Math.hypot(p.x - f.actor.x, p.y - f.actor.y), 0)
    }
    expect(gap(0.9)).toBeLessThan(gap(0.3))
    expect(frameAt('football', play, 0.6).players.find((p) => p.role === 'mlb').pose).toBe('run')
  })

  it('stands everyone still on dead-ball plays', () => {
    const f = (t) => frameAt('football', fb({ kind: 'timeout', start: 40 }), t).players
    expect(f(1)).toEqual(f(0))
  })

  it('sets up kicks with a returner deep and celebrates the scorer', () => {
    const punt = frameAt('football', fb({ kind: 'punt', start: 30, end: 75 }), 0.5)
    expect(punt.actor.role).toBe('p')
    expect(punt.players.find((p) => p.role === 'ret').x).toBeCloseTo(yardToX(75))
    const td = frameAt('football', fb({ kind: 'touchdown', via: 'pass', start: 80, end: 105, scoring: { points: 6 } }), SCORE_AT + 0.1)
    expect(td.actor).toMatchObject({ pose: 'celebrate', size: 1 })
    expect(td.actor.role).toMatch(/^wr/)
  })

  it('keeps everyone on the field', () => {
    for (const lane of [0.38, 0.62]) {
      const f = frameAt('football', fb({ kind: 'run', start: 30, end: 34, lane }), 0)
      expect(f.players.every((p) => p.y >= 0.13 && p.y <= 0.95)).toBe(true)
    }
  })
})

describe('basketball teams', () => {
  it('plays five on five at the shooting rim, the shooter in a slot', () => {
    const f = frameAt('basketball', bb({ kind: 'jumper', made: true }), 0.5)
    expect(count(f.players, 'home')).toBe(5)
    expect(count(f.players, 'away')).toBe(5)
    expect(f.players.filter((p) => p.role === 'actor')).toHaveLength(1)
    expect(f.actor.size).toBe(1)
    expect(f.players.filter((p) => p !== f.actor).every((p) => p.size === SMALL.basketball)).toBe(true)
  })

  it('animates an assist: passer big, the pass, then the shooter', () => {
    const play = bb({ kind: 'layup', made: true, assisted: true, scoring: { points: 2 }, spot: { x: 0.88, y: 0.55 } })
    const start = frameAt('basketball', play, 0.05)
    expect(big(start).map((p) => p.role)).toEqual(['pg'])
    expect(start.actor.size).toBe(SMALL.basketball)
    // off the ball, setting off for the spot
    expect(start.actor.pose).toBe('run')
    const inAir = frameAt('basketball', play, 0.26)
    expect(inAir.ball).not.toBeNull()
    expect(inAir.ball.lift).toBeGreaterThan(0.1)
    // the size swap rides the pass rather than snapping at the catch
    const passer = inAir.players.find((p) => p.role === 'pg')
    expect(passer.size).toBeLessThan(1)
    expect(passer.size).toBeGreaterThan(SMALL.basketball)
    expect(inAir.actor.size).toBeGreaterThan(SMALL.basketball)
    expect(inAir.actor.size).toBeLessThan(1)
    const shot = frameAt('basketball', play, 0.5)
    expect(big(shot)).toEqual([shot.actor])
  })

  it('skips the pass when nobody assisted', () => {
    const f = frameAt('basketball', bb({ kind: 'layup', made: true }), 0.05)
    expect(big(f)).toEqual([f.actor])
    expect(f.actor.pose).toBe('dribble')
  })

  it('grows the rebounder once the ball comes off the rim to them', () => {
    const play = bb({ kind: 'rebound', side: 'away', spot: { x: 0.85, y: 0.45 } })
    const loose = frameAt('basketball', play, 0.15)
    expect(big(loose)).toEqual([])
    expect(loose.ball).not.toBeNull()
    const got = frameAt('basketball', play, 0.6)
    expect(got.actor).toMatchObject({ side: 'away', size: 1 })
    expect(got.carrier).toBe('actor')
  })

  it('takes the rebound at the rim nearest the spot', () => {
    expect(playHoop(bb({ kind: 'rebound', spot: { x: 0.1, y: 0.5 } }), false)).toBe('left')
    expect(playHoop(bb({ kind: 'jumper', side: 'away' }), true)).toBe('left')
    expect(playHoop(bb({ kind: 'turnover', spot: undefined }), false)).toBe('right')
  })

  it('lines up the lane for a free throw and holds still', () => {
    const play = bb({ kind: 'free-throw', made: true, spot: { x: 0.75, y: 0.5 } })
    const { cast } = basketballCast(play, 'right', play.spot)
    expect(cast).toHaveLength(10)
    expect(count(cast, 'home')).toBe(5)
    const at = (t) => frameAt('basketball', play, t).players.filter((p) => p.role !== 'actor')
    expect(at(0.9)).toEqual(at(0.1))
  })

  it('sags the defense toward the ball', () => {
    const play = bb({ kind: 'turnover', spot: { x: 0.6, y: 0.3 } })
    const d = (t) => frameAt('basketball', play, t).players.find((p) => p.role === 'd-pg')
    const toBall = (p) => Math.hypot(p.x - 0.6, p.y - 0.3)
    expect(toBall(d(1))).toBeLessThan(toBall(d(0)))
    expect(hoopFor('home').x).toBeGreaterThan(0.5)
  })
})
