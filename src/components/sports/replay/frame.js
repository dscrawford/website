import { SPORTS, yardToX, attackDir, hoopFor } from './surfaces.js'
import { footballCast, basketballCast, playHoop, assemble, holderAt, other, YARD } from './team.js'

// One moment (t in 0..1) of a play as plain data for the canvas. Positions
// are surface fractions; `lift` raises the ball, in surface heights.

const clamp01 = (v) => Math.max(0, Math.min(1, v))
const lerp = (a, b, k) => a + (b - a) * k
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2)
const phase = (t, from, to) => clamp01((t - from) / (to - from))
const point = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) })

function arc(from, to, k, height) {
  return { ...point(from, to, k), lift: Math.sin(Math.PI * k) * height }
}

// Ball in flight between `from`..`to` during t ∈ [t0, t1], resting at the
// ends outside that window
function flight(t, t0, t1, from, to, height) {
  if (t < t0) return null
  return arc(from, to, phase(t, t0, t1), height)
}

export const SCORE_AT = 0.6

// Plays the replay stops to celebrate: every score, and a pick, which is the
// defense's big moment even when nothing goes on the board
export const celebrates = (play) => Boolean(play?.scoring) || play?.kind === 'interception'

function banner(play, t, title, side = play.scorer ?? play.side) {
  if (!celebrates(play) || t < SCORE_AT) return null
  return {
    title,
    side,
    player: play.player ?? null,
    // a pick that doesn't score leaves the score as it stands
    points: play.scoring?.points ?? null,
    score: { home: play.homeScore ?? 0, away: play.awayScore ?? 0 },
  }
}

const popup = (text, at, tone = 'info') => ({ text, x: at.x, y: at.y, tone })

// ---- football --------------------------------------------------------------

const FOOTBALL_POPUPS = {
  incomplete: 'INCOMPLETE',
  sack: 'SACK!',
  interception: 'INTERCEPTED!',
  fumble: 'FUMBLE!',
  penalty: 'FLAG',
}

const FOOTBALL_TITLES = {
  touchdown: 'TOUCHDOWN!',
  'field-goal': 'FIELD GOAL!',
  'extra-point': 'EXTRA POINT',
  'two-point': '2-PT CONVERSION',
  safety: 'SAFETY!',
}

// The defense's banner, whether or not the return reached the end zone
const pickBanner = (play, t) => banner(play, t, play.scoring ? 'PICK SIX!' : 'INTERCEPTION!', other(play.side))

function footballMarkers(play) {
  if (play.start == null) return {}
  const dir = attackDir(play.side)
  const markers = { scrimmage: yardToX(play.start) }
  if (play.down && play.distance) {
    markers.firstDown = yardToX(play.start + dir * play.distance)
  }
  return markers
}

const GAINING = new Set(['run', 'pass', 'touchdown', 'two-point'])

// Dotted path from the snap to wherever the ball is now, so a gain reads as
// ground covered rather than a jump
function footballTrail(play, s, actor, ball, dir) {
  if (!GAINING.has(play.kind) || ((play.end ?? play.start) - (play.start ?? 50)) * dir <= 0) return null
  const head = ball ?? actor
  // the backfield starts behind the line, so the trail waits for the ball to cross it
  const x = dir > 0 ? Math.max(s.x, head.x) : Math.min(s.x, head.x)
  return { from: { x: s.x, y: s.y }, to: { x, y: s.y } }
}

// the QB lets a pass go; the receiver grows from here to the catch
const THROW = 0.2

const LIVE_FOOTBALL = new Set(['run', 'pass', 'incomplete', 'sack', 'safety', 'interception', 'fumble', 'kickoff', 'punt', 'field-goal', 'extra-point', 'two-point', 'touchdown'])

// A pick is shown ten yards past the line, inside the field; a return that ended
// further downfield than that is caught where it ended
const PICK_DEPTH = 10
// the longest return still reaches its spot by SCORE_AT + RETURN_TIME
const RETURN_TIME = 0.2
const FULL_RETURN = 30

