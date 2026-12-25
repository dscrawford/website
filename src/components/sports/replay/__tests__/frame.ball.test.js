import { describe, it, expect } from 'vitest'
import { frameAt, handoffFrame, handoffDuration, playDuration, playEnd, handsSpot, DRIBBLE_MS, PASS, REBOUND } from '../frame.js'
import { SPORTS, hoopFor } from '../surfaces.js'

// The basketball is simulated: every frame has one, carried from the
// holder's hands or flying on its own

const bb = (over) => ({ id: '1', side: 'home', text: '', scoring: null, spot: { x: 0.75, y: 0.4 }, ...over })
const RIM = SPORTS.basketball.hoop.rimLift
const KINDS = [
  bb({ kind: 'three', made: true, scoring: { points: 3 } }),
  bb({ kind: 'jumper', made: false }),
  bb({ kind: 'layup', made: false, blocked: true }),
  bb({ kind: 'layup', made: true, assisted: true, scoring: { points: 2 }, player: { name: 'A', jersey: '11' }, assister: { name: 'B', jersey: '3' } }),
  bb({ kind: 'dunk', made: true, scoring: { points: 2 } }),
  bb({ kind: 'dunk', made: false }),
  bb({ kind: 'free-throw', made: true, scoring: { points: 1 }, spot: { x: 0.8, y: 0.5 } }),
  bb({ kind: 'free-throw', made: false, spot: { x: 0.8, y: 0.5 } }),
  bb({ kind: 'rebound', offensive: true, spot: { x: 0.86, y: 0.45 } }),
  bb({ kind: 'rebound', side: 'away', spot: { x: 0.86, y: 0.55 } }),
  bb({ kind: 'turnover' }),
  bb({ kind: 'foul', side: 'away' }),
  bb({ kind: 'other' }),
  bb({ kind: 'end-period' }),
]
const samples = (n) => Array.from({ length: n + 1 }, (_, i) => i / n)
const carrierOf = (f) => f.players.find((p) => p.role === f.carrier)
const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.lift - b.lift)

describe('basketball: the ball is always on the court', () => {
  it('has a ball on every frame of every kind', () => {
    for (const play of KINDS) {
      for (const t of samples(100)) {
        const { ball } = frameAt('basketball', play, t)
        expect(ball, `${play.kind} at ${t}`).toBeTruthy()
        for (const v of [ball.x, ball.y]) {
          expect(v).toBeGreaterThan(0)
          expect(v).toBeLessThan(1)
        }
        expect(ball.lift).toBeGreaterThanOrEqual(-1e-9)
      }
    }
  })

  it('never jumps, except with the hands it sits in when a pose changes', () => {
    for (const play of KINDS) {
      let last = frameAt('basketball', play, 0)
      for (const t of samples(400).slice(1)) {
        const f = frameAt('basketball', play, t)
        if (gap(last.ball, f.ball) > 0.03) {
          // the same player switched poses, carrying the ball from hip to overhead
          expect(f.carrier, `${play.kind} at ${t}`).toBeTruthy()
          expect(carrierOf(last)?.pose).not.toBe(carrierOf(f).pose)
        }
        last = f
      }
    }
  })

  it('sits in the hands of whoever stands holding it', () => {
    const ft = KINDS[6]
    const f = frameAt('basketball', ft, 0.2)
    expect(f.carrier).toBe('actor')
    expect(f.actor.pose).toBe('ready')
    expect(f.ball).toEqual(handsSpot(f.actor))
    expect(f.ball.lift).toBeGreaterThan(0.05)
  })
})

