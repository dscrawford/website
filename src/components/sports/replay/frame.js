import { SPORTS, yardToX, attackDir } from './surfaces.js'
import { footballCast, basketballCast, playHoop, assemble, holderAt, other, YARD } from './team.js'

// One moment (t in 0..1) of a play as plain data for the canvas. Positions
// are surface fractions; `lift` raises the ball, in surface heights.

const clamp01 = (v) => Math.max(0, Math.min(1, v))
const lerp = (a, b, k) => a + (b - a) * k
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2)
const phase = (t, from, to) => clamp01((t - from) / (to - from))
const point = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) })
const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)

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
// The art has no ball in it: every frame the ball flies loose or sits at its
// holder's `hands` spot

const SHOT_TITLES = {
  three: '3-POINTER!',
  dunk: 'SLAM DUNK!',
  layup: 'LAYUP',
  jumper: 'JUMPER',
  'free-throw': 'FREE THROW',
}

const BB = SPORTS.basketball
const HOOP = BB.hoop
const RIM = HOOP.rimLift
const NET = HOOP.netDepth
const RIM_R = HOOP.rimRadius / BB.surface.width
// sprite px → surface heights at full size, and surface heights → widths
const PX = BB.actorHeight / BB.sprite.frameHeight
const ASPECT = BB.surface.height / BB.surface.width
// The ball reaches the rim just before the score lands, so it is falling
// through the net as the scoreboard ticks
const RIM_AT = SCORE_AT - 0.04
const SHOOT = 0.4 // set at the spot, ball overhead
const RELEASE = 0.42 // and away
// a missed shot is on the floor by now, and the rebound picks it up from there
const MISS_END = RIM_AT + 0.24
// The FOUL call goes up, and the clock stops just after it
const FOUL_CALL = 0.3
const FOUL_AT = FOUL_CALL + 0.05
// Feet-off-the-floor height that puts sprite row `y` (px from the top) at the rim
const atRim = (y) => RIM - (BB.sprite.frameHeight - y) * PX
const SLAM = atRim(BB.hands.dunk[1]) + 0.02 // ball just over the rim
const HANG = atRim(BB.reach.celebrate) + 0.005
const DIP = 0.012

/// Where the ball sits on a player: their pose's `hands` spot, on the court
export function handsSpot(p) {
  const [hx, hy] = BB.hands[p.pose] ?? BB.hands.ready
  const px = PX * (p.size ?? 1)
  const across = (hx - BB.sprite.frameWidth / 2) * px * ASPECT
  return { x: p.x + (p.flip ? -across : across), y: p.y, lift: (p.lift ?? 0) + (BB.sprite.frameHeight - hy) * px }
}

export const DRIBBLE_MS = 420
const GATHER_MS = 120
// One dribble, k from the palm round to the palm: fastest off the floor,
// slowing into the hand like a real bounce
const bounce = (k) => 1 - (1 - Math.abs(2 * k - 1)) ** 2

// The ball on its carrier `ms` after they got it. A dribbler bounces it on a
// real-time beat and gathers it into the palm by `until`, when it leaves
function carried(p, ms, until = Infinity) {
  const hand = handsSpot(p)
  if (p.pose !== 'dribble') return hand
  const k = (((ms / DRIBBLE_MS) % 1) + 1) % 1
  const settle = clamp01((until - ms) / GATHER_MS)
  return { ...hand, lift: hand.lift * (1 - settle * (1 - bounce(k))) }
}

// Flat and quick, hands to hands
function chestPass(from, to, k) {
  return { ...point(from, to, k), lift: lerp(from.lift, to.lift, k) + Math.sin(Math.PI * k) * 0.015 }
}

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

// Where a miss comes to rest on the floor: off the rim, or swatted away
const missRest = (hoop, dir, blocked) => (blocked ? { x: hoop.x - dir * 0.06, y: hoop.y + 0.1 } : { x: hoop.x - dir * 0.09, y: hoop.y + 0.08 })

// Off the front of the rim and away onto the floor at `away`
function rimOut(t, t0, hoop, dir, away = missRest(hoop, dir, false), t1 = t0 + 0.24) {
  const front = { x: hoop.x - dir * RIM_R, y: hoop.y }
  const k = phase(t, t0, t1)
  return { ...point(front, away, k), lift: lerp(RIM + 0.01, 0, k) + Math.sin(Math.PI * k) * 0.08 }
}