function pickSpot(play, dir) {
  const start = play.start ?? 50
  const end = play.end ?? start
  const at = Math.max(1, Math.min(99, start + dir * PICK_DEPTH))
  return (end - at) * dir > 0 ? end : at
}

function pickSide(id) {
  let h = 0
  for (const ch of String(id ?? '')) h = (h + ch.charCodeAt(0)) >>> 0
  return h % 2 ? 'wr2' : 'wr1'
}

function footballFrame(play, t) {
  const dir = attackDir(play.side)
  const y = play.lane ?? 0.5
  const s = { x: yardToX(play.start ?? 50), y }
  const e = { x: yardToX(play.end ?? play.start ?? 50), y }
  const flip = dir < 0
  const { posts } = SPORTS.football
  const deep = ((play.end ?? play.start ?? 50) - (play.start ?? 50)) * dir
  const cast = footballCast(play, s, dir, deep)
  const home = (role) => cast.find((c) => c.role === role)?.home ?? s
  const receiver = pickSide(play.id)
  const moves = {}
  let holders = [['qb', 0]]
  let ball = null
  let pop = null

  const runTo = (from, to, t0, t1, facing = flip) => (tt) => ({ ...point(from, to, ease(phase(tt, t0, t1))), pose: tt < t0 ? 'ready' : 'run', flip: facing })
  const celebrate = (role) => {
    const move = moves[role]
    moves[role] = (tt) => (tt > SCORE_AT && play.scoring ? { ...move(tt), pose: 'celebrate', flip } : move(tt))
  }
  // QB to a receiver running under it; the catch hands them the ball
  const passTo = (to, land = 0.55) => {
    const qb = home('qb')
    moves.qb = (tt) => ({ ...qb, pose: tt >= 0.1 && tt < land + 0.05 ? 'throw' : 'ready', flip })
    ball = flight(t, THROW, land, qb, to, 0.18)
    if (land === 0.55 && t >= 0.55) ball = null
  }
  const handoff = (to, t1) => {
    moves.rb = runTo(home('rb'), to, 0.1, t1)
    holders = [['qb', 0], ['rb', 0.1]]
  }
  const pass = () => {
    passTo(e)
    moves[receiver] = runTo(home(receiver), e, 0.05, 0.55)
    holders = [['qb', 0], [receiver, 0.55, THROW]]
  }
  const short = { x: e.x - dir * 1.5 * YARD, y: e.y + 0.05 }

  switch (play.kind) {
    case 'run':
      handoff(e, 0.9)
      break
    case 'pass':
      pass()
      break
    case 'incomplete':
      passTo(e, 0.6)
      moves[receiver] = runTo(home(receiver), short, 0.05, 0.6)
      holders = [['qb', 0], [receiver, 0.6, THROW]]
      if (t > 0.6) pop = popup(FOOTBALL_POPUPS.incomplete, e, 'muted')
      break
    case 'sack':
    case 'safety': {
      const qb = home('qb')
      // pushed back from where the QB set up, never forward of it
      const to = (e.x - qb.x) * dir < 0 ? e : qb
      moves.qb = (tt) => ({ ...point(qb, to, ease(phase(tt, 0.2, 0.7))), pose: 'ready', flip })
      if (t > 0.6 && play.kind === 'sack') pop = popup(FOOTBALL_POPUPS.sack, e, 'alert')
      break
    }
    case 'interception': {
      const picker = receiver === 'wr1' ? 'cb1' : 'cb2'
      const spot = pickSpot(play, dir)
      const caught = { x: yardToX(spot), y }
      passTo(caught)
      moves[receiver] = runTo(home(receiver), { x: caught.x - dir * 1.5 * YARD, y: y + 0.05 }, 0.05, 0.55)
      const toBall = runTo(home(picker), caught, 0.05, 0.55)
      // longer returns take longer, never past SCORE_AT + RETURN_TIME
      const yards = Math.abs(spot - (play.end ?? spot))
      const arrive = 0.55 + (SCORE_AT + RETURN_TIME - 0.55) * Math.max(0.01, Math.min(1, yards / FULL_RETURN))
      const back = runTo(caught, e, 0.55, arrive, !flip)
      moves[picker] = (tt) => (tt > 0.55 ? { ...back(tt), pose: tt > SCORE_AT && tt >= arrive ? 'celebrate' : 'run' } : toBall(tt))
      holders = [['qb', 0], [picker, 0.55, THROW]]
      if (t > 0.6) pop = popup(FOOTBALL_POPUPS.interception, caught, 'alert')
      break
    }
    case 'fumble': {
      handoff(e, 0.6)
      const toBall = runTo(home('mlb'), e, 0.2, 0.6)
      moves.mlb = (tt) => (tt > 0.6 ? { ...e, pose: 'run', flip: !flip } : toBall(tt))
      holders.push(['mlb', 0.6])
      if (t > 0.6) pop = popup(FOOTBALL_POPUPS.fumble, e, 'alert')
      break
    }
    case 'kickoff':
    case 'punt': {
      const kicker = play.kind === 'punt' ? 'p' : 'k'
      const foot = home(kicker)
      moves[kicker] = (tt) => ({ ...foot, pose: tt < 0.15 ? 'ready' : 'kick', flip })
      moves.ret = () => ({ ...e, pose: 'ready', flip: !flip })
      ball = t < 0.85 ? flight(t, 0.15, 0.85, foot, e, 0.4) : null
      holders = [[kicker, 0], ['ret', 0.85]]
      break
    }
    case 'field-goal':
    case 'extra-point': {
      const post = { x: dir > 0 ? posts[1] : posts[0], y: play.made === false ? y + 0.12 : y }
      // the holder sets up seven yards behind the line of scrimmage
      const spot = home('k')
      moves.k = (tt) => ({ ...spot, pose: tt < 0.15 ? 'ready' : tt > SCORE_AT && play.scoring ? 'celebrate' : 'kick', flip })
      ball = flight(t, 0.15, SCORE_AT, spot, post, 0.3)
      holders = [['k', 0]]
      if (play.made === false && t > SCORE_AT) pop = popup('NO GOOD', post, 'muted')
      break
    }
    case 'two-point':
    case 'touchdown':
      if (play.via === 'pass') {
        pass()
        celebrate(receiver)
      } else {
        handoff(e, 0.55)
        celebrate('rb')
      }
      break
    case 'penalty': {
      const qb = home('qb')
      const walked = { x: qb.x + e.x - s.x, y: qb.y }
      moves.qb = (tt) => ({ ...point(qb, walked, ease(phase(tt, 0.4, 0.8))), pose: 'ready', flip })
      if (t > 0.2) pop = popup(FOOTBALL_POPUPS.penalty, s, 'flag')
      break
    }
    default:
      break
  }

  const holder = holderAt(holders, t)
  const carrier = moves[holder]?.(t) ?? { ...home(holder) }
  const focus = ball ?? carrier
  const live = LIVE_FOOTBALL.has(play.kind)
  // off the ball, players close in on it, the defense harder than the offense
  const drift = (c) => {
    const defending = c.side !== play.side
    const k = live ? (defending ? 0.7 : 0.3) * ease(phase(t, 0.1, 0.95)) : 0
    if (k < 0.01) return { ...c.home, pose: 'ready', flip: c.flip }
    const spread = defending ? 0.4 : 0.5
    const target = { x: focus.x + (c.home.x - s.x) * spread, y: focus.y + (c.home.y - s.y) * (spread + 0.1) }
    return { ...point(c.home, target, k), pose: 'run', flip: target.x < c.home.x }
  }
  const players = assemble({ sport: 'football', cast, moves, holders, t, drift })
  const actor = players.find((p) => p.role === holder)

  return {
    actor,
    players,
    ball,
    popup: pop,
    banner: play.kind === 'interception' ? pickBanner(play, t) : banner(play, t, FOOTBALL_TITLES[play.kind] ?? 'SCORE!'),
    markers: footballMarkers(play),
    trail: footballTrail(play, s, actor, ball, dir),
  }
}

