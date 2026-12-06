import { LEAGUES, DATE_CACHE_TTL_SECONDS, STANDINGS_CACHE_TTL_SECONDS, RETAIN_TTL_SECONDS } from '../config.js'
import { isValidSeason, isPastSeason } from './dates.js'
import { fetchStandings } from './espn-client.js'
import { transformStandings } from '../transformers/standings-transformer.js'
import { swr, refresh } from './swr.js'

const LEAGUE_BY_KEY = new Map(LEAGUES.map((l) => [l.key, l]))

async function fetchCurrentOrSeason(cfg, season) {
  const raw = await fetchStandings(cfg.sport, cfg.league, cfg.standingsLevel, season)
  if (!raw) return null
  return { ...transformStandings(raw, cfg.key), fetchedAt: new Date().toISOString() }
}

// Current standings when `season` is omitted, otherwise that year's final.
// The current table is kept warm by the refresher and served stale while
// it re-fetches.
export async function getStandings(leagueKey, season) {
  const cfg = LEAGUE_BY_KEY.get(leagueKey)
  if (!cfg) return null
  if (season !== undefined && !isValidSeason(season)) return null

  if (!season) {
    return swr(
      `stand:${leagueKey}`,
      { freshSeconds: STANDINGS_CACHE_TTL_SECONDS, retainSeconds: RETAIN_TTL_SECONDS },
      () => fetchCurrentOrSeason(cfg)
    )
  }
  const ttl = isPastSeason(season) ? DATE_CACHE_TTL_SECONDS : STANDINGS_CACHE_TTL_SECONDS
  return swr(`stand:${leagueKey}@${season}`, { freshSeconds: ttl }, () => fetchCurrentOrSeason(cfg, season))
}

// Re-fetch the current standings regardless of the cache (refresher.js)
export function refreshStandings(leagueKey) {
  const cfg = LEAGUE_BY_KEY.get(leagueKey)
  if (!cfg) return Promise.resolve(null)
  return refresh(`stand:${leagueKey}`, RETAIN_TTL_SECONDS, () => fetchCurrentOrSeason(cfg))
}
