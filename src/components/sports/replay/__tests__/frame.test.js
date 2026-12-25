import { describe, it, expect } from 'vitest'
import { frameAt, playDuration, playEnd, playStop, scoreHold, handoffFrame, handoffDuration, SCORE_AT, DEFAULT_PAUSE } from '../frame.js'
import { yardToX, hoopFor, SPORTS } from '../surfaces.js'

const fb = (over) => ({ id: '1', period: 1, clock: '10:00', side: 'home', text: '', scoring: null, lane: 0.5, ...over })

describe('frameAt: football', () => {
  it('hands off from the QB to the back, who runs to the tackle', () => {
    const play = fb({ kind: 'run', start: 30, end: 42, down: 1, distance: 10 })
    const snap = frameAt('football', play, 0).actor
    expect(snap).toMatchObject({ role: 'qb', pose: 'ready', flip: false, size: 1 })
    expect(snap.x).toBeCloseTo(yardToX(25)) // shotgun, five yards back
    expect(frameAt('football', play, 0.5).actor.role).toBe('rb')
    expect(frameAt('football', play, 0.5).actor.pose).toBe('run')
    const mid = frameAt('football', play, 0.5).actor.x
    expect(mid).toBeGreaterThan(yardToX(30))
    expect(mid).toBeLessThan(yardToX(42))
    expect(frameAt('football', play, 1).actor.x).toBeCloseTo(yardToX(42))
  })

  it('trails a dotted progress line behind the ball on plays that gain yards', () => {
    const run = fb({ kind: 'run', start: 30, end: 42 })
    expect(frameAt('football', run, 0).trail).toEqual({ from: { x: yardToX(30), y: 0.5 }, to: { x: yardToX(30), y: 0.5 } })
    const mid = frameAt('football', run, 0.5)
    expect(mid.trail.to.x).toBeCloseTo(mid.actor.x)
    expect(frameAt('football', run, 1).trail.to.x).toBeCloseTo(yardToX(42))

    const pass = fb({ kind: 'pass', start: 20, end: 35 })
    const inFlight = frameAt('football', pass, 0.375)
    expect(inFlight.trail.to.x).toBeCloseTo(inFlight.ball.x)
    expect(frameAt('football', pass, 1).trail.to.x).toBeCloseTo(yardToX(35))

    const away = frameAt('football', fb({ side: 'away', kind: 'touchdown', via: 'run', start: 8, end: -5, scoring: { points: 6 } }), 1)
    expect(away.trail.from.x).toBeCloseTo(yardToX(8))
    expect(away.trail.to.x).toBeCloseTo(yardToX(-5))
  })

  it('leaves no trail when the play loses ground or goes nowhere', () => {
    expect(frameAt('football', fb({ kind: 'run', start: 30, end: 28 }), 1).trail).toBeNull()
    expect(frameAt('football', fb({ kind: 'sack', start: 30, end: 22 }), 1).trail).toBeNull()
    expect(frameAt('football', fb({ kind: 'incomplete', start: 30, end: 45 }), 1).trail).toBeNull()
    expect(frameAt('football', fb({ kind: 'punt', start: 30, end: 75 }), 1).trail).toBeNull()
    expect(frameAt('football', fb({ side: 'away', kind: 'run', start: 30, end: 34 }), 1).trail).toBeNull()
  })

  it('draws the line of scrimmage and the first-down line toward the attack', () => {
    const home = frameAt('football', fb({ kind: 'run', start: 30, end: 33, down: 2, distance: 7 }), 0)
    expect(home.markers).toEqual({ scrimmage: yardToX(30), firstDown: yardToX(37) })
    const away = frameAt('football', fb({ side: 'away', kind: 'run', start: 70, end: 66, down: 1, distance: 10 }), 0)
    expect(away.markers.firstDown).toBeCloseTo(yardToX(60))
    expect(away.actor.flip).toBe(true)
  })

  it('throws the ball in an arc, then shows the receiver at the catch', () => {
    const play = fb({ kind: 'pass', start: 20, end: 35 })
    expect(frameAt('football', play, 0.1).actor.pose).toBe('throw')
    const inFlight = frameAt('football', play, 0.375)
    expect(inFlight.ball.lift).toBeGreaterThan(0.1)
    const caught = frameAt('football', play, 0.8)
    expect(caught.actor).toMatchObject({ x: yardToX(35), pose: 'run' })
    expect(caught.ball).toBeNull()
  })

  it('marks incompletions, sacks, turnovers and flags with a popup', () => {
    expect(frameAt('football', fb({ kind: 'incomplete', start: 20, end: 35 }), 1).popup.text).toBe('INCOMPLETE')
    expect(frameAt('football', fb({ kind: 'sack', start: 20, end: 13 }), 1).popup.text).toBe('SACK!')
    const pick = frameAt('football', fb({ kind: 'interception', start: 20, end: 45 }), 1)
    expect(pick.popup).toMatchObject({ text: 'INTERCEPTED!', tone: 'alert' })
    expect(pick.actor.flip).toBe(true)
    expect(frameAt('football', fb({ kind: 'fumble', start: 20, end: 24 }), 1).popup.text).toBe('FUMBLE!')
    expect(frameAt('football', fb({ kind: 'penalty', start: 20, end: 15 }), 0.5).popup.tone).toBe('flag')
    expect(frameAt('football', fb({ kind: 'sack', start: 20, end: 13 }), 0.1).popup).toBeNull()
  })

  it('kicks punts and kickoffs high and long', () => {
    const punt = fb({ kind: 'punt', start: 30, end: 75 })
    expect(frameAt('football', punt, 0.1).actor.pose).toBe('ready')
    expect(frameAt('football', punt, 0.5)).toMatchObject({ actor: { pose: 'kick' } })
    expect(frameAt('football', punt, 0.5).ball.lift).toBeGreaterThan(0.3)
    const kickoff = fb({ kind: 'kickoff', start: 35, end: 75 })
    expect(frameAt('football', kickoff, 0.84).ball.x).toBeCloseTo(yardToX(75), 1)
    // the returner has it once it comes down
    const caught = frameAt('football', kickoff, 1)
    expect(caught.ball).toBeNull()
    expect(caught.actor).toMatchObject({ role: 'ret', side: 'away', size: 1 })
    expect(caught.actor.x).toBeCloseTo(yardToX(75))
  })

  it('celebrates a touchdown in the end zone with a scoring banner', () => {
    const td = fb({ kind: 'touchdown', via: 'run', start: 85, end: 105, scoring: { points: 6 }, player: { name: 'KC RB' } })
    expect(frameAt('football', td, 0.3).banner).toBeNull()
    const end = frameAt('football', td, 1)
    expect(end.actor.pose).toBe('celebrate')
    expect(end.banner).toEqual({ title: 'TOUCHDOWN!', side: 'home', player: { name: 'KC RB' }, points: 6, score: { home: 0, away: 0 } })
    expect(frameAt('football', { ...td, via: 'pass' }, 0.1).actor.pose).toBe('throw')
  })

  it('celebrates an interception like a score: the defender, his banner, the score as it stands', () => {
    const pick = fb({ kind: 'interception', start: 20, end: 45, player: { name: 'Kyle Hamilton' }, homeScore: 10, awayScore: 3 })
    expect(frameAt('football', pick, SCORE_AT - 0.01).banner).toBeNull()
    const end = frameAt('football', pick, 1)
    expect(end.actor).toMatchObject({ side: 'away', pose: 'celebrate', flip: true })
    expect(end.actor.role).toMatch(/^cb/)
    expect(end.banner).toEqual({ title: 'INTERCEPTION!', side: 'away', player: { name: 'Kyle Hamilton' }, points: null, score: { home: 10, away: 3 } })
  })

  it('calls a scoring interception a pick six, the points going to the defense', () => {
    const six = fb({ kind: 'interception', start: 20, end: -5, scorer: 'away', scoring: { points: 6 }, homeScore: 10, awayScore: 9 })
    expect(frameAt('football', six, 1).banner).toMatchObject({ title: 'PICK SIX!', side: 'away', points: 6, score: { home: 10, away: 9 } })
    expect(frameAt('football', six, 1).actor.pose).toBe('celebrate')
  })

  it('picks the pass off downfield, then runs it back the other way', () => {
    // home throws from its 20; the pick is ten yards past the line, run back to the 25
    const pick = fb({ kind: 'interception', start: 20, end: 25 })
    expect(frameAt('football', pick, 0.5).ball.x).toBeGreaterThan(yardToX(20))
    const caught = frameAt('football', pick, 0.55)
    expect(caught.actor).toMatchObject({ side: 'away', pose: 'run' })
    expect(caught.actor.x).toBeCloseTo(yardToX(30))
    expect(caught.popup).toBeNull()
    const back = frameAt('football', pick, 0.58)
    expect(back.actor.x).toBeLessThan(yardToX(30))
    expect(back.actor.x).toBeGreaterThan(yardToX(25))
    expect(back.actor).toMatchObject({ pose: 'run', flip: true })
    expect(frameAt('football', pick, 0.7).popup).toMatchObject({ text: 'INTERCEPTED!', x: yardToX(30) })
    expect(frameAt('football', pick, 1).actor).toMatchObject({ x: yardToX(25), pose: 'celebrate', flip: true })
    expect(frameAt('football', pick, 1).trail).toBeNull()
  })

  it('runs a pick six all the way back, in the end zone by SCORE_AT + 0.2', () => {
    const six = fb({ kind: 'interception', start: 20, end: -5, scorer: 'away', scoring: { points: 6 } })
    expect(frameAt('football', six, 0.55).actor.x).toBeCloseTo(yardToX(30))
    const mid = frameAt('football', six, SCORE_AT + 0.05)
    expect(mid.actor.pose).toBe('run')
    expect(mid.actor.x).toBeLessThan(yardToX(30))
    expect(mid.actor.x).toBeGreaterThan(yardToX(-5))
    // the banner lands on time even while the return is still on
    expect(mid.banner.title).toBe('PICK SIX!')
    const scored = frameAt('football', six, SCORE_AT + 0.2).actor
    expect(scored.x).toBeCloseTo(yardToX(-5))
    expect(scored.pose).toBe('celebrate')
    // the away offense throws the other way: picked off at its 30 and run into the right end zone
    const away = fb({ kind: 'interception', side: 'away', start: 40, end: 105, scorer: 'home', scoring: { points: 6 } })
    expect(frameAt('football', away, 0.55).actor.x).toBeCloseTo(yardToX(30))
    expect(frameAt('football', away, 0.6).actor).toMatchObject({ side: 'home', flip: false })
    expect(frameAt('football', away, 0.6).actor.x).toBeGreaterThan(yardToX(30))
  })

  it('catches at the end spot when the pick was past the ten, and keeps the catch on the field', () => {
    // run back to the 45, beyond ten yards past the line: no invented return
    const long = fb({ kind: 'interception', start: 20, end: 45 })
    expect(frameAt('football', long, 0.55).actor.x).toBeCloseTo(yardToX(45))
    expect(frameAt('football', long, SCORE_AT + 0.01).actor).toMatchObject({ x: yardToX(45), pose: 'celebrate' })
    // a short return is over quickly and celebrated from SCORE_AT
    const short = fb({ kind: 'interception', start: 20, end: 29 })
    expect(frameAt('football', short, SCORE_AT + 0.01).actor).toMatchObject({ x: yardToX(29), pose: 'celebrate' })
    // thrown from the opponent's 5, the catch stays out of the end zone
    const deep = frameAt('football', fb({ kind: 'interception', start: 95, end: -5, scoring: { points: 6 } }), 0.55)
    expect(deep.actor.x).toBeLessThan(yardToX(100))
    expect(deep.actor.x).toBeGreaterThan(yardToX(95))
  })

  it('splits field goals through the uprights, or wide when missed', () => {
    const fg = fb({ kind: 'field-goal', start: 75, end: 110, made: true, scoring: { points: 3 } })
    expect(frameAt('football', fg, 0.3).actor.pose).toBe('kick')
    expect(frameAt('football', fg, 0.3).actor.x).toBeCloseTo(yardToX(68))
    expect(frameAt('football', fg, 0.3).markers.scrimmage).toBeCloseTo(yardToX(75))
    const good = frameAt('football', fg, 1)
    expect(good.ball.x).toBeCloseTo(SPORTS.football.posts[1])
    expect(good.banner.title).toBe('FIELD GOAL!')
    expect(good.actor.pose).toBe('celebrate')
    const miss = frameAt('football', { ...fg, made: false, scoring: null }, 1)
    expect(miss.popup.text).toBe('NO GOOD')
    expect(miss.ball.y).toBeGreaterThan(0.5)
    expect(miss.banner).toBeNull()
    const away = frameAt('football', fb({ side: 'away', kind: 'extra-point', start: 15, end: -10, scoring: { points: 1 } }), 1)
    expect(away.ball.x).toBeCloseTo(SPORTS.football.posts[0])
    expect(away.banner.title).toBe('EXTRA POINT')
  })

  it('covers two-point tries, safeties and dead-ball plays', () => {
    const two = fb({ kind: 'two-point', via: 'pass', start: 98, end: 102, scoring: { points: 2 } })
    expect(frameAt('football', two, 1)).toMatchObject({ actor: { pose: 'celebrate' }, banner: { title: '2-PT CONVERSION' } })
    expect(frameAt('football', { ...two, via: 'run' }, 0.3).actor.pose).toBe('run')
    expect(frameAt('football', fb({ kind: 'safety', start: 3, end: -1, scoring: { points: 2 } }), 1).banner.title).toBe('SAFETY!')
    const timeout = frameAt('football', fb({ kind: 'end-period' }), 1)
    expect(timeout.actor.pose).toBe('ready')
    expect(timeout.markers).toEqual({})
  })
})

