import { SPORTS, yardToX, attackDir, hoopFor } from './surfaces.js'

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

function banner(play, t, title) {
  if (!play.scoring || t < SCORE_AT) return null
  return {
    title,
    side: play.scorer ?? play.side,
    player: play.player ?? null,
    points: play.scoring.points,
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
  return { from: { x: s.x, y: s.y }, to: { x: head.x, y: s.y } }
}

function footballFrame(play, t) {
  const dir = attackDir(play.side)
  const y = play.lane ?? 0.5
  const s = { x: yardToX(play.start ?? 50), y }
  const e = { x: yardToX(play.end ?? play.start ?? 50), y }
  const flip = dir < 0
  const { posts } = SPORTS.football
  let actor = { ...s, pose: 'ready', flip }
  let ball = null
  let pop = null

  const runTo = (from, to, t0, t1) => ({ ...point(from, to, ease(phase(t, t0, t1))), pose: t < t0 ? 'ready' : 'run', flip })
  const passTo = (from, to) => {
    if (t < 0.45) {
      ball = flight(t, 0.2, 0.55, from, to, 0.18)
      return { ...from, pose: 'throw', flip }
    }
    ball = t < 0.55 ? flight(t, 0.2, 0.55, from, to, 0.18) : null
    return { ...to, pose: 'run', flip }
  }

  switch (play.kind) {
    case 'run':
      actor = runTo(s, e, 0.1, 0.9)
      break
    case 'pass':
      actor = passTo(s, e)
      break
    case 'incomplete':
      actor = { ...s, pose: t < 0.6 ? 'throw' : 'ready', flip }
      ball = flight(t, 0.2, 0.6, s, e, 0.18)
      if (t > 0.6) pop = popup(FOOTBALL_POPUPS.incomplete, e, 'muted')
      break
    case 'sack':
    case 'safety':
      actor = { ...point(s, e, ease(phase(t, 0.2, 0.7))), pose: 'ready', flip }
      if (t > 0.6 && play.kind === 'sack') pop = popup(FOOTBALL_POPUPS.sack, e, 'alert')
      break
    case 'interception':
    case 'fumble': {
      actor = play.kind === 'interception' ? passTo(s, e) : runTo(s, e, 0.1, 0.6)
      if (t > 0.6) {
        actor = { ...e, pose: 'run', flip: !flip }
        pop = popup(FOOTBALL_POPUPS[play.kind], e, 'alert')
      }
      break
    }
    case 'kickoff':
    case 'punt':
      actor = { ...s, pose: t < 0.15 ? 'ready' : 'kick', flip }
      ball = flight(t, 0.15, 0.85, s, e, 0.4)
      break
    case 'field-goal':
    case 'extra-point':
    case 'two-point': {
      if (play.kind === 'two-point') {
        actor = play.via === 'pass' ? passTo(s, e) : runTo(s, e, 0.1, 0.55)
        if (t > SCORE_AT && play.scoring) actor = { ...e, pose: 'celebrate', flip }
        break
      }
      const post = { x: dir > 0 ? posts[1] : posts[0], y: play.made === false ? y + 0.12 : y }
      // the holder sets up seven yards behind the line of scrimmage
      const spot = { x: yardToX((play.start ?? 50) - dir * 7), y }
      actor = { ...spot, pose: t < 0.15 ? 'ready' : t > SCORE_AT && play.scoring ? 'celebrate' : 'kick', flip }
      ball = flight(t, 0.15, SCORE_AT, spot, post, 0.3)
      if (play.made === false && t > SCORE_AT) pop = popup('NO GOOD', post, 'muted')
      break
    }
    case 'touchdown':
      actor = play.via === 'pass' ? passTo(s, e) : runTo(s, e, 0.05, 0.55)
      if (t > SCORE_AT) actor = { ...e, pose: 'celebrate', flip }
      break
    case 'penalty':
      actor = { ...point(s, e, ease(phase(t, 0.4, 0.8))), pose: 'ready', flip }
      if (t > 0.2) pop = popup(FOOTBALL_POPUPS.penalty, s, 'flag')
      break
    default:
      break
  }

  return {
    actor,
    ball,
    popup: pop,
    banner: banner(play, t, FOOTBALL_TITLES[play.kind] ?? 'SCORE!'),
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

function basketballFrame(play, t) {
  const dir = attackDir(play.side)
  const flip = dir < 0
  const hoop = hoopFor(play.side)
  const spot = play.spot ?? { x: 0.5, y: 0.5 }
  let actor = { ...spot, pose: 'ready', flip }
  let ball = null
  let pop = null

  if (play.kind in SHOT_TITLES) {
    const approach = play.kind === 'free-throw' ? spot : { x: spot.x - dir * 0.14, y: lerp(0.5, spot.y, 0.5) }
    if (t < 0.4) {
      actor = { ...point(approach, spot, ease(phase(t, 0, 0.4))), pose: play.kind === 'free-throw' ? 'ready' : 'dribble', flip }
    } else if (play.kind === 'dunk') {
      actor = { ...point(spot, { x: hoop.x - dir * 0.03, y: hoop.y }, ease(phase(t, 0.4, 0.6))), pose: t > 0.8 && play.made ? 'celebrate' : 'dunk', flip }
    } else {
      actor = { ...spot, pose: t > 0.8 && play.made ? 'celebrate' : 'shoot', flip }
      const miss = { x: hoop.x - dir * 0.06, y: hoop.y + 0.1 }
      ball = flight(t, 0.42, 0.75, spot, play.made ? hoop : miss, 0.3)
      if (ball) ball.lift += 0.12 // released from above the head
    }
    if (!play.made && t > 0.75) pop = popup(play.blocked ? 'BLOCKED!' : 'MISS', hoop, 'muted')
  } else if (play.kind === 'rebound') {
    actor = { ...spot, pose: t < 0.3 ? 'ready' : t < 0.7 ? 'dunk' : 'ready', flip }
    if (t > 0.3) pop = popup('REBOUND', spot)
  } else if (play.kind === 'turnover') {
    actor = { ...spot, pose: 'dribble', flip }
    if (t > 0.4) pop = popup('TURNOVER', spot, 'alert')
  } else if (play.kind === 'foul') {
    if (t > 0.3) pop = popup('FOUL', spot, 'flag')
  }

  return { actor, ball, popup: pop, banner: banner(play, t, SHOT_TITLES[play.kind] ?? 'BUCKET!'), markers: {} }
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

// Replay time per play: scoring plays linger so the celebration lands
export function playDuration(play) {
  if (!play) return 0
  if (play.scoring) return 3200
  if (play.kind === 'timeout' || play.kind === 'end-period') return 700
  return 1700
}

// Pause on the final frame after a score. Rarer scores get longer, and speed
// only shortens it to a floor that is still readable.
const SCORE_HOLDS = {
  football: { base: 2500, min: 1800 },
  baseball: { base: 2000, min: 1400 },
  basketball: { base: 1000, min: 700 },
}

export function scoreHold(sport, play, speed) {
  const hold = SCORE_HOLDS[sport]
  if (!play?.scoring || !hold) return 0
  return Math.max(hold.min, hold.base / speed)
}
