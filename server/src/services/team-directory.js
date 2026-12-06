import { LEAGUES, SEASON_CACHE_TTL_SECONDS } from '../config.js'
import { fetchTeams } from './espn-client.js'
import { transformTeamIndex } from '../transformers/rankings-transformer.js'
import { dedupe } from './inflight.js'
import * as cache from './cache.js'

// { teamId: { abbreviation, name, logo } } for one league, or null when
// ESPN can't be reached; shared with rankings, which resolve team refs by it
export async function getTeamIndex(cfg) {
  const key = `teams:${cfg.key}`
  const hit = await cache.get(key)
  if (hit) return hit
  return dedupe(key, async () => {
    const raw = await fetchTeams(cfg.sport, cfg.league)
    const index = raw ? transformTeamIndex(raw) : null
    if (index) await cache.set(key, index, SEASON_CACHE_TTL_SECONDS)
    return index
  })
}

// Every tracked league's teams, sorted by name, for team search; a league
// ESPN failed on is null so the rest still answer
export async function getTeamDirectory() {
  const lists = await Promise.all(
    LEAGUES.map(async (cfg) => {
      try {
        const index = await getTeamIndex(cfg)
        if (!index) return null
        return Object.entries(index)
          .map(([id, team]) => ({ id, ...team }))
          .sort((a, b) => a.name.localeCompare(b.name))
      } catch {
        return null
      }
    })
  )
  return Object.fromEntries(LEAGUES.map((cfg, i) => [cfg.key, lists[i]]))
}