describe('basketball: dribbling', () => {
  const three = KINDS[0]
  const lifts = (play, t0, t1, n = 400) => samples(n).map((k) => t0 + (t1 - t0) * k).map((t) => ({ t, f: frameAt('basketball', play, t) }))

  it('bounces between the low palm and the floor while the carrier moves', () => {
    const run = lifts(three, 0, 0.3)
    expect(run.every(({ f }) => f.actor.pose === 'dribble')).toBe(true)
    const hand = handsSpot(run[0].f.actor).lift
    expect(Math.min(...run.map(({ f }) => f.ball.lift))).toBeLessThan(0.002)
    expect(Math.max(...run.map(({ f }) => f.ball.lift))).toBeCloseTo(hand, 2)
    // the ball stays under the hand, never wandering off sideways
    for (const { f } of run) expect(f.ball.x).toBeCloseTo(handsSpot(f.actor).x, 6)
  })

  it('keeps a steady rhythm in real time, whatever the play length', () => {
    const floorTimes = (play) => {
      const ms = playDuration(play)
      const out = []
      // up to the gather before the shot
      const run = lifts(play, 0, 0.4 - 150 / ms, 2000)
      run.forEach(({ t, f }, i) => {
        const prev = run[i - 1]?.f.ball.lift ?? Infinity
        const next = run[i + 1]?.f.ball.lift ?? Infinity
        if (i > 0 && i < run.length - 1 && f.ball.lift <= prev && f.ball.lift < next) out.push(t * ms)
      })
      return out
    }
    for (const play of [three, KINDS[1]]) {
      const hits = floorTimes(play)
      expect(hits[0]).toBeCloseTo(DRIBBLE_MS / 2, -1)
      for (let i = 1; i < hits.length; i++) expect(hits[i] - hits[i - 1]).toBeCloseTo(DRIBBLE_MS, -1)
    }
  })

  it('bounces like a ball, quick off the floor and slow at the palm, not a sine', () => {
    const ms = playDuration(three)
    const at = (frac) => frameAt('basketball', three, (DRIBBLE_MS * frac) / ms)
    const hand = handsSpot(at(0).actor).lift
    expect(at(0).ball.lift).toBeCloseTo(hand)
    expect(at(0.5).ball.lift).toBeCloseTo(0, 3)
    // a quarter of the way down a sine would be at half height; a bounce is still high
    expect(at(0.25).ball.lift / hand).toBeGreaterThan(0.7)
  })

  it('gathers the ball into the hands before the shot instead of snapping from the floor', () => {
    const before = frameAt('basketball', KINDS[1], 0.399)
    expect(before.ball.lift).toBeCloseTo(handsSpot(before.actor).lift, 2)
  })
})

describe('basketball: shots and dunks carry the ball', () => {
  it('releases a jumper from the hands overhead', () => {
    const jumper = KINDS[1]
    const set = frameAt('basketball', jumper, 0.41)
    expect(set.actor.pose).toBe('shoot')
    expect(set.ball).toEqual(handsSpot(set.actor))
    const away = frameAt('basketball', jumper, 0.421)
    expect(gap(away.ball, set.ball)).toBeLessThan(0.01)
    expect(away.carrier).toBeNull()
  })

  it('takes the ball up with the dunker and lets it go at the rim', () => {
    const dunk = KINDS[4]
    const rise = frameAt('basketball', dunk, 0.5)
    expect(rise.ball).toEqual(handsSpot(rise.actor))
    expect(rise.ball.lift).toBeGreaterThan(rise.actor.lift)
    const slam = frameAt('basketball', dunk, 0.555)
    expect(slam.ball.lift).toBeCloseTo(RIM, 1)
  })

  it('leaves a made shot on the floor under the rim at the end', () => {
    const end = frameAt('basketball', KINDS[0], 1)
    expect(end.ball.lift).toBeCloseTo(0)
    expect(Math.abs(end.ball.x - hoopFor('home').x)).toBeLessThan(0.05)
  })
})