// The ball once it leaves the shooter's hands at `hand`
function shotBall(play, t, hoop, dir, hand) {
  if (play.blocked) {
    const miss = missRest(hoop, dir, true)
    const k = phase(t, RELEASE, 0.75)
    return { ...point(hand, miss, k), lift: lerp(hand.lift, 0, k) + Math.sin(Math.PI * k) * 0.15 }
  }
  if (t < RIM_AT) {
    const target = play.made ? hoop : { x: hoop.x - dir * RIM_R, y: hoop.y }
    const k = phase(t, RELEASE, RIM_AT)
    return { ...point(hand, target, k), lift: lerp(hand.lift, RIM + 0.02, k) + Math.sin(Math.PI * k) * 0.15 }
  }
  return play.made ? dropThrough(t, RIM_AT, hoop, dir) : rimOut(t, RIM_AT, hoop, dir)
}

// The rim bends under a dunker hanging on it, then springs back
const dunkDip = (t) => (t < 0.8 ? DIP * ease(phase(t, RIM_AT, RIM_AT + 0.04)) : DIP * Math.exp(-10 * (t - 0.8)) * Math.cos(2 * Math.PI * 5 * (t - 0.8)))

// Up from the spot with the ball overhead, hang on a make, drop
function dunker(play, t, { hoop, dir, flip, spot }) {
  const under = { x: hoop.x - dir * (RIM_R + 0.012), y: hoop.y }
  if (t < RIM_AT) {
    const k = phase(t, SHOOT, RIM_AT)
    return { ...point(spot, under, ease(k)), lift: SLAM * k + Math.sin(Math.PI * k) * 0.06, pose: 'dunk', flip }
  }
  if (!play.made) return { ...under, lift: SLAM * (1 - phase(t, RIM_AT, 0.7)), pose: t < 0.75 ? 'dunk' : 'ready', flip }
  const dip = dunkDip(t)
  const fall = phase(t, 0.8, 0.9)
  const lift = t < 0.8 ? HANG - dip : (HANG - dip) * (1 - fall * fall)
  return { ...under, lift, pose: 'celebrate', flip }
}

const LIVE_BASKETBALL = new Set([...Object.keys(SHOT_TITLES), 'rebound', 'turnover'])
export const PASS = [0.18, 0.34] // an assist leaves the passer's hands, then reaches the shooter
// A rebound with no miss before it replays one: it clanks off the rim, hits
// the floor once, and the rebounder takes it at the top of the bounce and the
// top of his leap. After a miss the ball is already loose, so it rolls on instead
export const REBOUND = { clank: 0.12, floor: 0.36, grab: 0.58, land: 0.68 }
const JUMP = 0.05

function reboundBall(t, hoop, dir, land, grab, afterMiss) {
  if (afterMiss && t < REBOUND.floor) {
    // on from where the miss left it, one low hop
    const k = phase(t, 0, REBOUND.floor)
    return { ...point(missRest(hoop, dir, afterMiss === 'block'), land, k), lift: Math.sin(Math.PI * k) * 0.04 }
  }
  if (t < REBOUND.clank) {
    // the tail of the missed shot, dropping onto the front of the rim
    const from = { x: hoop.x - dir * 0.12, y: hoop.y }
    const front = { x: hoop.x - dir * RIM_R, y: hoop.y }
    const k = phase(t, 0, REBOUND.clank)
    return { ...point(from, front, k), lift: lerp(RIM + 0.12, RIM + 0.01, k * k) }
  }
  if (t < REBOUND.floor) return rimOut(t, REBOUND.clank, hoop, dir, land, REBOUND.floor)
  if (t >= REBOUND.grab) return null
  // up off the floor, slowing to the top where the hands meet it
  const k = phase(t, REBOUND.floor, REBOUND.grab)
  return { ...point(land, grab, k), lift: grab.lift * (1 - (1 - k) ** 2) }
}

const nearest = (cast, at) => cast.reduce((a, b) => (distance(b.home, at) < distance(a.home, at) ? b : a))
const numbered = (jersey) => (jersey ? { jersey } : {})

// When the holder at t took the ball
function heldSince(holders, role, t) {
  let since = 0
  for (const [r, from] of holders) if (r === role && t >= from) since = from
  return since
}