// ---- basketball ------------------------------------------------------------

const SHOT_TITLES = {
  three: '3-POINTER!',
  dunk: 'SLAM DUNK!',
  layup: 'LAYUP',
  jumper: 'JUMPER',
  'free-throw': 'FREE THROW',
}

const HOOP = SPORTS.basketball.hoop
const RIM = HOOP.rimLift
const NET = HOOP.netDepth
const RIM_R = HOOP.rimRadius / SPORTS.basketball.surface.width
// The ball reaches the rim just before the score lands, so it is falling
// through the net as the scoreboard ticks
const RIM_AT = SCORE_AT - 0.04
const RELEASE = 0.24 // over the shooter's head
// Feet-off-the-floor height that puts a pose's hands (or ball) at the rim
const handsAtRim = (pose) => {
  const { actorHeight, reach, sprite } = SPORTS.basketball
  return RIM - actorHeight * (1 - reach[pose] / sprite.frameHeight)
}
const SLAM = handsAtRim('dunk') + 0.03 // ball just over the rim
const HANG = handsAtRim('celebrate') + 0.005
const DIP = 0.012

// How a struck net or board settles: a damped wobble from t0
function ring(t, t0, freq, decay) {
  const tau = t - t0
  if (tau < 0) return 0
  return Math.exp(-decay * tau) * Math.sin(2 * Math.PI * freq * tau)
}