describe('basketball: the assist', () => {
  const layup = KINDS[3]
  const at = (t) => frameAt('basketball', layup, t)
  const passer = (f) => f.players.find((p) => p.role === f.passer)

  it("puts the assister's number on the passer and the scorer's on the shooter", () => {
    const f = at(0.1)
    expect(f.passer).toBeTruthy()
    expect(passer(f).jersey).toBe('3')
    expect(f.actor.jersey).toBe('11')
    // an unnamed passer still passes, without a number
    const plain = frameAt('basketball', { ...layup, assister: null }, 0.1)
    expect(plain.players.find((p) => p.role === plain.passer).jersey).toBeUndefined()
  })

  it('throws a chest pass from the passer, in the pass pose, to the running shooter', () => {
    const hold = at(PASS[0] - 0.08)
    expect(hold.carrier).toBe(hold.passer)
    expect(hold.actor.pose).toBe('run')
    const release = at(PASS[0])
    expect(passer(release).pose).toBe('pass')
    expect(gap(release.ball, handsSpot({ ...passer(release), size: 1 }))).toBeLessThan(0.005)
    const mid = at((PASS[0] + PASS[1]) / 2)
    expect(mid.carrier).toBeNull()
    // flat: a chest pass, not a lob
    expect(mid.ball.lift).toBeLessThan(0.12)
    const catchF = at(PASS[1])
    expect(catchF.carrier).toBe('actor')
    expect(gap(catchF.ball, handsSpot(catchF.actor))).toBeLessThan(0.005)
    expect(catchF.actor.pose).toBe('dribble')
  })
})

describe('basketball: rebounds', () => {
  const oboard = KINDS[8]
  const dboard = KINDS[9]
  const at = (play, t) => frameAt('basketball', play, t)

  it('shows the miss clanking off the rim, and the hoop reacts', () => {
    const clank = at(oboard, REBOUND.clank)
    expect(clank.ball.lift).toBeCloseTo(RIM, 1)
    expect(clank.carrier).toBeNull()
    const shakes = samples(20).map((k) => at(oboard, REBOUND.clank + 0.1 * k).hoop.shake)
    expect(shakes.some((s) => s !== 0)).toBe(true)
    expect(at(oboard, 0).hoop).toMatchObject({ side: 'right', shake: 0 })
  })

  it('bounces once on the floor before anyone has it', () => {
    const loose = samples(200).map((k) => REBOUND.clank + (REBOUND.grab - REBOUND.clank) * k).map((t) => at(oboard, t))
    const lows = loose.filter((f, i) => i > 0 && i < loose.length - 1 && f.ball.lift < loose[i - 1].ball.lift && f.ball.lift <= loose[i + 1].ball.lift)
    expect(lows).toHaveLength(1)
    expect(lows[0].ball.lift).toBeLessThan(0.005)
    expect(loose.slice(0, -1).every((f) => f.carrier === null)).toBe(true)
  })

  it('runs the rebounder in, leaps and grabs it at the top of the jump', () => {
    const start = at(oboard, 0)
    const run = at(oboard, (REBOUND.grab + 0.1) / 2)
    expect(run.actor.pose).toBe('run')
    expect(Math.abs(run.actor.x - oboard.spot.x)).toBeLessThan(Math.abs(start.actor.x - oboard.spot.x))
    const grab = at(oboard, REBOUND.grab)
    expect(grab.actor.pose).toBe('rebound')
    const jumps = samples(40).map((k) => at(oboard, REBOUND.grab - 0.1 + 0.2 * k).actor.lift)
    expect(grab.actor.lift).toBeCloseTo(Math.max(...jumps), 3)
    expect(grab.actor.lift).toBeGreaterThan(0.02)
    expect(gap(grab.ball, handsSpot(grab.actor))).toBeLessThan(0.005)
    expect(grab.carrier).toBe('actor')
    expect(grab.popup.text).toBe('REBOUND')
  })

  it('lands and holds an offensive board, and dribbles a defensive one out', () => {
    const o = at(oboard, 1)
    expect(o.actor).toMatchObject({ pose: 'ready', lift: 0 })
    expect(o.ball).toEqual(handsSpot(o.actor))
    const late = at(dboard, 0.9)
    expect(late.actor.pose).toBe('dribble')
    expect(late.carrier).toBe('actor')
    // away from the rim it came off
    expect(at(dboard, 1).actor.x).toBeLessThan(dboard.spot.x)
  })
})

