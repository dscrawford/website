// ESPN athlete search, bio and game log payloads: untrusted upstream, so
// every field is picked, bounded and sanitized here
import { str, safeLogo } from './sanitize.js'
import { seasonSummary } from './season-summary.js'
import { LEAGUES, PLAYER_ID_PATTERN, TEAM_ID_PATTERN, GAME_ID_PATTERN, PLAYER_SEARCH_LIMIT, PLAYER_CATEGORIES } from '../config.js'

const LEAGUE_BY_SLUG = new Map(LEAGUES.map((l) => [`${l.sport}/${l.league}`, l.key]))
const MAX_COLUMNS = 24
const MAX_GAMES = 200
const MAX_SECTIONS = 6
const MAX_SEASONS = 40

const id = (value, pattern) => {
  const s = str(value, 12)
  return s && pattern.test(s) ? s : null
}

const cells = (values, max = 16) =>
  Array.isArray(values) ? values.slice(0, MAX_COLUMNS).map((v) => str(v, max) ?? '') : []

function team(raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = str(raw.displayName)
  const teamId = id(raw.id, TEAM_ID_PATTERN)
  if (!name || !teamId) return null
  return {
    id: teamId,
    name,
    abbreviation: str(raw.abbreviation, 8) || '',
    logo: safeLogo(raw.logo ?? raw.logos?.[0]?.href),
  }
}

// A name search: players in the leagues we track, best match first
export function transformPlayerSearch(raw) {
  const items = Array.isArray(raw?.items) ? raw.items : []
  const out = []
  for (const item of items) {
    if (out.length >= PLAYER_SEARCH_LIMIT) break
    if (!item || typeof item !== 'object' || item.type !== 'player') continue
    const league = LEAGUE_BY_SLUG.get(`${item.sport}/${item.league}`)
    const playerId = id(item.id, PLAYER_ID_PATTERN)
    const name = str(item.displayName)
    if (!league || !playerId || !name) continue
    const rel = Array.isArray(item.teamRelationships) ? item.teamRelationships.find((r) => r?.type === 'team') : null
    out.push({
      id: playerId,
      name,
      league,
      position: str(item.position?.abbreviation, 8),
      headshot: safeLogo(item.headshot?.href),
      team: team(rel?.core),
    })
  }
  return out
}

export function transformAthlete(raw) {
  const a = raw?.athlete
  const name = str(a?.displayName) || str(a?.fullName)
  if (!name) return null
  return {
    name,
    jersey: str(a.jersey, 4),
    position: str(a.position?.abbreviation, 8),
    headshot: safeLogo(a.headshot?.href),
    team: team(a.team),
  }
}

function filter(raw, name) {
  return Array.isArray(raw?.filters) ? raw.filters.find((f) => f?.name === name) : undefined
}

function sectionType(name) {
  const n = name.toLowerCase()
  if (n.includes('preseason')) return 'pre'
  if (n.includes('postseason') || n.includes('playoff')) return 'post'
  return 'regular'
}

function game(event, stats) {
  const gameId = id(event.id, GAME_ID_PATTERN)
  if (!gameId) return null
  const teamId = str(event.team?.id, 12)
  const home = teamId ? teamId === str(event.homeTeamId, 12) : event.atVs === 'vs'
  const homeScore = str(event.homeTeamScore, 4)
  const awayScore = str(event.awayTeamScore, 4)
  const result = str(event.gameResult, 1)
  return {
    id: gameId,
    date: str(event.gameDate, 32),
    home,
    opponent: team(event.opponent) ?? { id: null, name: '', abbreviation: str(event.opponent?.abbreviation, 8) || '', logo: null },
    result: result && /^[WLT]$/.test(result) ? result : null,
    teamScore: home ? homeScore : awayScore,
    opponentScore: home ? awayScore : homeScore,
    note: str(event.eventNote, 64),
    stats: cells(stats),
  }
}

// ESPN groups games by season type then month; flattened newest-first per
// season type, preseason dropped
export function transformGamelog(raw) {
  const events = raw?.events && typeof raw.events === 'object' ? raw.events : {}
  const seasonFilter = filter(raw, 'season')
  const categoryFilter = filter(raw, 'category')
  const seasons = (Array.isArray(seasonFilter?.options) ? seasonFilter.options : [])
    .slice(0, MAX_SEASONS)
    .map((o) => ({ value: str(o?.value, 4), label: str(o?.displayValue, 16) || str(o?.value, 4) }))
    .filter((o) => o.value && /^\d{4}$/.test(o.value))
  const categories = (Array.isArray(categoryFilter?.options) ? categoryFilter.options : [])
    .map((o) => str(o?.value, 16))
    .filter((c) => PLAYER_CATEGORIES.includes(c))
  const category = str(categoryFilter?.value, 16)

  const labels = cells(raw?.labels)
  const names = Array.isArray(raw?.names) ? raw.names.slice(0, MAX_COLUMNS).map((n) => str(n, 32)) : []
  const sections = []
  for (const type of Array.isArray(raw?.seasonTypes) ? raw.seasonTypes.slice(0, MAX_SECTIONS) : []) {
    const name = str(type?.displayName) || 'Season'
    const kind = sectionType(name)
    if (kind === 'pre') continue
    const games = []
    for (const cat of Array.isArray(type?.categories) ? type.categories : []) {
      if (cat?.type === 'total') continue
      for (const row of Array.isArray(cat?.events) ? cat.events : []) {
        if (games.length >= MAX_GAMES) break
        const event = Object.hasOwn(events, row?.eventId) ? events[row.eventId] : null
        const g = event && typeof event === 'object' ? game(event, row.stats) : null
        if (g) games.push(g)
      }
    }
    games.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))
    if (games.length > 0) sections.push({ name, type: kind, games, summary: seasonSummary(type, games, labels, names) })
  }

  return {
    season: seasons.length > 0 ? str(seasonFilter.value, 4) : null,
    seasons,
    category: categories.includes(category) ? category : null,
    categories,
    labels,
    descriptions: cells(raw?.displayNames, 64),
    sections,
  }
}