function basketballFrame(play, t) {
  const dur = playDuration(play)
  const spot = play.spot ?? { x: 0.5, y: 0.5 }
  const shot = play.kind in SHOT_TITLES
  const rimSide = playHoop(play, shot)
  const { cast, hoop, attackers } = basketballCast(play, rimSide, spot)
  const dir = attackDir(attackers)
  const flip = dir < 0
  const facing = (x) => hoop.x < x // toward the rim
  const stand = (at, pose = 'ready', face = flip) => () => ({ ...at, pose, flip: face })
  const moves = { actor: stand(spot) }
  let holders = [['actor', 0]]
  let ball = null // loose; otherwise it is carried
  let hold = null // carried by someone other than the holder (a foul's fouled player)
  const release = {} // when a dribbler lets go, so the ball is gathered first
  let passer = null
  let pop = null
  let hits = []
  let dip = 0

  if (shot) {
    const ft = play.kind === 'free-throw'
    const dunk = play.kind === 'dunk'
    passer = play.assisted && !ft ? (cast.some((c) => c.role === 'pg') ? 'pg' : 'w1') : null
    const approach = ft ? spot : { x: spot.x - dir * 0.14, y: lerp(0.5, spot.y, 0.5) }
    const toSpot = (tt) => point(approach, spot, ease(phase(tt, 0, SHOOT)))
    const shooter = (tt) => {
      if (tt < SHOOT) return { ...toSpot(tt), pose: ft ? 'ready' : passer && tt < PASS[1] ? 'run' : 'dribble', flip }
      if (dunk) return dunker(play, tt, { hoop, dir, flip, spot })
      return { ...spot, pose: tt > 0.8 && play.made ? 'celebrate' : 'shoot', flip }
    }
    // with a passer both numbers show, so the assist reads player to player
    moves.actor = (tt) => ({ ...shooter(tt), ...(passer && numbered(play.player?.jersey)) })
    release.actor = SHOOT
    if (dunk && t >= RIM_AT) {
      ball = play.made ? dropThrough(t, RIM_AT, hoop, dir) : rimOut(t, RIM_AT, hoop, dir)
      hits = [play.made ? { at: RIM_AT, net: 1.8, board: 3 } : { at: RIM_AT, net: 0.3, board: 1.5 }]
      dip = play.made ? dunkDip(t) : 0
    } else if (!dunk && t >= RELEASE) {
      ball = shotBall(play, t, hoop, dir, handsSpot(shooter(RELEASE)))
      if (!play.blocked) hits = [play.made ? { at: RIM_AT + 0.01, net: 1, board: 1 } : { at: RIM_AT, net: 0.25, board: 0.8 }]
    }
    if (passer) {
      const at = cast.find((c) => c.role === passer).home
      moves[passer] = (tt) => ({ ...at, pose: tt >= PASS[0] - 0.03 && tt < PASS[1] ? 'pass' : 'ready', flip, ...numbered(play.assister?.jersey) })
      holders = [[passer, 0], ['actor', PASS[1], PASS[0]]]
      if (t >= PASS[0] && t < PASS[1]) ball = chestPass(handsSpot(moves[passer](PASS[0])), handsSpot(shooter(PASS[1])), phase(t, PASS[0], PASS[1]))
    }
    if (!play.made && t > RIM_AT) pop = popup(play.blocked ? 'BLOCKED!' : 'MISS', hoop, 'muted')
  } else if (play.kind === 'rebound') {
    const from = { x: clamp01(spot.x - dir * 0.1), y: spot.y }
    // a defensive board goes back up the floor
    const out = { x: spot.x - dir * 0.12, y: lerp(spot.y, 0.5, 0.4) }
    // after a miss the ball is already loose, so he chases it from the start
    const set = play.afterMiss ? 0 : 0.16
    moves.actor = (tt) => {
      if (tt < set) return { ...from, pose: 'ready', flip: facing(from.x) }
      if (tt < 0.48) return { ...point(from, spot, ease(phase(tt, set, 0.48))), pose: 'run', flip: facing(from.x) }
      if (tt < REBOUND.land) return { ...spot, lift: Math.sin(Math.PI * phase(tt, 0.48, REBOUND.land)) * JUMP, pose: 'rebound', flip: facing(spot.x) }
      if (play.offensive || tt < 0.75) return { ...spot, pose: 'ready', flip: facing(spot.x) }
      return { ...point(spot, out, ease(phase(tt, 0.75, 1))), pose: 'dribble', flip: dir > 0 }
    }
    const grab = handsSpot(moves.actor(REBOUND.grab))
    ball = reboundBall(t, hoop, dir, point(hoop, grab, 0.6), grab, play.afterMiss)
    // he grows into the ball carrier as it comes off the floor to him
    holders = [['actor', REBOUND.grab, REBOUND.floor]]
    if (!play.afterMiss) hits = [{ at: REBOUND.clank, net: 0.25, board: 0.8 }]
    // beside the leap, toward mid-court, not across the body
    if (t >= REBOUND.grab) pop = popup('REBOUND', { x: spot.x - dir * 0.12, y: spot.y })
  } else if (play.kind === 'turnover') {
    // knocked loose mid-drive; the nearest defender scoops it and goes
    const drive = point(spot, hoop, 0.12)
    const stealer = nearest(cast.filter((c) => c.side !== play.side), spot)
    const pick = point(drive, stealer.home, 0.5)
    const away = { x: pick.x - dir * 0.12, y: pick.y }
    moves.actor = (tt) => (tt < 0.4 ? { ...point(spot, drive, ease(phase(tt, 0, 0.4))), pose: 'dribble', flip: facing(spot.x) } : { ...drive, pose: 'ready', flip: facing(spot.x) })
    moves[stealer.role] = (tt) => {
      if (tt < 0.4) return { ...stealer.home, pose: 'ready', flip: stealer.flip }
      if (tt < 0.55) return { ...point(stealer.home, pick, ease(phase(tt, 0.4, 0.55))), pose: 'run', flip: pick.x < stealer.home.x }
      return { ...point(pick, away, ease(phase(tt, 0.55, 1))), pose: 'dribble', flip: dir > 0 }
    }
    holders = [['actor', 0], [stealer.role, 0.55, 0.4]]
    release.actor = 0.4
    if (t >= 0.4 && t < 0.55) {
      const a = handsSpot({ ...drive, pose: 'dribble', flip: facing(spot.x) })
      const b = handsSpot({ ...pick, pose: 'dribble', flip: dir > 0 })
      const k = phase(t, 0.4, 0.55)
      // one bounce off the floor on the way
      ball = { ...point(a, b, k), lift: lerp(a.lift, b.lift, k) * (1 - Math.sin(Math.PI * k)) }
    }
    if (t > 0.4) pop = popup('TURNOVER', spot, 'alert')
  } else if (play.kind === 'foul') {
    const fouled = nearest(cast.filter((c) => c.side !== play.side), spot)
    moves[fouled.role] = stand(fouled.home, 'ready', fouled.flip)
    hold = fouled.role
    if (t > FOUL_CALL) pop = popup('FOUL', spot, 'flag')
  }

  const carrier = ball ? null : (hold ?? holderAt(holders, t))
  const focus = ball ?? moves[carrier]?.(t) ?? spot
  const live = LIVE_BASKETBALL.has(play.kind) && play.kind !== 'free-throw'
  // defenders sag toward the ball, the offense barely; covering ground is a run
  const pull = (c, tt) => (live ? (c.side === attackers ? 0.08 : 0.3) * ease(phase(tt, 0, 0.8)) : 0)
  const drift = (c) => {
    const moving = (pull(c, t) - pull(c, t - 0.02)) * distance(c.home, focus) > 0.0005
    return { ...point(c.home, focus, pull(c, t)), pose: moving ? 'run' : 'ready', flip: moving ? focus.x < c.home.x : c.flip }
  }
  const players = assemble({ sport: 'basketball', cast, moves, holders, t, drift })
  if (!ball) {
    const since = hold ? 0 : heldSince(holders, carrier, t)
    ball = carried(players.find((p) => p.role === carrier), (t - since) * dur, ((release[carrier] ?? Infinity) - since) * dur)
  }

  return {
    actor: players.find((p) => p.role === 'actor'),
    players,
    ball,
    carrier,
    passer,
    popup: pop,
    banner: banner(play, t, SHOT_TITLES[play.kind] ?? 'BUCKET!'),
    markers: {},
    hoop: hoopState(rimSide, hits, t, dip),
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

const MOVE_POSE = { football: 'run', basketball: 'run' }
// Sports whose ball is simulated: its carrier dribbles over and the ball goes too
const CARRY_POSE = { basketball: 'dribble' }

const isBig = (p) => (p.size ?? 1) >= 1
const ballGap = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, (b.lift ?? 0) - (a.lift ?? 0))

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
  const next = frameAt(sport, play, 0)
  const pairs = pairUp(from.players, next.players)
  const gaps = next.players.map((p, i) => distance(pairs[i], p))
  // a ball left lying elsewhere has to be fetched even if nobody else moves
  if (CARRY_POSE[sport] && from.ball && next.ball) gaps.push(ballGap(from.ball, next.ball))
  const gap = Math.max(0, ...gaps)
  if (gap < 0.005) return 0
  return Math.round(Math.min(900, 250 + gap * 900))
}

