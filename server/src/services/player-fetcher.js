import {
  LEAGUES,
  PLAYER_ID_PATTERN,
  PLAYER_QUERY_MIN,
  PLAYER_QUERY_MAX,
  PLAYER_SEARCH_TTL_SECONDS,
  PLAYER_CACHE_TTL_SECONDS,
  PLAYER_CATEGORIES,
  DATE_CACHE_TTL_SECONDS,
  ATHLETE_CACHE_TTL_SECONDS,
} from '../config.js'
import { isValidSeason, isPastSeason } from './dates.js'
import { fetchPlayerSearch, fetchAthlete, fetchGamelog } from './espn-client.js'
import { transformPlayerSearch, transformAthlete, transformGamelog } from '../transformers/player-transformer.js'
import { swr } from './swr.js'

const LEAGUE_BY_KEY = new Map(LEAGUES.map((l) => [l.key, l]))
// Letters (any script), digits and the punctuation names carry
const QUERY_CHARS = /^[\p{L}\p{M}\d .'-]+$/u

// The cache key and ESPN query for a search box value, or null when it is
// too short or carries anything a name would not
export function normalizePlayerQuery(value) {
  if (typeof value !== 'string') return null
  const q = value.trim().replace(/\s+/g, ' ').toLowerCase()
  if (q.length < PLAYER_QUERY_MIN || q.length > PLAYER_QUERY_MAX || !QUERY_CHARS.test(q)) return null
  return q
}

// Players whose names match, fetched only when someone searches
export async function searchPlayers(value) {
  const query = normalizePlayerQuery(value)
  if (!query) return null
  return swr(`psearch:${query}`, { freshSeconds: PLAYER_SEARCH_TTL_SECONDS }, async () => {
    const raw = await fetchPlayerSearch(query)
    if (!raw) return null
    return { query, players: transformPlayerSearch(raw), fetchedAt: new Date().toISOString() }
  })
}

// One player's bio and season game log; the current season when `season`
// is omitted. `category` (batting or pitching) is MLB only.
export async function getPlayer(leagueKey, playerId, season, category) {
  const cfg = LEAGUE_BY_KEY.get(leagueKey)
  if (!cfg || typeof playerId !== 'string' || !PLAYER_ID_PATTERN.test(playerId)) return null
  if (season !== undefined && !isValidSeason(season)) return null
  if (category !== undefined && (cfg.key !== 'mlb' || !PLAYER_CATEGORIES.includes(category))) return null

  const key = `player:${leagueKey}:${playerId}${season ? `@${season}` : ''}${category ? `:${category}` : ''}`
  const ttl = season && isPastSeason(season) ? DATE_CACHE_TTL_SECONDS : PLAYER_CACHE_TTL_SECONDS
  // Cached apart so a bio ESPN failed on is retried rather than held
  const [athlete, log] = await Promise.all([
    swr(`athlete:${leagueKey}:${playerId}`, { freshSeconds: ATHLETE_CACHE_TTL_SECONDS }, async () => {
      const raw = await fetchAthlete(cfg.sport, cfg.league, playerId)
      return raw ? transformAthlete(raw) : null
    }),
    swr(key, { freshSeconds: ttl }, async () => {
      const raw = await fetchGamelog(cfg.sport, cfg.league, playerId, season, category)
      return raw && { ...transformGamelog(raw), fetchedAt: new Date().toISOString() }
    }),
  ])
  if (!log) return null
  return { ...log, league: leagueKey, playerId, athlete }
}