// The hoop's spring state from its hits ({ at, net, board }); dip is rim bend
function hoopState(side, hits, t, dip = 0) {
  const state = { side, stretch: 0, sway: 0, shake: 0, dip }
  for (const hit of hits) {
    state.stretch += hit.net * ring(t, hit.at, 4, 8)
    state.sway += hit.net * 0.5 * ring(t, hit.at, 6, 9)
    state.shake += hit.board * ring(t, hit.at, 10, 12)
  }
  return state
}

// Through the net from rim height, onto the floor, one small bounce
function dropThrough(t, t0, hoop, dir) {
  const out = (k) => hoop.x - dir * 0.03 * k
  if (t < t0 + 0.06) return { ...hoop, lift: lerp(RIM + 0.02, RIM - NET - 0.01, phase(t, t0, t0 + 0.06)) }
  if (t < t0 + 0.2) {
    const k = phase(t, t0 + 0.06, t0 + 0.2)
    return { x: out(k * 0.5), y: hoop.y, lift: (RIM - NET - 0.01) * (1 - k * k) }
  }
  const k = phase(t, t0 + 0.2, t0 + 0.34)
  return { x: out(0.5 + k * 0.5), y: hoop.y, lift: Math.sin(Math.PI * k) * 0.04 }
}

// Off the front of the rim and away onto the floor
function rimOut(t, t0, hoop, dir) {
  const front = { x: hoop.x - dir * RIM_R, y: hoop.y }
  const away = { x: hoop.x - dir * 0.09, y: hoop.y + 0.08 }
  const k = phase(t, t0, t0 + 0.24)
  return { ...point(front, away, k), lift: lerp(RIM + 0.01, 0, k) + Math.sin(Math.PI * k) * 0.08 }
}

function shotBall(play, t, hoop, dir) {
  if (t < 0.42) return null
  if (play.blocked) {
    const miss = { x: hoop.x - dir * 0.06, y: hoop.y + 0.1 }
    const k = phase(t, 0.42, 0.75)
    return { ...point(play.spot ?? hoop, miss, k), lift: lerp(RELEASE, 0, k) + Math.sin(Math.PI * k) * 0.15 }
  }
  if (t < RIM_AT) {
    const target = play.made ? hoop : { x: hoop.x - dir * RIM_R, y: hoop.y }
    const k = phase(t, 0.42, RIM_AT)
    return { ...point(play.spot ?? hoop, target, k), lift: lerp(RELEASE, RIM + 0.02, k) + Math.sin(Math.PI * k) * 0.15 }
  }
  return play.made ? dropThrough(t, RIM_AT, hoop, dir) : rimOut(t, RIM_AT, hoop, dir)
}

