import { SPORTS, attackDir, hoopFor } from './surfaces.js'

// ESPN has no tracking data, so off-ball players stand in a stock formation
// and drift toward the ball

export const SMALL = { football: 0.4, basketball: 0.6 }

// how long a handoff takes to swap sizes, in play time
const FADE = 0.06

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const clamp01 = (v) => clamp(v, 0, 1)
const lerp = (a, b, k) => a + (b - a) * k
const smooth = (k) => k * k * (3 - 2 * k)
const point = (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) })

export const other = (side) => (side === 'home' ? 'away' : 'home')

/// The role holding the ball at t; `holders` is [[role, from, thrownAt?], ...] in order
export function holderAt(holders, t) {
  let role = null
  for (const [r, from] of holders) if (t >= from) role = r
  return role
}

/// 0..1, how much `role` has the ball: it grows on a catch and shrinks on a
/// throw. A holder with `thrownAt` grows over the whole flight instead.
export function holdWeight(holders, role, t) {
  const rise = ([, from, thrownAt]) => {
    if (from <= 0) return 1
    if (thrownAt != null && thrownAt < from) return smooth(clamp01((t - thrownAt) / (from - thrownAt)))
    return smooth(clamp01((t - from) / FADE))
  }
  let w = 0
  holders.forEach((holder, i) => {
    if (holder[0] !== role) return
    const next = holders[i + 1]
    w = Math.max(w, rise(holder) * (next ? 1 - rise(next) : 1))
  })
  return w
}

/// Every player as drawable data: scripted `moves` win, the rest drift
export function assemble({ sport, cast, moves, holders, t, drift }) {
  const small = SMALL[sport] ?? 1
  return cast.map((c) => {
    const state = moves[c.role]?.(t) ?? drift(c)
    return { role: c.role, side: c.side, lift: 0, ...state, size: lerp(small, 1, holdWeight(holders, c.role, t)) }
  })
}

// ---- football --------------------------------------------------------------

const [GOAL_A, GOAL_B] = SPORTS.football.goalLines
export const YARD = (GOAL_B - GOAL_A) / 100
const FIELD_Y = [0.13, 0.95] // feet; the small sprites still fit above

// [role, yards downfield of the ball, offset across the field]
const OFFENSE = [
  ['c', -1, 0],
  ['lg', -1, -0.045],
  ['rg', -1, 0.045],
  ['lt', -1, -0.09],
  ['rt', -1, 0.09],
  ['te', -1.5, 0.14],
  ['wr1', -1, -0.32],
  ['wr2', -1, 0.32],
  ['slot', -1.5, -0.21],
  ['qb', -5, 0],
  ['rb', -7, 0.05],
]
const DEFENSE = [
  ['de1', 1, -0.11],
  ['dt1', 1, -0.035],
  ['dt2', 1, 0.035],
  ['de2', 1, 0.11],
  ['lb1', 5, -0.14],
  ['mlb', 5, 0],
  ['lb2', 5, 0.14],
  ['cb1', 7, -0.32],
  ['cb2', 7, 0.32],
  ['fs', 13, -0.12],
  ['ss', 12, 0.12],
]

// The kicking team spreads across the field; the return team sets up downfield
const KICKOFF = [
  ['k', -4, 0],
  ...[-0.38, -0.3, -0.22, -0.14, -0.06, 0.06, 0.14, 0.22, 0.3, 0.38].map((dy, i) => [`cov${i}`, -1, dy]),
]
const RETURN = (deep) => [
  ...[-0.3, -0.15, 0, 0.15, 0.3].map((dy, i) => [`fl${i}`, 12, dy]),
  ...[-0.2, 0, 0.2].map((dy, i) => [`ml${i}`, (12 + deep) / 2, dy]),
  ['up1', deep - 6, -0.12],
  ['up2', deep - 6, 0.12],
  ['ret', deep, 0],
]