describe('basketball: a rebound after a miss', () => {
  const miss = KINDS[1]
  const blocked = KINDS[2]
  const ftMiss = KINDS[7]
  const after = (board, from) => ({ ...board, afterMiss: from.blocked ? 'block' : 'rim' })
  const pairs = [
    [after(KINDS[8], miss), miss],
    [after(KINDS[9], miss), miss],
    [after(KINDS[8], blocked), blocked],
    [after(KINDS[9], ftMiss), ftMiss],
  ]
  const boards = pairs.map(([board]) => board)
  const at = (play, t) => frameAt('basketball', play, t)

  it('starts from the loose ball where the miss left it', () => {
    for (const [board, from] of pairs) {
      expect(gap(at(board, 0).ball, at(from, 1).ball), from.kind).toBeLessThan(0.005)
      expect(at(board, 0).carrier).toBeNull()
    }
  })

  it('does not show the miss again: no clank, the ball stays low until the leap', () => {
    for (const board of boards) {
      const grab = at(board, REBOUND.grab)
      for (const t of samples(200).map((k) => k * REBOUND.grab)) {
        const f = at(board, t)
        expect(f.ball.lift, `t=${t}`).toBeLessThanOrEqual(grab.ball.lift + 1e-9)
        expect(f.hoop.shake).toBe(0)
        expect(f.hoop.stretch).toBe(0)
      }
      // still rolling while the rebounder runs in
      expect(gap(at(board, 0).ball, at(board, REBOUND.floor).ball)).toBeGreaterThan(0.01)
    }
  })

  it('leaps in the rebound pose and grabs it, then lands as before', () => {
    const [oboard, dboard] = boards
    const grab = at(oboard, REBOUND.grab)
    expect(grab.actor.pose).toBe('rebound')
    expect(grab.carrier).toBe('actor')
    expect(gap(grab.ball, handsSpot(grab.actor))).toBeLessThan(0.005)
    expect(at(oboard, 1).actor).toMatchObject({ pose: 'ready', lift: 0 })
    expect(at(dboard, 0.9).actor.pose).toBe('dribble')
  })

  it('never jumps along the way', () => {
    for (const board of boards) {
      let last = at(board, 0)
      for (const t of samples(400).slice(1)) {
        const f = at(board, t)
        if (gap(last.ball, f.ball) > 0.03) expect(carrierOf(last)?.pose).not.toBe(carrierOf(f).pose)
        last = f
      }
    }
  })

  it('keeps the ball on the floor through the hand-off from the miss', () => {
    for (const [board, from] of pairs) {
      const f = at(from, 1)
      const end = { players: f.players, ball: f.ball }
      for (const k of samples(100)) expect(handoffFrame('basketball', end, board, k).ball.lift, `${from.kind} k=${k}`).toBeLessThan(0.01)
    }
  })
})

describe('basketball: the rebound popup', () => {
  it('sits beside the leaping rebounder, not across them', () => {
    for (const board of [KINDS[8], KINDS[9], { ...KINDS[8], afterMiss: 'rim' }]) {
      const f = frameAt('basketball', board, REBOUND.grab)
      expect(f.popup.text).toBe('REBOUND')
      expect(Math.abs(f.popup.x - f.actor.x)).toBeGreaterThan(0.08)
      // toward mid-court, where there is room for it
      expect(Math.abs(f.popup.x - 0.5)).toBeLessThan(Math.abs(f.actor.x - 0.5))
    }
  })
})

describe('basketball: turnovers and fouls', () => {
  it('knocks the ball loose to a defender, who takes it the other way', () => {
    const to = KINDS[10]
    expect(frameAt('basketball', to, 0.2).carrier).toBe('actor')
    const end = frameAt('basketball', to, 1)
    expect(carrierOf(end).side).toBe('away')
    expect(carrierOf(end).pose).toBe('dribble')
  })

  it('leaves the ball with the fouled player', () => {
    const f = frameAt('basketball', KINDS[11], 0.6)
    expect(carrierOf(f).side).toBe('home')
    expect(f.ball).toEqual(handsSpot(carrierOf(f)))
  })
})