function dunkFrame(play, t, { hoop, dir, flip, spot }) {
  const under = { x: hoop.x - dir * (RIM_R + 0.012), y: hoop.y }
  if (t < RIM_AT) {
    const k = phase(t, 0.4, RIM_AT)
    const actor = { ...point(spot, under, ease(k)), lift: SLAM * k + Math.sin(Math.PI * k) * 0.06, pose: 'dunk', flip }
    return { actor, ball: null, hits: [], dip: 0 }
  }
  if (!play.made) {
    const actor = { ...under, lift: SLAM * (1 - phase(t, RIM_AT, 0.7)), pose: t < 0.75 ? 'dunk' : 'ready', flip }
    return { actor, ball: rimOut(t, RIM_AT, hoop, dir), hits: [{ at: RIM_AT, net: 0.3, board: 1.5 }], dip: 0 }
  }
  // Hang on the bent rim, let go, and let it spring back
  const dip = t < 0.8 ? DIP * ease(phase(t, RIM_AT, RIM_AT + 0.04)) : DIP * Math.exp(-10 * (t - 0.8)) * Math.cos(2 * Math.PI * 5 * (t - 0.8))
  const fall = phase(t, 0.8, 0.9)
  const lift = t < 0.8 ? HANG - dip : (HANG - dip) * (1 - fall * fall)
  return {
    actor: { ...under, lift, pose: 'celebrate', flip },
    ball: dropThrough(t, RIM_AT, hoop, dir),
    hits: [{ at: RIM_AT, net: 1.8, board: 3 }],
    dip,
  }
}

const LIVE_BASKETBALL = new Set([...Object.keys(SHOT_TITLES), 'rebound', 'turnover'])
const PASS = [0.18, 0.34] // an assist leaves the passer's hands, then reaches the shooter

// Off the rim toward the rebounder, who has it at t = 0.3
function reboundBall(t, rim, spot) {
  if (t >= 0.3) return null
  const k = phase(t, 0, 0.3)
  return { ...point(rim, spot, k), lift: lerp(RIM, 0.15, k) + Math.sin(Math.PI * k) * 0.08 }
}

function basketballFrame(play, t) {
  const dir = attackDir(play.side)
  const flip = dir < 0
  const hoop = hoopFor(play.side)
  const side = dir > 0 ? 'right' : 'left'
  const spot = play.spot ?? { x: 0.5, y: 0.5 }
  const shot = play.kind in SHOT_TITLES
  const { cast, hoop: rim, attackers } = basketballCast(play, playHoop(play, shot), spot)
  const passer = play.assisted && shot && play.kind !== 'free-throw' ? (cast.some((c) => c.role === 'pg') ? 'pg' : 'w1') : null
  const passerHome = passer && cast.find((c) => c.role === passer).home
  let actor = { ...spot, pose: 'ready', flip }
  let ball = null
  let pop = null
  let hits = []
  let dip = 0
  let holders = [['actor', 0]]
  const moves = { actor: () => actor }

  if (shot) {
    const approach = play.kind === 'free-throw' ? spot : { x: spot.x - dir * 0.14, y: lerp(0.5, spot.y, 0.5) }
    const toSpot = (tt) => point(approach, spot, ease(phase(tt, 0, 0.4)))
    if (t < 0.4) {
      const waiting = play.kind === 'free-throw' || (passer && t < PASS[1])
      actor = { ...toSpot(t), pose: waiting ? 'ready' : 'dribble', flip }
    } else if (play.kind === 'dunk') {
      ;({ actor, ball, hits, dip } = dunkFrame(play, t, { hoop, dir, flip, spot }))
    } else {
      actor = { ...spot, pose: t > 0.8 && play.made ? 'celebrate' : 'shoot', flip }
      ball = shotBall(play, t, hoop, dir)
      if (!play.blocked) hits = [play.made ? { at: RIM_AT + 0.01, net: 1, board: 1 } : { at: RIM_AT, net: 0.25, board: 0.8 }]
    }
    if (passer) {
      moves[passer] = (tt) => ({ ...passerHome, pose: tt < PASS[0] ? 'dribble' : 'ready', flip })
      holders = [[passer, 0], ['actor', PASS[1], PASS[0]]]
      if (t >= PASS[0] && t < PASS[1]) {
        const k = phase(t, PASS[0], PASS[1])
        ball = { ...point(passerHome, toSpot(PASS[1]), k), lift: 0.12 + Math.sin(Math.PI * k) * 0.04 }
      }
    }
    if (!play.made && t > 0.75) pop = popup(play.blocked ? 'BLOCKED!' : 'MISS', hoop, 'muted')
  } else if (play.kind === 'rebound') {
    actor = { ...spot, pose: t < 0.3 ? 'ready' : t < 0.7 ? 'dunk' : 'ready', flip }
    ball = reboundBall(t, rim, spot)
    holders = [['actor', 0.3]]
    if (t > 0.3) pop = popup('REBOUND', spot)
  } else if (play.kind === 'turnover') {
    actor = { ...spot, pose: 'dribble', flip }
    if (t > 0.4) pop = popup('TURNOVER', spot, 'alert')
  } else if (play.kind === 'foul') {
    if (t > 0.3) pop = popup('FOUL', spot, 'flag')
  }

  const focus = ball ?? actor
  const live = LIVE_BASKETBALL.has(play.kind) && play.kind !== 'free-throw'
  // defenders sag toward the ball; the offense barely moves
  const drift = (c) => {
    const k = live ? (c.side === attackers ? 0.08 : 0.3) * ease(phase(t, 0, 0.8)) : 0
    return { ...point(c.home, focus, k), pose: 'ready', flip: c.flip }
  }
  const players = assemble({ sport: 'basketball', cast, moves, holders, t, drift })

  return {
    actor: players.find((p) => p.role === 'actor'),
    players,
    ball,
    popup: pop,
    banner: banner(play, t, SHOT_TITLES[play.kind] ?? 'BUCKET!'),
    markers: {},
    hoop: hoopState(side, hits, t, dip),
  }
}