const FOOTBALL_SHIFTS = {
  punt: { qb: ['p', -14, 0], rb: ['pp', -5, 0.04] },
  'field-goal': { qb: ['k', -7, 0], rb: ['h', -7, 0.035], wr1: ['wr1', -1, -0.18], wr2: ['wr2', -1, 0.18] },
}
FOOTBALL_SHIFTS['extra-point'] = FOOTBALL_SHIFTS['field-goal']

/// Both teams lined up for `play`; the ball is at `s`, `deep` is yards to the catch
export function footballCast(play, s, dir, deep = 0) {
  const off = play.side
  const def = other(off)
  const flip = dir < 0
  const place = (side, facing) => ([role, yards, dy]) => ({
    role,
    side,
    flip: facing,
    home: { x: s.x + dir * yards * YARD, y: clamp(s.y + dy, ...FIELD_Y) },
  })
  if (play.kind === 'kickoff') {
    return [...KICKOFF.map(place(off, flip)), ...RETURN(deep).map(place(def, !flip))]
  }
  const shift = FOOTBALL_SHIFTS[play.kind] ?? {}
  const offense = OFFENSE.map((row) => shift[row[0]] ?? row)
  const defense = play.kind === 'punt' ? DEFENSE.map((row) => (row[0] === 'fs' ? ['ret', deep, 0] : row)) : DEFENSE
  return [...offense.map(place(off, flip)), ...defense.map(place(def, !flip))]
}

// ---- basketball ------------------------------------------------------------

const COURT_Y = [0.17, 0.95]
// [role, distance out from the rim, offset across]
const HALF_COURT = [
  ['pg', 0.28, 0],
  ['w1', 0.2, -0.28],
  ['w2', 0.2, 0.28],
  ['c1', 0.05, -0.38],
  ['post', 0.08, 0.14],
]
// Lined up on the lane for a free throw; the rest wait up top
const LANE = {
  offense: [['l2', 0.12, -0.12], ['l3', 0.12, 0.12], ['l5', 0.17, 0.12], ['top', 0.4, 0]],
  defense: [['l0', 0.07, -0.12], ['l1', 0.07, 0.12], ['l4', 0.17, -0.12], ['top1', 0.38, -0.2], ['top2', 0.38, 0.2]],
}

/// The hoop a play happens at: shots go at the shooter's rim, the rest where they were
export function playHoop(play, shot) {
  if (shot) return play.side === 'home' ? 'right' : 'left'
  return (play.spot?.x ?? 0.5) >= 0.5 ? 'right' : 'left'
}

/// Five on five around `hoopSide`; the actor takes the nearest slot on their team
export function basketballCast(play, hoopSide, spot) {
  const attackers = hoopSide === 'right' ? 'home' : 'away'
  const hoop = hoopFor(attackers)
  const dir = attackDir(attackers)
  const defenders = other(attackers)
  const place = (side, guard) => ([role, out, dy]) => {
    let home = { x: hoop.x - dir * out, y: clamp(hoop.y + dy, ...COURT_Y) }
    // a defender sits between their man and the rim
    if (guard) home = point(home, hoop, 0.28)
    const defending = side === defenders
    return { role: defending ? `d-${role}` : role, side, flip: defending ? dir > 0 : dir < 0, home }
  }
  const cast =
    play.kind === 'free-throw'
      ? [...LANE.offense.map(place(attackers, false)), ...LANE.defense.map(place(defenders, false))]
      : [...HALF_COURT.map(place(attackers, false)), ...HALF_COURT.map(place(defenders, true))]
  if (play.kind === 'free-throw') return { cast: [...cast, { role: 'actor', side: attackers, flip: dir < 0, home: spot }], hoop, attackers }
  // the actor stands in for whoever on their team was nearest the play
  const mates = cast.filter((c) => c.side === play.side)
  const dist = (c) => (c.home.x - spot.x) ** 2 + (c.home.y - spot.y) ** 2
  const taken = mates.reduce((a, b) => (dist(b) < dist(a) ? b : a))
  return {
    cast: [...cast.filter((c) => c !== taken), { role: 'actor', side: play.side, flip: taken.flip, home: spot }],
    hoop,
    attackers,
  }
}
