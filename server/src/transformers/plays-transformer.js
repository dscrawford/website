// Play-by-play from the same untrusted ESPN summary as the box score,
// normalized to groups (a period, half inning or drive) of plays
import { str } from './sanitize.js'
import { replayFields, teamSides, teamColors, roster, footballScorer, footballInterceptor } from './replay-fields.js'

const MAX_PLAYS = 800
const MAX_GROUPS = 80
const MAX_TEXT = 240

// MLB logs every pitch; at-bat results plus baserunning are the readable story
const BASEBALL_EVENTS = new Set(['play-result', 'stolen-base', 'wild-pitch', 'passed-ball', 'fielders-indifference', 'caught-stealing', 'pickoff', 'balk'])

function teamAbbreviations(header) {
  const competitors = header?.competitions?.[0]?.competitors
  const map = new Map()
  if (!Array.isArray(competitors)) return map
  for (const c of competitors) {
    const id = str(c?.team?.id, 16)
    const abbr = str(c?.team?.abbreviation, 8)
    if (id && abbr) map.set(id, abbr)
  }
  return map
}

function score(value) {
  return Number.isFinite(value) ? value : null
}

// The animated replay's fields; `player` is the face for scoring plays and picks
function replayOf(play, text, ctx) {
  if (!ctx) return null
  const { athleteId, assistId, ...fields } = replayFields(ctx.sport, play, ctx.sides) ?? {}
  if (!fields.kind) return null
  const lookup = (id) => (id ? (ctx.players.get(id) ?? null) : null)
  let player = lookup(athleteId)
  // a pick is celebrated like a score, scoring or not, and it's the defender's
  if (ctx.sport === 'football' && fields.kind === 'interception') {
    player = footballInterceptor(text, ctx.players, play.participants)
  } else if (!player && ctx.sport === 'football' && play.scoringPlay === true && fields.kind !== 'safety') {
    // a safety's text names the tackled ball carrier, not a scorer
    player = footballScorer(text, fields.via, ctx.players)
  }
  // only basketball names a passer
  return { ...fields, player, ...(assistId !== undefined && { assister: lookup(assistId) }) }
}

function transformPlay(play, teams, { clock, team, ctx } = {}) {
  if (!play || typeof play !== 'object') return null
  const text = str(play.text, MAX_TEXT)
  if (!text) return null
  return {
    replay: replayOf(play, text, ctx),
    id: str(play.id, 32),
    text,
    clock: clock === undefined ? str(play.clock?.displayValue, 12) : clock,
    team: teams.get(str(play.team?.id, 16)) ?? team ?? null,
    awayScore: score(play.awayScore),
    homeScore: score(play.homeScore),
    scoring: play.scoringPlay === true,
  }
}

function quarter(number) {
  if (!Number.isInteger(number) || number < 1) return null
  return number <= 4 ? `Q${number}` : number === 5 ? 'OT' : `${number - 4}OT`
}

// Plays carry no team; the drive gives the offense, but a return or
// defensive score belongs to the team scoringPlays names
function scoringTeams(scoringPlays) {
  const map = new Map()
  if (!Array.isArray(scoringPlays)) return map
  for (const p of scoringPlays) {
    const id = str(p?.id, 32)
    const abbr = str(p?.team?.abbreviation, 8)
    if (id && abbr) map.set(id, abbr)
  }
  return map
}

function footballGroups(drives, teams, scorers, ctx) {
  const list = [...(Array.isArray(drives?.previous) ? drives.previous : [])]
  const current = drives?.current
  if (current && !list.some((d) => d?.id && d.id === current.id)) list.push(current)
  return list.map((drive) => {
    if (!drive || typeof drive !== 'object') return null
    const team = str(drive.team?.abbreviation, 8)
    const result = str(drive.displayResult, 32)
    const plays = (Array.isArray(drive.plays) ? drive.plays : []).map((p) => {
      const q = quarter(p?.period?.number)
      const c = str(p?.clock?.displayValue, 12)
      return transformPlay(p, teams, { clock: [q, c].filter(Boolean).join(' ') || null, team: scorers.get(str(p?.id, 32)) ?? team, ctx })
    })
    return {
      title: [team, result].filter(Boolean).join(' · ') || 'Drive',
      subtitle: str(drive.description, 64),
      team,
      plays,
    }
  })
}

// Consecutive plays sharing a period key form one group
function periodGroups(plays, teams, sport, ctx) {
  const groups = []
  for (const play of plays) {
    if (sport === 'baseball' && !BASEBALL_EVENTS.has(play?.type?.type)) continue
    const period = play?.period
    const label = str(period?.displayValue, 32) || (period?.number ? `Period ${period.number}` : 'Game')
    const title = sport === 'baseball' && str(period?.type, 8) ? `${str(period.type, 8)} ${label}` : label
    const out = transformPlay(play, teams, sport === 'baseball' ? { clock: null, ctx } : { ctx })
    if (!out) continue
    if (groups.at(-1)?.title !== title) groups.push({ title, subtitle: null, team: null, plays: [] })
    groups.at(-1).plays.push(out)
  }
  return groups
}

function deepFreeze(value) {
  if (value && typeof value === 'object') Object.values(value).forEach(deepFreeze)
  return Object.freeze(value)
}

// Keep the latest plays when over budget: a live viewer wants the end
function cap(groups) {
  let budget = MAX_PLAYS
  const kept = []
  for (let i = groups.length - 1; i >= 0 && budget > 0 && kept.length < MAX_GROUPS; i--) {
    const group = groups[i]
    if (!group) continue
    const plays = group.plays.filter(Boolean).slice(-budget)
    if (plays.length === 0) continue
    budget -= plays.length
    kept.unshift(Object.freeze({ ...group, plays: Object.freeze(plays.map(deepFreeze)) }))
  }
  return kept
}

export function transformPlays(raw, sport) {
  if (!raw || typeof raw !== 'object') return null
  const teams = teamAbbreviations(raw.header)
  const ctx = { sport, sides: teamSides(raw.header), players: roster(raw.boxscore) }
  const groups =
    sport === 'football'
      ? footballGroups(raw.drives, teams, scoringTeams(raw.scoringPlays), ctx)
      : Array.isArray(raw.plays)
        ? periodGroups(raw.plays, teams, sport, ctx)
        : []
  const kept = cap(groups)
  if (!kept.length) return null
  const colors = teamColors(raw.header)
  return Object.freeze({ groups: Object.freeze(kept), ...(colors && { colors: deepFreeze(colors) }) })
}
