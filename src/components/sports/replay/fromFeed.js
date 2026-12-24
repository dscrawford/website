import { attackDir, hoopFor } from './surfaces.js'

// The box score's play groups (server plays-transformer) as replay plays on
// surface coordinates; unclassified plays still list, with an idle player.

const other = (side) => (side === 'home' ? 'away' : 'home')

function lane(id) {
  let h = 0
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return 0.38 + (h % 25) / 100
}

// ---- basketball: ESPN feet → court fractions ---------------------------------

const FT_PER_X = 0.01 // the court art spans ~0.94 of the image for 94 ft
const RIM_FT = 5.25
const DEFAULT_SHOT_FT = { dunk: 6, layup: 7, jumper: 17, three: 27, 'free-throw': 19 }

function courtSpot(feet, basketSide) {
  const hoop = hoopFor(basketSide)
  const dir = attackDir(basketSide)
  const across = basketSide === 'home' ? feet.x / 50 : 1 - feet.x / 50
  return { x: hoop.x - dir * Math.max(0, feet.y - RIM_FT) * FT_PER_X, y: 0.05 + across * 0.9 }
}

const SHOTS = new Set(['dunk', 'layup', 'jumper', 'three', 'free-throw'])

// How the play before left the ball, for a rebound to pick up: off the rim or
// swatted away. Substitutions come in between; anything else live does not
function looseBall(last) {
  if (!last || !SHOTS.has(last.kind) || last.made !== false) return null
  return last.blocked ? 'block' : 'rim'
}

function basketballPlay(r, side, last) {
  // where the action happened: rebounds and fouls are at the other team's rim
  const basket = r.kind === 'foul' || (r.kind === 'rebound' && !r.offensive) ? other(side) : side
  let spot = r.spot && r.kind !== 'free-throw' ? courtSpot(r.spot, basket) : null
  spot ??= courtSpot({ x: 25, y: DEFAULT_SHOT_FT[r.kind] ?? 10 }, basket)
  return { spot, made: r.made, blocked: r.blocked, assisted: r.assisted === true, assister: r.assister ?? null, offensive: r.offensive === true, ...(r.kind === 'rebound' && { afterMiss: looseBall(last) }) }
}

// ---- baseball: hit direction → diamond fractions -----------------------------

const FIELD_SPOTS = {
  left: { x: 0.25, y: 0.3 },
  'left center': { x: 0.36, y: 0.2 },
  center: { x: 0.5, y: 0.17 },
  'right center': { x: 0.64, y: 0.2 },
  right: { x: 0.75, y: 0.3 },
  shortstop: { x: 0.4, y: 0.5 },
  third: { x: 0.32, y: 0.62 },
  second: { x: 0.6, y: 0.5 },
  first: { x: 0.68, y: 0.62 },
  pitcher: { x: 0.5, y: 0.66 },
  catcher: { x: 0.5, y: 0.84 },
}
const PLATE = { x: 0.5, y: 0.887 }

function baseballPlay(r) {
  let hit = FIELD_SPOTS[r.field] ?? (r.kind === 'out' ? FIELD_SPOTS.shortstop : FIELD_SPOTS.center)
  if (r.kind === 'home-run') {
    // carry it past the wall along the same line
    hit = { x: PLATE.x + (hit.x - PLATE.x) * 1.4, y: Math.max(0.03, PLATE.y + (hit.y - PLATE.y) * 1.4) }
  }
  return { hit, fly: r.fly, onBase: r.onBase }
}

// ---- football ------------------------------------------------------------------

function footballPlay(r, prevEnd) {
  const start = r.start ?? prevEnd ?? 50
  return { start, end: r.end ?? start, down: r.down, distance: r.distance, via: r.via, made: r.made }
}

export function fromFeed(feed, sport, teams) {
  const groups = []
  const plays = []
  let prevEnd = null
  let last = null // the last basketball play that was not a substitution
  let score = { home: 0, away: 0 }
  for (const group of Array.isArray(feed?.groups) ? feed.groups : []) {
    const g = groups.push({ title: group.title, subtitle: group.subtitle ?? null }) - 1
    for (const play of group.plays ?? []) {
      const r = play.replay ?? {}
      const side = r.side ?? (play.team === teams.away ? 'away' : 'home')
      const next = { home: play.homeScore ?? score.home, away: play.awayScore ?? score.away }
      const gained = { home: next.home - score.home, away: next.away - score.away }
      const scorer = gained.home > 0 ? 'home' : gained.away > 0 ? 'away' : side
      score = next
      const base = {
        id: `${plays.length}:${play.id ?? ''}`,
        group: g,
        text: play.text,
        clock: play.clock ?? null,
        where: sport === 'football' ? play.clock : [group.title, play.clock].filter(Boolean).join(' · '),
        team: play.team ?? null,
        side,
        scorer,
        kind: r.kind ?? 'other',
        player: r.player ?? null,
        homeScore: next.home,
        awayScore: next.away,
        scoring: play.scoring ? { points: Math.max(gained.home, gained.away) } : null,
        // a drive stays on one row, so each play starts where the last one's trail ended;
        // keyed on the offense, not the title, which gains the result when the drive ends
        lane: lane(sport === 'football' ? `${g}:${group.team ?? group.title}` : (play.id ?? plays.length)),
      }
      let fields = {}
      if (sport === 'football') {
        fields = footballPlay(r, prevEnd)
        prevEnd = fields.end
      } else if (sport === 'basketball') {
        fields = basketballPlay(r, side, last)
        if (r.kind !== 'substitution') last = r
      }
      else if (sport === 'baseball') fields = baseballPlay(r)
      plays.push({ ...base, ...fields })
    }
  }
  return { groups, plays }
}

// Dead-ball events: listed, but nothing happens on the field to animate
const STOPPAGES = new Set(['substitution', 'timeout', 'end-period', 'coin-toss'])
const animates = (play) => !STOPPAGES.has(play.kind)

// The replay steps over stoppages; `stepOf` sends each listed play to the
// animated one it leads into, or the last one before it at the very end
export function reel(plays) {
  const steps = plays.flatMap((play, i) => (animates(play) ? [i] : []))
  if (steps.length === 0) return { steps: plays.map((_, i) => i), stepOf: plays.map((_, i) => i) }
  const stepOf = []
  let step = 0
  plays.forEach((_, i) => {
    while (step < steps.length - 1 && steps[step] < i) step++
    stepOf.push(step)
  })
  return { steps, stepOf }
}