describe('frameAt: basketball', () => {
  const bb = (over) => ({ id: '1', period: 1, clock: '5:00', side: 'home', text: '', scoring: null, spot: { x: 0.7, y: 0.4 }, ...over })

  const rim = SPORTS.basketball.hoop.rimLift

  it('dribbles to the spot, shoots, and drops it through the attacking rim', () => {
    const three = bb({ kind: 'three', made: true, scoring: { points: 3 } })
    expect(frameAt('basketball', three, 0.1).actor.pose).toBe('dribble')
    expect(frameAt('basketball', three, 0.5).actor.pose).toBe('shoot')
    // the ball crosses the rim at the moment the score lands
    const through = frameAt('basketball', three, SCORE_AT)
    expect(through.ball.x).toBeCloseTo(hoopFor('home').x)
    expect(through.ball.lift).toBeLessThan(rim)
    expect(through.ball.lift).toBeGreaterThan(rim - SPORTS.basketball.hoop.netDepth - 0.02)
    const end = frameAt('basketball', three, 1)
    expect(end.ball.x).toBeCloseTo(hoopFor('home').x, 1)
    expect(end.ball.lift).toBeCloseTo(0)
    expect(end.actor.pose).toBe('celebrate')
    expect(end.banner.title).toBe('3-POINTER!')
  })

  it('arcs the shot above the rim before it drops', () => {
    const three = bb({ kind: 'three', made: true, scoring: { points: 3 } })
    const peak = Math.max(...[0.45, 0.5, 0.55].map((t) => frameAt('basketball', three, t).ball.lift))
    expect(peak).toBeGreaterThan(rim + 0.05)
  })

  it('swishes the net and nudges the board on a make', () => {
    const three = bb({ kind: 'three', made: true, scoring: { points: 3 } })
    const before = frameAt('basketball', three, 0.5).hoop
    expect(before).toMatchObject({ side: 'right', stretch: 0, sway: 0, shake: 0, dip: 0 })
    const swish = [0.6, 0.62, 0.64, 0.66, 0.7].map((t) => frameAt('basketball', three, t).hoop)
    expect(Math.max(...swish.map((h) => h.stretch))).toBeGreaterThan(0.4)
    expect(swish.some((h) => h.shake !== 0)).toBe(true)
    // it settles by the end of the play
    expect(Math.abs(frameAt('basketball', three, 1).hoop.stretch)).toBeLessThan(0.05)
  })

  it('rims out a miss: clank, bounce away, a small jiggle', () => {
    const jumper = bb({ kind: 'jumper', made: false })
    const clank = frameAt('basketball', jumper, 0.57)
    expect(clank.ball.lift).toBeCloseTo(rim, 1)
    const jiggle = Math.max(...[0.58, 0.6, 0.62].map((t) => Math.abs(frameAt('basketball', jumper, t).hoop.stretch)))
    expect(jiggle).toBeGreaterThan(0)
    expect(jiggle).toBeLessThan(0.4)
    const miss = frameAt('basketball', jumper, 1)
    expect(miss.popup.text).toBe('MISS')
    expect(miss.ball.x).not.toBeCloseTo(hoopFor('home').x)
    expect(miss.ball.lift).toBeCloseTo(0)
  })

  it('blocks never reach the rim, and free throws start set', () => {
    const blocked = bb({ kind: 'layup', made: false, blocked: true })
    expect(frameAt('basketball', blocked, 1).popup.text).toBe('BLOCKED!')
    expect([0.5, 0.6, 0.7].every((t) => frameAt('basketball', blocked, t).hoop.stretch === 0)).toBe(true)
    expect(frameAt('basketball', bb({ kind: 'free-throw', made: true, scoring: { points: 1 } }), 0.1).actor.pose).toBe('ready')
  })

  it('throws down a dunk, hangs on the bent rim, then drops', () => {
    const dunk = bb({ side: 'away', spot: { x: 0.1, y: 0.5 }, kind: 'dunk', made: true, scoring: { points: 2 } })
    const rise = frameAt('basketball', dunk, 0.5)
    expect(rise.actor).toMatchObject({ pose: 'dunk', flip: true })
    expect(rise.actor.lift).toBeGreaterThan(0)
    expect(rise.carrier).toBe('actor') // still in the dunker's hands
    const hang = frameAt('basketball', dunk, 0.7)
    expect(hang.actor.pose).toBe('celebrate')
    expect(hang.actor.lift).toBeGreaterThan(0)
    expect(hang.actor.x).toBeGreaterThan(hoopFor('away').x)
    expect(hang.hoop).toMatchObject({ side: 'left' })
    expect(hang.hoop.dip).toBeGreaterThan(0)
    expect(hang.ball.lift).toBeLessThan(rim)
    // the fists of the arms-up pose are at the rim, give or take the bend
    const { actorHeight, reach, sprite } = SPORTS.basketball
    const fists = hang.actor.lift + actorHeight * (1 - reach.celebrate / sprite.frameHeight)
    expect(Math.abs(fists - (rim - hang.hoop.dip))).toBeLessThan(0.02)
    // a dunk snaps the net and rattles the board harder than a jumper
    const peak = (play, key) => Math.max(...[0.58, 0.6, 0.62, 0.64].map((t) => Math.abs(frameAt('basketball', play, t).hoop[key])))
    const jumper = bb({ kind: 'jumper', made: true, scoring: { points: 2 } })
    expect(peak(dunk, 'stretch')).toBeGreaterThan(peak(jumper, 'stretch'))
    expect(peak(dunk, 'shake')).toBeGreaterThan(peak(jumper, 'shake'))
    const end = frameAt('basketball', dunk, 1)
    expect(end.actor.lift).toBeCloseTo(0)
    expect(end.banner.title).toBe('SLAM DUNK!')
  })

  it('rims out a missed dunk without the hang', () => {
    const dunk = bb({ kind: 'dunk', made: false })
    expect(frameAt('basketball', dunk, 0.7).actor.pose).toBe('dunk')
    expect(frameAt('basketball', dunk, 0.7).hoop.dip).toBe(0)
    expect(frameAt('basketball', dunk, 1).ball.x).not.toBeCloseTo(hoopFor('home').x)
  })

  it('leaves the hoop at rest for plays that never reach it', () => {
    expect(frameAt('basketball', bb({ kind: 'turnover' }), 0.6).hoop).toEqual({ side: 'right', stretch: 0, sway: 0, shake: 0, dip: 0 })
  })

  it('labels rebounds, turnovers and fouls', () => {
    expect(frameAt('basketball', bb({ kind: 'rebound' }), 0.6)).toMatchObject({ actor: { pose: 'rebound' }, popup: { text: 'REBOUND' } })
    expect(frameAt('basketball', bb({ kind: 'turnover' }), 1).popup.text).toBe('TURNOVER')
    expect(frameAt('basketball', bb({ kind: 'foul' }), 1).popup.tone).toBe('flag')
    expect(frameAt('basketball', bb({ kind: 'end-period' }), 1).popup).toBeNull()
  })
})

