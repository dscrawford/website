// Replay fields from the untrusted ESPN summary: only bounded numbers,
// booleans and enum strings. Yard 0 is the home goal line.
import { str, safeLogo } from './sanitize.js'

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null)
const athlete = (id) => (typeof id === 'string' && /^\d{1,12}$/.test(id) ? id : null)

export function teamSides(header) {
  const sides = new Map()
  const competitors = header?.competitions?.[0]?.competitors
  if (!Array.isArray(competitors)) return sides
  for (const c of competitors) {
    const id = str(c?.team?.id ?? c?.id, 16)
    if (id && (c?.homeAway === 'home' || c?.homeAway === 'away')) sides.set(id, c.homeAway)
  }
  return sides
}

// ESPN team colors are bare hex ("0076b6"); they end up in canvas fill styles
function hex(value) {
  return typeof value === 'string' && /^#?[0-9a-f]{6}$/i.test(value) ? `#${value.replace('#', '').toLowerCase()}` : null
}

// { home, away } uniform colors, a side null when ESPN has no color for it
export function teamColors(header) {
  const out = { home: null, away: null }
  const competitors = header?.competitions?.[0]?.competitors
  for (const c of Array.isArray(competitors) ? competitors : []) {
    const color = hex(c?.team?.color)
    if (color && (c?.homeAway === 'home' || c?.homeAway === 'away')) out[c.homeAway] = { color, alternate: hex(c.team.alternateColor) }
  }
  return out.home || out.away ? out : null
}

// Up to three digits, leading zeros kept ("00")
const jersey = (value) => {
  const s = str(value, 4)
  return s && /^\d{1,3}$/.test(s) ? s : null
}

const MAX_ROSTER = 120

// Box-score athletes by id: the name, headshot and number the replay's face icon uses
export function roster(boxscore) {
  const byId = new Map()
  for (const team of Array.isArray(boxscore?.players) ? boxscore.players : []) {
    for (const group of Array.isArray(team?.statistics) ? team.statistics : []) {
      for (const entry of Array.isArray(group?.athletes) ? group.athletes : []) {
        const a = entry?.athlete
        const id = athlete(a?.id)
        const name = str(a?.displayName, 48)
        if (!id || !name || byId.has(id) || byId.size >= MAX_ROSTER) continue
        byId.set(id, { name, headshot: safeLogo(a?.headshot?.href), jersey: jersey(a?.jersey) })
      }
    }
  }
  return byId
}

// Football plays name players as ESPN writes them ("A.St. Brown")
function shortForm(name) {
  const space = name.indexOf(' ')
  return space > 0 ? `${name[0]}.${name.slice(space + 1)}` : null
}

export function footballScorer(text, via, players) {
  if (!text) return null
  const found = []
  for (const player of players.values()) {
    const short = shortForm(player.name)
    const at = short ? text.indexOf(short) : -1
    if (at >= 0) found.push({ at, player })
  }
  found.sort((a, b) => a.at - b.at)
  // a passing score belongs to the receiver, named after the passer
  return (via === 'pass' ? found[1] : null)?.player ?? found[0]?.player ?? null
}

// The defender on a pick: the text names the passer and receiver first, so only
// the name right after "INTERCEPTED by" counts; typed participants back it up
export function footballInterceptor(text, players, participants) {
  const after = text?.match(/intercepted by (.+)/i)?.[1]
  if (after) {
    for (const player of players.values()) {
      if ([shortForm(player.name), player.name].some((n) => n && after.startsWith(n))) return player
    }
  }
  const listed = Array.isArray(participants) ? participants : []
  const id = athlete(listed.find((p) => /intercept/i.test(str(p?.type, 32) ?? ''))?.athlete?.id)
  return (id && players.get(id)) ?? null
}

// ---- football --------------------------------------------------------------

const FOOTBALL_KINDS = {
  5: 'run',
  24: 'pass',
  3: 'incomplete',
  7: 'sack',
  8: 'penalty',
  52: 'punt',
  53: 'kickoff',
  59: 'field-goal',
  60: 'field-goal',
  18: 'field-goal',
  67: 'touchdown',
  68: 'touchdown',
  32: 'touchdown',
  34: 'touchdown',
  39: 'touchdown',
  26: 'interception',
  // "Interception Return Touchdown", a pick six
  36: 'interception',
  63: 'interception',
  9: 'fumble',
  29: 'fumble',
  20: 'safety',
  70: 'coin-toss',
  2: 'end-period',
  65: 'end-period',
  66: 'end-period',
  21: 'timeout',
  74: 'timeout',
  75: 'timeout',
}

// yardsToEndzone is measured for whoever has the ball at that moment
function yardLine(spot, sides) {
  const ytg = num(spot?.yardsToEndzone, 0, 100)
  const side = sides.get(str(spot?.team?.id, 16))
  if (ytg == null || !side) return null
  return side === 'home' ? 100 - ytg : ytg
}