// ---- baseball --------------------------------------------------------------

const BASEBALL_TITLES = { 'home-run': 'HOME RUN!' }
const BASEBALL_POPUPS = { strikeout: 'K', out: 'OUT', walk: 'BALL FOUR', single: 'SINGLE', double: 'DOUBLE', triple: 'TRIPLE' }

// Runner position after `k` of the trip from home around `bases` bases
function basePath(bases, k) {
  const { bases: pts } = SPORTS.baseball
  if (bases <= 0) return { ...pts[0], dx: 1 }
  const along = k * bases
  const leg = Math.min(Math.floor(along), bases - 1)
  const from = pts[leg % 4]
  const to = pts[(leg + 1) % 4]
  return { ...point(from, to, along - leg), dx: to.x - from.x }
}

function baseballFrame(play, t, prev) {
  const { bases, mound } = SPORTS.baseball
  const plate = bases[0]
  const batterSpot = { x: plate.x - 0.04, y: plate.y }
  let actor = { ...batterSpot, pose: 'stance', flip: false }
  let ball = flight(t, 0, 0.25, mound, plate, 0.02)
  if (t >= 0.25) ball = null
  let pop = null

  const hits = { single: 1, double: 2, triple: 3, 'home-run': 4 }
  if (play.kind === 'strikeout') {
    actor = { ...batterSpot, pose: t > 0.25 && t < 0.55 ? 'swing' : 'stance', flip: false }
    if (t > 0.5) pop = popup(BASEBALL_POPUPS.strikeout, plate, 'alert')
  } else if (play.kind === 'walk') {
    if (t > 0.35) {
      const p = basePath(1, ease(phase(t, 0.35, 0.9)))
      actor = { x: p.x, y: p.y, pose: 'run', flip: false }
      pop = popup(BASEBALL_POPUPS.walk, plate)
    }
  } else if (play.kind in hits || play.kind === 'out') {
    const run = hits[play.kind] ?? 1
    const hit = play.hit ?? { x: 0.5, y: 0.3 }
    if (t >= 0.25) ball = flight(t, 0.28, 0.7, plate, hit, play.fly ? 0.25 : 0.03)
    if (t < 0.25) actor = { ...batterSpot, pose: 'stance', flip: false }
    else if (t < 0.4) actor = { ...batterSpot, pose: 'swing', flip: false }
    else {
      // an out stops the runner short of first
      const k = ease(phase(t, 0.4, 0.92)) * (play.kind === 'out' ? 0.6 : 1)
      const p = basePath(run, k)
      const done = play.kind === 'home-run' && t > 0.92
      actor = { x: p.x, y: p.y, pose: done ? 'celebrate' : 'run', flip: p.dx < 0 }
    }
    if (t > 0.7) pop = popup(BASEBALL_POPUPS[play.kind] ?? '', hit, play.kind === 'out' ? 'muted' : 'info')
  }

  const runs = play.scoring?.points ?? 0
  const title = BASEBALL_TITLES[play.kind] ?? (runs > 1 ? `${runs} RUNS SCORE!` : 'RUN SCORES!')
  return {
    actor,
    ball,
    popup: pop,
    banner: banner(play, t, title),
    markers: { onBase: (t >= 0.95 ? play.onBase : prev?.onBase) ?? [false, false, false] },
  }
}