// The next carrier picks the ball up early and dribbles on a beat timed back
// from the snap, so it is in the palm as the play starts; a loose ball flies
function handoffBall(from, play, next, players, k) {
  const holder = players.find((p) => p.role === next.carrier)
  const left = (1 - k) * handoffDuration('basketball', from, play)
  const target = holder ? carried(holder, -left, 0) : next.ball
  if (!from.ball) return target
  const w = holder ? ease(phase(k, 0, 0.45)) : ease(k)
  // a ball that barely moves rolls rather than hops
  const hop = 0.05 * Math.min(1, ballGap(from.ball, next.ball) / 0.1)
  return { ...point(from.ball, target, w), lift: lerp(from.ball.lift, target.lift, w) + Math.sin(Math.PI * w) * hop }
}

export function handoffFrame(sport, from, play, k) {
  const next = frameAt(sport, play, 0)
  if (!next?.players || !MOVE_POSE[sport] || !from?.players) return next
  k = clamp01(k)
  const m = ease(k)
  const pairs = pairUp(from.players, next.players)
  const carry = CARRY_POSE[sport]
  const players = next.players.map((p, i) => {
    const a = pairs[i]
    const moving = distance(a, p) > 0.002 && k < 1
    const pose = !moving ? p.pose : carry && p.role === next.carrier ? carry : MOVE_POSE[sport]
    return {
      ...p,
      ...point(a, p, m),
      lift: (a.lift ?? 0) * (1 - m),
      size: lerp(a.size ?? p.size, p.size, m),
      pose,
      flip: moving ? p.x < a.x : p.flip,
    }
  })
  const frame = { ...next, players, actor: players[next.players.indexOf(next.actor)], trail: null }
  if (carry) frame.ball = handoffBall(from, play, next, players, k)
  return frame
}