describe('frameAt: baseball', () => {
  const { bases } = SPORTS.baseball
  const at = (over) => ({ id: '1', period: 3, clock: 'Top 3', side: 'away', text: '', scoring: null, onBase: [false, false, false], ...over })

  it('pitches, swings and strikes out', () => {
    const k = at({ kind: 'strikeout' })
    expect(frameAt('baseball', k, 0.1).ball).not.toBeNull()
    expect(frameAt('baseball', k, 0.4).actor.pose).toBe('swing')
    expect(frameAt('baseball', k, 1)).toMatchObject({ actor: { pose: 'stance' }, popup: { text: 'K' } })
  })

  it('runs a double out to second base and lights up the bases after', () => {
    const play = at({ kind: 'double', hit: { x: 0.8, y: 0.3 }, fly: true, onBase: [false, true, false] })
    expect(frameAt('baseball', play, 0.3).actor.pose).toBe('swing')
    const end = frameAt('baseball', play, 1)
    expect(end.actor).toMatchObject({ x: bases[2].x, y: bases[2].y, pose: 'run' })
    expect(end.markers.onBase).toEqual([false, true, false])
    expect(end.popup.text).toBe('DOUBLE')
    const before = frameAt('baseball', play, 0.5, at({ onBase: [true, false, false] }))
    expect(before.markers.onBase).toEqual([true, false, false])
    expect(frameAt('baseball', play, 0.5).markers.onBase).toEqual([false, false, false])
  })

  it('circles the bases on a home run and celebrates at the plate', () => {
    const hr = at({ kind: 'home-run', hit: { x: 0.3, y: 0.05 }, fly: true, scoring: { points: 2 }, player: { name: 'CIN #4' } })
    const mid = frameAt('baseball', hr, 0.68)
    expect(mid.actor.pose).toBe('run')
    expect(mid.actor.flip).toBe(true) // heading from second toward third
    const end = frameAt('baseball', hr, 1)
    expect(end.actor).toMatchObject({ x: bases[0].x, y: bases[0].y, pose: 'celebrate' })
    expect(end.banner).toMatchObject({ title: 'HOME RUN!', points: 2 })
  })

  it('stops a groundout short of first and walks the batter', () => {
    const out = frameAt('baseball', at({ kind: 'out', hit: { x: 0.4, y: 0.6 } }), 1)
    expect(out.actor.x).toBeLessThan(bases[1].x)
    expect(out.popup).toMatchObject({ text: 'OUT', tone: 'muted' })
    const walk = frameAt('baseball', at({ kind: 'walk', scoring: { points: 1 } }), 1)
    expect(walk.actor).toMatchObject({ x: bases[1].x, pose: 'run' })
    expect(walk.banner.title).toBe('RUN SCORES!')
    expect(frameAt('baseball', at({ kind: 'single', scoring: { points: 3 } }), 1).banner.title).toBe('3 RUNS SCORE!')
  })

  it('keeps the batter in the box when nothing happens', () => {
    expect(frameAt('baseball', at({ kind: 'end-period', onBase: undefined }), 1).markers.onBase).toEqual([false, false, false])
  })
})

