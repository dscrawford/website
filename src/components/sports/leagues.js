// Display order and labels for the leagues the server tracks
// (server/src/config.js LEAGUES); keys double as URL segments
export const LEAGUES = Object.freeze([
  { key: 'nfl', label: 'NFL', short: 'NFL' },
  { key: 'ncaaf', label: 'NCAAF', short: 'NCAAF' },
  { key: 'nba', label: 'NBA', short: 'NBA' },
  { key: 'cbb', label: 'College Basketball', short: 'CBB' },
  { key: 'mlb', label: 'MLB', short: 'MLB' },
])

export const LEAGUE_KEYS = new Set(LEAGUES.map((l) => l.key))

export function leagueLabel(key) {
  return LEAGUES.find((l) => l.key === key)?.label ?? key?.toUpperCase() ?? ''
}

export function teamPath(leagueKey, teamId) {
  return `/sports/teams/${leagueKey}/${teamId}`
}

// College leagues are ranked by polls; pro leagues by their place in the
// division, which the standings page is
export const POLL_LEAGUES = new Set(['ncaaf', 'cbb'])

export function hasPolls(leagueKey) {
  return POLL_LEAGUES.has(leagueKey)
}

export function rankingsPath(leagueKey, date) {
  if (!hasPolls(leagueKey)) return standingsPath(leagueKey)
  return `/sports/rankings/${leagueKey}${date ? `?date=${date}` : ''}`
}

export function standingsPath(leagueKey, season) {
  return `/sports/standings/${leagueKey}${season ? `?season=${season}` : ''}`
}

// Calendar days from the URL: ISO day only, validated as a real date
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

export function isValidDay(value) {
  if (typeof value !== 'string' || !ISO_DAY.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

// Seasons a team page can show: this year back through ESPN's reliable
// box-score history
export const SEASON_SPAN = 12

export function seasonOptions(now = new Date()) {
  const current = now.getFullYear()
  return Array.from({ length: SEASON_SPAN }, (_, i) => String(current - i))
}

export function isValidSeason(value, now = new Date()) {
  return typeof value === 'string' && /^\d{4}$/.test(value) && seasonOptions(now).includes(value)
}

// ESPN's season for a day: football spills into Jan/Feb, basketball is
// named by the year it ends, baseball is the calendar year
const SEASON_ROLLOVER = Object.freeze({
  nfl: (y, m) => (m <= 2 ? y - 1 : y),
  ncaaf: (y, m) => (m <= 2 ? y - 1 : y),
  nba: (y, m) => (m >= 8 ? y + 1 : y),
  cbb: (y, m) => (m >= 8 ? y + 1 : y),
})

export function seasonForDate(leagueKey, day) {
  if (!isValidDay(day)) return undefined
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  const roll = SEASON_ROLLOVER[leagueKey]
  return String(roll ? roll(year, month) : year)
}

// A player's game log; no season means the current one, and a category
// (batting, pitching) only applies to MLB
export function playerPath(leagueKey, playerId, { season, category } = {}) {
  const params = new URLSearchParams()
  if (season) params.set('season', season)
  if (category) params.set('category', category)
  const query = params.toString()
  return `/sports/players/${leagueKey}/${playerId}${query ? `?${query}` : ''}`
}