const FRAMES = { football: footballFrame, basketball: basketballFrame, baseball: baseballFrame }

export function frameAt(sport, play, t, prev = null) {
  const fn = FRAMES[sport]
  if (!fn || !play) return null
  return fn(play, clamp01(t), prev)
}

// ---- between plays ---------------------------------------------------------
// Everyone runs from where the last frame left them to the next play's start

const MOVE_POSE = { football: 'run', basketball: 'dribble' }

const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)

const isBig = (p) => (p.size ?? 1) >= 1

// Each next-play player's previous self, always a teammate. A team keeping the
// ball keeps its carrier; one taking it over grows its nearest mini player
function pairUp(before, after) {
  const free = [...before]
  const order = after.map((p, i) => i).sort((i, j) => after[j].size - after[i].size)
  const pairs = []
  for (const i of order) {
    const p = after[i]
    const mates = free.filter((q) => q.side === p.side)
    const pool = isBig(p) && mates.some(isBig) ? mates.filter(isBig) : mates
    const best = pool.reduce((a, q) => (!a || distance(q, p) < distance(a, p) ? q : a), null)
    pairs[i] = best ?? p
    if (best) free.splice(free.indexOf(best), 1)
  }
  return pairs
}

export function handoffDuration(sport, from, play) {
  if (!MOVE_POSE[sport] || !from?.players || !play) return 0
  const next = frameAt(sport, play, 0).players
  const pairs = pairUp(from.players, next)
  const gap = Math.max(0, ...next.map((p, i) => distance(pairs[i], p)))
  if (gap < 0.005) return 0
  return Math.round(Math.min(900, 250 + gap * 900))
}

export function handoffFrame(sport, from, play, k) {
  const next = frameAt(sport, play, 0)
  if (!next?.players || !MOVE_POSE[sport] || !from?.players) return next
  const m = ease(clamp01(k))
  const pairs = pairUp(from.players, next.players)
  const players = next.players.map((p, i) => {
    const a = pairs[i]
    const moving = distance(a, p) > 0.002 && k < 1
    // basketball has no plain run, so only the next ball carrier dribbles over
    const pose = !moving ? p.pose : sport === 'basketball' && p !== next.actor ? 'ready' : MOVE_POSE[sport]
    return {
      ...p,
      ...point(a, p, m),
      lift: (a.lift ?? 0) * (1 - m),
      size: lerp(a.size ?? p.size, p.size, m),
      pose,
      flip: moving ? p.x < a.x : p.flip,
    }
  })
  return { ...next, players, actor: players[next.players.indexOf(next.actor)], trail: null }
}

// Replay time per play: scores and picks linger so the celebration lands
export function playDuration(play) {
  if (!play) return 0
  if (celebrates(play)) return 3200
  if (play.kind === 'timeout' || play.kind === 'end-period') return 700
  return 1700
}

// Pause on the final frame after a score or pick. Rarer scores get longer, and speed
// only shortens it to a floor that is still readable.
const SCORE_HOLDS = {
  football: { base: 2500, min: 1800 },
  baseball: { base: 2000, min: 1400 },
  basketball: { base: 1000, min: 700 },
}

export function scoreHold(sport, play, speed) {
  const hold = SCORE_HOLDS[sport]
  if (!celebrates(play) || !hold) return 0
  return Math.max(hold.min, hold.base / speed)
}