describe('frameAt edges', () => {
  it('returns null for unknown sports or no play and clamps t', () => {
    expect(frameAt('curling', fb({ kind: 'run' }), 0.5)).toBeNull()
    expect(frameAt('football', null, 0.5)).toBeNull()
    const play = fb({ kind: 'run', start: 30, end: 40 })
    expect(frameAt('football', play, 5)).toEqual(frameAt('football', play, 1))
    expect(frameAt('football', play, -1)).toEqual(frameAt('football', play, 0))
  })

  it('lets scoring plays linger and dead-ball plays pass quickly', () => {
    expect(playDuration(null)).toBe(0)
    expect(playDuration({ scoring: { points: 6 } })).toBeGreaterThan(playDuration({ kind: 'run' }))
    expect(playDuration({ kind: 'end-period' })).toBeLessThan(playDuration({ kind: 'run' }))
    expect(playDuration({ kind: 'interception', scoring: null })).toBe(playDuration({ scoring: { points: 6 } }))
  })

  it('puts the new score on the banner once the score lands', () => {
    const td = fb({ kind: 'touchdown', start: 80, end: 105, scoring: { points: 6 }, homeScore: 13, awayScore: 7 })
    expect(frameAt('football', td, 1).banner.score).toEqual({ home: 13, away: 7 })
    expect(frameAt('football', td, SCORE_AT - 0.01).banner).toBeNull()
  })
})