export function footballReplay(play, sides) {
  const typeId = Number(play?.type?.id)
  const kind = FOOTBALL_KINDS[typeId] ?? 'other'
  const side = sides.get(str(play?.start?.team?.id, 16)) ?? null
  const start = yardLine(play?.start, sides)
  let end = yardLine(play?.end, sides)
  if (kind === 'touchdown' && side) end = side === 'home' ? 105 : -5
  if (kind === 'field-goal' && side) end = side === 'home' ? 110 : -10
  // a pick six is run back into the end zone the defense attacks
  if (typeId === 36 && side) end = side === 'home' ? -5 : 105
  const down = num(play?.start?.down, 1, 4)
  return {
    kind,
    side,
    start,
    end,
    down,
    distance: down ? num(play?.start?.distance, 1, 99) : null,
    via: kind === 'touchdown' ? (typeId === 67 ? 'pass' : 'run') : null,
    made: kind === 'field-goal' ? typeId === 59 : null,
    athleteId: null,
  }
}

// ---- basketball ------------------------------------------------------------

function basketballKind(play) {
  const type = str(play?.type?.text, 64) ?? ''
  const text = str(play?.text, 240) ?? ''
  // NBA and college feeds spell types differently ("Layup Shot" / "LayUpShot")
  if (/free ?throw/i.test(type)) return 'free-throw'
  if (play?.shootingPlay === true) {
    if (/dunk/i.test(type)) return 'dunk'
    if (play?.pointsAttempted === 3 || /three point/i.test(text)) return 'three'
    if (/lay ?up|tip|finger roll/i.test(type)) return 'layup'
    return 'jumper'
  }
  if (/rebound/i.test(type)) return 'rebound'
  if (/turnover|steal/i.test(type)) return 'turnover'
  if (/foul/i.test(type)) return 'foul'
  if (/end (period|game)/i.test(type)) return 'end-period'
  if (/time ?out/i.test(type)) return 'timeout'
  if (/substitution/i.test(type)) return 'substitution'
  return 'other'
}

export function basketballReplay(play, sides) {
  const kind = basketballKind(play)
  const assisted = play?.scoringPlay === true && /\bassists?\)/i.test(str(play?.text, 240) ?? '')
  const x = num(play?.coordinate?.x, 0, 50)
  const y = num(play?.coordinate?.y, 0, 94)
  return {
    kind,
    side: sides.get(str(play?.team?.id, 16)) ?? null,
    // feet: x across the court, y out from the shooting team's baseline
    spot: x != null && y != null ? { x, y } : null,
    made: play?.shootingPlay === true ? play?.scoringPlay === true : null,
    blocked: / blocks /i.test(str(play?.text, 240) ?? ''),
    assisted,
    offensive: kind === 'rebound' && /offensive/i.test(str(play?.type?.text, 64) ?? ''),
    athleteId: athlete(play?.participants?.[0]?.athlete?.id),
    // the passer follows the scorer; on a miss that slot is the blocker
    assistId: assisted ? athlete(play?.participants?.[1]?.athlete?.id) : null,
  }
}

// ---- baseball --------------------------------------------------------------

const BASEBALL_RESULTS = [
  [/homered|home run/i, 'home-run'],
  [/tripled/i, 'triple'],
  [/doubled/i, 'double'],
  [/singled/i, 'single'],
  [/walked|hit by pitch|intentionally/i, 'walk'],
  [/struck out/i, 'strikeout'],
  [/out|double play|triple play|sacrifice|reached on/i, 'out'],
]

// Longest names first so "left center" wins over "left"
const FIELDS = ['left center', 'right center', 'left', 'center', 'right', 'shortstop', 'third', 'second', 'first', 'pitcher', 'catcher']

export function baseballReplay(play, sides) {
  const text = str(play?.text, 240) ?? ''
  const kind = BASEBALL_RESULTS.find(([re]) => re.test(text))?.[1] ?? 'other'
  const field = FIELDS.find((f) => new RegExp(`\\b(to|down the|up the|into) (the )?${f}\\b`, 'i').test(text)) ?? null
  const batter = Array.isArray(play?.participants) ? play.participants.find((p) => p?.type === 'batter') : null
  return {
    kind,
    side: sides.get(str(play?.team?.id, 16)) ?? null,
    field,
    fly: /flied|homered|lined|popped|doubled|tripled|fly/i.test(text),
    onBase: [Boolean(play?.onFirst), Boolean(play?.onSecond), Boolean(play?.onThird)],
    athleteId: athlete(batter?.athlete?.id),
  }
}

const BY_SPORT = { football: footballReplay, basketball: basketballReplay, baseball: baseballReplay }

export function replayFields(sport, play, sides) {
  const fn = BY_SPORT[sport]
  return fn ? fn(play, sides) : null
}
