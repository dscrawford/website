import {
  LEAGUES,
  GAME_ID_PATTERN,
  TEAM_ID_PATTERN,
  SCHEDULE_CACHE_TTL_SECONDS,
  DATE_CACHE_TTL_SECONDS,
  CACHE_TTL_SECONDS,
  RETAIN_TTL_SECONDS,
  BOX_FRESH_SECONDS,
} from '../config.js'
import { isValidDate, isPastDate, isValidSeason, isPastSeason } from './dates.js'
import { fetchScoreboard, fetchSummary, fetchTeamSchedule } from './espn-client.js'
import { transformScoreboard } from '../transformers/game-transformer.js'
import { transformBoxScore } from '../transformers/boxscore-transformer.js'
import { transformPlays } from '../transformers/plays-transformer.js'
import { transformSchedule } from '../transformers/schedule-transformer.js'
import { divisionRanks } from '../transformers/standings-transformer.js'
import { getStandings } from './standings-fetcher.js'
import { swr, refresh } from './swr.js'

const LEAGUE_BY_KEY = new Map(LEAGUES.map((l) => [l.key, l]))

function scoreboardParams(cfg, date) {
  const base = cfg.params ?? ''
  if (!date) return base
  const dates = `dates=${date.replaceAll('-', '')}`
  return base ? `${base}&${dates}` : dates
}

// Pro teams carry their current place in the division; the standings
// only describe today, so past boards are left without
async function withDivisionRanks(cfg, games, date) {
  if (!cfg.standingsLevel || (date && isPastDate(date))) return games
  const standings = await getStandings(cfg.key)
  if (!standings) return games
  const ranks = divisionRanks(standings)
  const ranked = (team) => (team.id && ranks[team.id] ? Object.freeze({ ...team, rank: ranks[team.id] }) : team)
  return Object.freeze(games.map((game) => Object.freeze({ ...game, homeTeam: ranked(game.homeTeam), awayTeam: ranked(game.awayTeam) })))
}

async function fetchBoard(cfg, date) {
  const raw = await fetchScoreboard(cfg.sport, cfg.league, scoreboardParams(cfg, date))
  if (!raw) return null
  return {
    league: cfg.key,
    sport: cfg.sport,
    label: cfg.label,
    ...(date ? { date } : {}),
    games: await withDivisionRanks(cfg, transformScoreboard(raw, cfg.key), date),
    fetchedAt: new Date().toISOString(),
  }
}

// Today's board is kept warm by the refresher and held well past its
// freshness; a dated board is a plain TTL cache entry
function boardPolicy(date) {
  if (!date) return { freshSeconds: CACHE_TTL_SECONDS, retainSeconds: RETAIN_TTL_SECONDS }
  return { freshSeconds: isPastDate(date) ? DATE_CACHE_TTL_SECONDS : CACHE_TTL_SECONDS }
}

const boardKey = (key, date) => (date ? `${key}@${date}` : key)

// Today's board when `date` is omitted; otherwise that calendar day's
export async function getLeague(key, date) {
  const cfg = LEAGUE_BY_KEY.get(key)
  if (!cfg) return null
  if (date !== undefined && !isValidDate(date)) return null
  return swr(boardKey(key, date), boardPolicy(date), () => fetchBoard(cfg, date))
}

// Re-fetch today's board regardless of what is cached (refresher.js)
export function refreshLeague(key) {
  const cfg = LEAGUE_BY_KEY.get(key)
  if (!cfg) return Promise.resolve(null)
  return refresh(key, RETAIN_TTL_SECONDS, () => fetchBoard(cfg))
}

export async function getAll(date) {
  const entries = await Promise.all(
    LEAGUES.map(async (l) => [l.key, await getLeague(l.key, date)])
  )
  return Object.fromEntries(entries)
}

async function fetchBox(cfg, gameId) {
  const raw = await fetchSummary(cfg.sport, cfg.league, gameId)
  if (!raw) return null
  return {
    gameId,
    ...transformBoxScore(raw),
    plays: transformPlays(raw, cfg.sport),
    fetchedAt: new Date().toISOString(),
  }
}

function boxConfig(leagueKey, gameId) {
  const cfg = LEAGUE_BY_KEY.get(leagueKey)
  if (!cfg || typeof gameId !== 'string' || !GAME_ID_PATTERN.test(gameId)) return null
  return cfg
}

export async function getBoxScore(leagueKey, gameId) {
  const cfg = boxConfig(leagueKey, gameId)
  if (!cfg) return null
  return swr(
    `box:${leagueKey}:${gameId}`,
    { freshSeconds: BOX_FRESH_SECONDS, retainSeconds: RETAIN_TTL_SECONDS },
    () => fetchBox(cfg, gameId)
  )
}

// Re-fetch one game's box score now: an open live game page (refresher.js)
export function refreshBoxScore(leagueKey, gameId) {
  const cfg = boxConfig(leagueKey, gameId)
  if (!cfg) return Promise.resolve(null)
  return refresh(`box:${leagueKey}:${gameId}`, RETAIN_TTL_SECONDS, () => fetchBox(cfg, gameId))
}

// The current season when `season` is omitted, otherwise that year's
export async function getTeamSchedule(leagueKey, teamId, season) {
  const cfg = LEAGUE_BY_KEY.get(leagueKey)
  if (!cfg || typeof teamId !== 'string' || !TEAM_ID_PATTERN.test(teamId)) {
    return null
  }
  if (season !== undefined && !isValidSeason(season)) return null

  const cacheKey = season ? `sched:${leagueKey}:${teamId}@${season}` : `sched:${leagueKey}:${teamId}`
  const ttl = season && isPastSeason(season) ? DATE_CACHE_TTL_SECONDS : SCHEDULE_CACHE_TTL_SECONDS
  return swr(cacheKey, { freshSeconds: ttl }, async () => {
    const raw = season
      ? await fetchTeamSchedule(cfg.sport, cfg.league, teamId, season)
      : await fetchTeamSchedule(cfg.sport, cfg.league, teamId)
    if (!raw) return null
    return {
      ...(season ? transformSchedule(raw, teamId, season) : transformSchedule(raw, teamId)),
      fetchedAt: new Date().toISOString(),
    }
  })
}