describe('scoreHold', () => {
  const scoring = { scoring: { points: 2 } }

  it('holds only after scoring plays', () => {
    expect(scoreHold('football', null, 1)).toBe(0)
    expect(scoreHold('football', { kind: 'run' }, 1)).toBe(0)
    expect(scoreHold('hockey', scoring, 1)).toBe(0)
  })

  it('holds on an interception as long as on a touchdown', () => {
    const pick = { kind: 'interception', scoring: null }
    expect(scoreHold('football', pick, 1)).toBe(scoreHold('football', scoring, 1))
    expect(scoreHold('football', pick, 4)).toBe(1800)
  })

  it('holds longer for low-scoring sports', () => {
    expect(scoreHold('football', scoring, 1)).toBe(2500)
    expect(scoreHold('baseball', scoring, 1)).toBe(2000)
  })

  it('leaves basketball to its pause', () => {
    expect(scoreHold('basketball', scoring, 1)).toBe(0)
  })

  it('shortens with speed but stays readable at 4x', () => {
    for (const sport of ['football', 'baseball']) {
      expect(scoreHold(sport, scoring, 2)).toBeLessThan(scoreHold(sport, scoring, 1))
    }
    expect(scoreHold('football', scoring, 4)).toBe(1800)
    expect(scoreHold('baseball', scoring, 4)).toBe(1400)
  })
})