// Replay time per play: scores and picks linger so the celebration lands
export function playDuration(play) {
  if (!play) return 0
  if (celebrates(play)) return 3200
  if (play.kind === 'timeout' || play.kind === 'end-period') return 700
  return 1700
}

// How far into its playDuration a play runs before the next one starts: a
// miss moves on as the ball lands, rather than leaving it lying there
export function playEnd(sport, play) {
  const miss = sport === 'basketball' && play?.kind in SHOT_TITLES && play.made === false
  return miss ? MISS_END : 1
}

// Pause on the final frame after a score or pick. Rarer scores get longer, and speed
// only shortens it to a floor that is still readable.
const SCORE_HOLDS = {
  football: { base: 2500, min: 1800 },
  baseball: { base: 2000, min: 1400 },
}

export function scoreHold(sport, play, speed) {
  const hold = SCORE_HOLDS[sport]
  if (!celebrates(play) || !hold) return 0
  return Math.max(hold.min, hold.base / speed)
}

// Basketball scores every few possessions, so buckets and whistles only pause
// the replay briefly; the visitor can set how long (ms, not scaled by speed)
export const DEFAULT_PAUSE = 500

// Where in a basketball play the clock stops: the ball through the net, or the whistle
function clockStopsAt(sport, play) {
  if (sport !== 'basketball' || !play) return null
  if (play.scoring) return SCORE_AT
  if (play.kind === 'foul') return FOUL_AT
  return null
}

// How far into its playDuration a play runs, then how long (ms) it sits before the next
export function playStop(sport, play, speed, pause = DEFAULT_PAUSE) {
  const at = clockStopsAt(sport, play)
  if (at !== null) return { end: at, hold: pause }
  return { end: playEnd(sport, play), hold: scoreHold(sport, play, speed) }
}