describe('basketball: off the ball', () => {
  it('runs, not stands, while moving without the ball', () => {
    const f = frameAt('basketball', KINDS[1], 0.4)
    const movers = f.players.filter((p) => p.role !== f.carrier && p.role !== 'actor' && p.pose === 'run')
    expect(movers.length).toBeGreaterThan(0)
    expect(f.players.filter((p) => p.pose === 'ready' && p.role !== f.carrier).length).toBeLessThan(f.players.length)
  })
})

describe('basketball: between plays', () => {
  const ended = (play) => {
    const f = frameAt('basketball', play, 1)
    return { players: f.players, ball: f.ball }
  }
  const made = KINDS[0]
  const back = bb({ kind: 'jumper', side: 'away', spot: { x: 0.25, y: 0.4 }, made: false })

  it('picks the ball up from where it lay and dribbles it to the next play', () => {
    const from = ended(made)
    const at = (k) => handoffFrame('basketball', from, back, k)
    expect(at(0).ball).toEqual(from.ball)
    const next = frameAt('basketball', back, 0)
    expect(gap(at(1).ball, next.ball)).toBeLessThan(1e-9)
    let last = at(0)
    for (const k of samples(300).slice(1)) {
      const f = at(k)
      expect(gap(f.ball, last.ball), `k=${k}`).toBeLessThan(0.03)
      last = f
    }
    const mid = at(0.7)
    expect(carrierOf(mid).pose).toBe('dribble')
    expect(mid.players.filter((p) => p.role !== mid.carrier && p.pose !== 'run' && p.pose !== next.players.find((q) => q.role === p.role).pose)).toEqual([])
    expect(mid.players.some((p) => p.pose === 'run')).toBe(true)
  })

  it('flies a loose ball to where the next play picks it up', () => {
    const from = ended(KINDS[1])
    const board = KINDS[9]
    const next = frameAt('basketball', board, 0)
    expect(next.carrier).toBeNull()
    const end = handoffFrame('basketball', from, board, 1)
    expect(gap(end.ball, next.ball)).toBeLessThan(1e-9)
  })

  it('still moves the ball over when nobody has to move', () => {
    const ft = KINDS[6]
    const from = ended(ft)
    expect(handoffDuration('basketball', { players: from.players }, ft)).toBe(0)
    expect(handoffDuration('basketball', from, ft)).toBeGreaterThan(0)
  })
})

describe('basketball: a miss runs straight into the rebound', () => {
  const misses = KINDS.filter((p) => p.kind !== 'rebound' && p.made === false)

  it('ends a missed shot once the ball is on the floor, with the call still up', () => {
    for (const play of misses) {
      const end = playEnd('basketball', play)
      expect(end, play.kind).toBeLessThan(0.85)
      const at = frameAt('basketball', play, end)
      expect(at.ball).toEqual(frameAt('basketball', play, 1).ball)
      expect(at.ball.lift).toBeCloseTo(0, 6)
      expect(at.popup?.text).toMatch(/MISS|BLOCKED/)
    }
  })

  it('plays everything else to the end', () => {
    for (const play of KINDS.filter((p) => !misses.includes(p))) expect(playEnd('basketball', play), play.kind).toBe(1)
    expect(playEnd('basketball', null)).toBe(1)
  })

  it('has the rebounder already chasing a loose ball as the play starts', () => {
    const board = { ...KINDS[9], afterMiss: 'rim' }
    const start = frameAt('basketball', board, 0).actor
    const soon = frameAt('basketball', board, 0.08).actor
    expect(soon.pose).toBe('run')
    expect(Math.hypot(soon.x - start.x, soon.y - start.y)).toBeGreaterThan(0.002)
    // with no miss before it, he waits for the clank as before
    expect(frameAt('basketball', KINDS[9], 0.08).actor.pose).toBe('ready')
  })
})