describe('playStop', () => {
  const bb = (over) => ({ id: '1', side: 'home', kind: 'jumper', spot: { x: 0.8, y: 0.5 }, scoring: null, ...over })
  const made = bb({ made: true, scoring: { points: 2 } })
  const foul = bb({ kind: 'foul' })

  it('moves on from a basketball score the set pause after it lands, at any speed', () => {
    expect(playStop('basketball', made, 1, 500)).toEqual({ end: SCORE_AT, hold: 500 })
    expect(playStop('basketball', made, 4, 500)).toEqual({ end: SCORE_AT, hold: 500 })
    const ft = bb({ kind: 'free-throw', made: true, scoring: { points: 1 } })
    expect(playStop('basketball', ft, 1, 0)).toEqual({ end: SCORE_AT, hold: 0 })
  })

  it('moves on from a foul the set pause after the whistle', () => {
    const { end, hold } = playStop('basketball', foul, 1, 1200)
    expect(hold).toBe(1200)
    expect(end).toBeLessThan(0.5)
    expect(frameAt('basketball', foul, end).popup.text).toBe('FOUL')
  })

  it('pauses half a second by default', () => {
    expect(DEFAULT_PAUSE).toBe(500)
    expect(playStop('basketball', made, 1).hold).toBe(500)
  })

  it('runs live play and other sports as before', () => {
    const miss = bb({ kind: 'three', made: false })
    expect(playStop('basketball', miss, 1, 500)).toEqual({ end: playEnd('basketball', miss), hold: 0 })
    expect(playStop('basketball', bb({ kind: 'rebound' }), 1, 500)).toEqual({ end: 1, hold: 0 })
    expect(playStop('football', { kind: 'touchdown', scoring: { points: 6 } }, 1, 500)).toEqual({ end: 1, hold: 2500 })
    expect(playStop('basketball', null, 1, 500)).toEqual({ end: 1, hold: 0 })
  })
})

describe('handoff between plays', () => {
  const bb = (over) => ({ id: '1', side: 'home', kind: 'jumper', spot: { x: 0.8, y: 0.5 }, made: true, ...over })
  const ended = (sport, play) => ({ players: frameAt(sport, play, 1).players })
  const big = (frame) => frame.players.filter((p) => p.size === 1)

  it('runs everyone from where the last play ended to where the next starts', () => {
    const from = ended('basketball', bb())
    const back = bb({ side: 'away', spot: { x: 0.25, y: 0.4 } })
    const start = frameAt('basketball', back, 0)
    const at = (k) => handoffFrame('basketball', from, back, k)
    expect(at(0).players).toHaveLength(start.players.length)
    // at the start, nobody has moved from the last frame
    for (const p of at(0).players) expect(from.players.some((q) => q.side === p.side && q.x === p.x && q.y === p.y)).toBe(true)
    at(1).players.forEach((p, i) => {
      expect(p.side).toBe(start.players[i].side)
      expect(p.x).toBeCloseTo(start.players[i].x)
      expect(p.y).toBeCloseTo(start.players[i].y)
    })
    // mid-run both teams are on their way to the left end
    const mean = (ps) => ps.reduce((s, p) => s + p.x, 0) / ps.length
    expect(mean(at(0.5).players)).toBeLessThan(mean(at(0).players))
    expect(mean(at(0.5).players)).toBeGreaterThan(mean(at(1).players))
  })

  it('keeps each team in its own kit and hands the ball carrier over to the other side', () => {
    const from = ended('basketball', bb())
    const back = bb({ side: 'away', spot: { x: 0.25, y: 0.4 } })
    const at = (k) => handoffFrame('basketball', from, back, k)
    for (const k of [0, 0.5, 1]) {
      expect(at(k).players.filter((p) => p.side === 'home')).toHaveLength(from.players.filter((p) => p.side === 'home').length)
    }
    expect(at(1).actor).toMatchObject({ side: 'away', size: 1 })
    const mid = at(0.5)
    expect(mid.actor.size).toBeLessThan(1)
    expect(mid.actor).toMatchObject({ pose: 'dribble', flip: true })
    // off the ball, basketball players run over
    expect(mid.players.filter((p) => p !== mid.actor && p.pose !== 'run' && p.pose !== 'ready')).toEqual([])
    expect(mid.players.filter((p) => p !== mid.actor && p.pose === 'run').length).toBeGreaterThan(5)
  })

  it('grows a mini player of the team taking over, and shrinks the old carrier back into his squad', () => {
    const from = ended('basketball', bb())
    const back = bb({ side: 'away', spot: { x: 0.25, y: 0.4 } })
    const at = (k) => handoffFrame('basketball', from, back, k)
    const start = at(0)
    // the new carrier starts out as one of the away team's minis, where he stood
    expect(start.actor.side).toBe('away')
    expect(start.actor.size).toBeLessThan(1)
    expect(from.players.some((q) => q.side === 'away' && q.size < 1 && q.x === start.actor.x && q.y === start.actor.y)).toBe(true)
    // the old home carrier is still home, and ends up small
    const oldCarrier = from.players.find((q) => q.size === 1)
    const shrinking = start.players.find((p) => p.x === oldCarrier.x && p.y === oldCarrier.y)
    expect(shrinking).toMatchObject({ side: 'home', size: 1 })
    expect(at(1).players[start.players.indexOf(shrinking)].size).toBeLessThan(1)
  })

  it('keeps the same carrier when his team keeps the ball', () => {
    const first = fb({ kind: 'run', start: 30, end: 36, down: 1, distance: 10 })
    const second = fb({ kind: 'run', start: 36, end: 40, down: 2, distance: 4 })
    const from = ended('football', first)
    const carrier = from.players.find((p) => p.size === 1)
    const start = handoffFrame('football', from, second, 0)
    expect(start.actor).toMatchObject({ side: 'home', size: 1, x: carrier.x, y: carrier.y })
  })

  it('sends the punting team downfield to defend the return', () => {
    const punt = fb({ kind: 'punt', start: 30, end: 75 })
    const ret = fb({ side: 'away', kind: 'run', start: 75, end: 68, down: 1, distance: 10 })
    const h = (k) => handoffFrame('football', ended('football', punt), ret, k)
    const kc = (f) => f.players.filter((p) => p.side === 'home')
    const mean = (ps) => ps.reduce((s, p) => s + p.x, 0) / ps.length
    expect(mean(kc(h(0.5)))).toBeGreaterThan(mean(kc(h(0))))
    expect(kc(h(0.5)).some((p) => p.pose === 'run' && p.flip === false)).toBe(true)
    expect(h(1).actor).toMatchObject({ side: 'away', x: frameAt('football', ret, 0).actor.x })
    expect(h(0.5)).toMatchObject({ ball: null, banner: null, popup: null, trail: null })
    expect(h(0.5).markers.scrimmage).toBeCloseTo(yardToX(75))
  })

  it('takes longer the farther anyone has to go, and skips when nothing moves', () => {
    const run = fb({ kind: 'run', start: 30, end: 34 })
    const same = handoffDuration('football', { players: frameAt('football', run, 0).players }, run)
    expect(same).toBe(0)
    const near = handoffDuration('football', ended('football', fb({ kind: 'run', start: 30, end: 36 })), fb({ kind: 'run', start: 37, end: 40 }))
    const far = handoffDuration('football', ended('football', fb({ kind: 'punt', start: 30, end: 75 })), fb({ side: 'away', kind: 'run', start: 75, end: 68 }))
    expect(near).toBeGreaterThan(0)
    expect(far).toBeGreaterThan(near)
    expect(far).toBeLessThanOrEqual(900)
  })

  it('leaves baseball, the first play and unknown sports alone', () => {
    const single = { id: '1', side: 'away', kind: 'single', hit: { x: 0.6, y: 0.5 } }
    expect(handoffDuration('baseball', { players: [] }, single)).toBe(0)
    expect(handoffDuration('basketball', null, bb())).toBe(0)
    expect(handoffDuration('hockey', { players: [] }, bb())).toBe(0)
    expect(handoffFrame('basketball', null, bb(), 0.5)).toEqual(frameAt('basketball', bb(), 0))
  })
})
