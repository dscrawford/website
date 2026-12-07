import * as lazyFetcher from '../services/lazy-fetcher.js'
import { getRankings } from '../services/rankings-fetcher.js'
import { getStandings } from '../services/standings-fetcher.js'
import { getTeamDirectory } from '../services/team-directory.js'
import { searchPlayers, getPlayer, normalizePlayerQuery } from '../services/player-fetcher.js'
import * as activity from '../services/activity.js'
import { isValidDate, isPastDate, isValidSeason, isPastSeason } from '../services/dates.js'
import {
  LEAGUES,
  GAME_ID_PATTERN,
  HASH_ID_PATTERN,
  TEAM_ID_PATTERN,
  PLAYER_ID_PATTERN,
  PLAYER_CATEGORIES,
  PLAYER_QUERY_MIN,
  PLAYER_QUERY_MAX,
  DATE_CACHE_TTL_SECONDS,
} from '../config.js'

const VALID_KEYS = new Set(LEAGUES.map((l) => l.key))
const POLL_KEYS = new Set(LEAGUES.filter((l) => l.polls).map((l) => l.key))

function unknownLeague(reply) {
  reply.code(404)
  return {
    success: false,
    data: null,
    error: `Unknown league. Valid: ${[...VALID_KEYS].join(', ')}`,
  }
}

// Optional ?date=YYYY-MM-DD. Returns { date } (undefined when absent) or
// { error } for anything that is not a real calendar day.
function readDate(query) {
  const date = query?.date
  if (date === undefined || date === '') return { date: undefined }
  if (!isValidDate(date)) return { error: 'Invalid date; use YYYY-MM-DD' }
  return { date }
}

function dateCacheHeader(date) {
  return date && isPastDate(date) ? `public, max-age=${DATE_CACHE_TTL_SECONDS}` : 'public, max-age=15'
}

export default async function scoresRoutes(fastify) {
  // Any sports request puts the background refresher on its active cadence
  fastify.addHook('onRequest', async (request) => {
    if (request.url.startsWith('/api/scores')) activity.touch()
  })

  // Short-lived pre-serialized snapshot: bursts of requests reuse one
  // payload instead of re-running the lazy fetch pipeline + stringify
  let snapshot = { body: null, at: 0 }

  fastify.get('/api/scores', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    const { date, error } = readDate(request.query)
    if (error) {
      reply.code(400)
      return { success: false, data: null, error }
    }
    if (date) {
      reply.header('Cache-Control', dateCacheHeader(date))
      return {
        success: true,
        data: { date, leagues: await lazyFetcher.getAll(date) },
        error: null,
      }
    }
    reply.header('Cache-Control', 'public, max-age=15')
    reply.type('application/json')
    if (snapshot.body && Date.now() - snapshot.at < 5000) {
      return snapshot.body
    }
    const body = JSON.stringify({
      success: true,
      data: { leagues: await lazyFetcher.getAll() },
      error: null,
    })
    snapshot = { body, at: Date.now() }
    return body
  })

  // Every team per league for search; static, so it outranks /:league
  fastify.get('/api/scores/teams', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    const leagues = await getTeamDirectory()
    const complete = Object.values(leagues).every(Boolean)
    reply.header('Cache-Control', complete ? 'public, max-age=3600' : 'no-store')
    return { success: true, data: { leagues }, error: null }
  })

  fastify.get('/api/scores/:league', async (request, reply) => {
    const { league } = request.params

    if (!VALID_KEYS.has(league)) {
      reply.code(404).header('X-Content-Type-Options', 'nosniff')
      return {
        success: false,
        data: null,
        error: `Unknown league. Valid: ${[...VALID_KEYS].join(', ')}`,
      }
    }
    const { date, error } = readDate(request.query)
    if (error) {
      reply.code(400).header('X-Content-Type-Options', 'nosniff')
      return { success: false, data: null, error }
    }
    if (date) reply.header('Cache-Control', dateCacheHeader(date))

    const data = date ? await lazyFetcher.getLeague(league, date) : await lazyFetcher.getLeague(league)
    if (!data) {
      return {
        success: true,
        data: { league, label: league.toUpperCase(), games: [], fetchedAt: null },
        error: null,
      }
    }

    return { success: true, data, error: null }
  })

  fastify.get('/api/scores/:league/games/:gameId', async (request, reply) => {
    const { league, gameId } = request.params
    reply.header('X-Content-Type-Options', 'nosniff')

    if (!VALID_KEYS.has(league)) {
      reply.code(404)
      return {
        success: false,
        data: null,
        error: `Unknown league. Valid: ${[...VALID_KEYS].join(', ')}`,
      }
    }
    // Hash-form ids identify games ESPN gave no event id; there is no
    // upstream to query, so they short-circuit to the empty envelope
    if (HASH_ID_PATTERN.test(gameId)) {
      reply.header('Cache-Control', 'public, max-age=300')
      return {
        success: true,
        data: { gameId, teams: [], fetchedAt: null },
        error: null,
      }
    }
    if (!GAME_ID_PATTERN.test(gameId)) {
      reply.code(400)
      return { success: false, data: null, error: 'Invalid game id' }
    }

    const data = await lazyFetcher.getBoxScore(league, gameId)
    if (!data) {
      // Upstream hiccup: do not let browsers or a CDN pin the empty result
      reply.header('Cache-Control', 'no-store')
      return {
        success: true,
        data: { gameId, teams: [], fetchedAt: null },
        error: null,
      }
    }
    // Someone has this game open: the refresher keeps it current, every 5s
    // while live, so the browser must not hold it across the page's 5s poll
    activity.watchGame(league, gameId)
    const live = data.live?.status?.state === 'in'
    reply.header('Cache-Control', `public, max-age=${live ? 2 : 30}`)
    return { success: true, data, error: null }
  })

  fastify.get('/api/scores/:league/teams/:teamId/schedule', async (request, reply) => {
    const { league, teamId } = request.params
    reply.header('X-Content-Type-Options', 'nosniff')

    if (!VALID_KEYS.has(league)) {
      reply.code(404)
      return {
        success: false,
        data: null,
        error: `Unknown league. Valid: ${[...VALID_KEYS].join(', ')}`,
      }
    }
    if (!TEAM_ID_PATTERN.test(teamId)) {
      reply.code(400)
      return { success: false, data: null, error: 'Invalid team id' }
    }
    const season = request.query?.season
    if (season !== undefined && season !== '' && !isValidSeason(season)) {
      reply.code(400)
      return { success: false, data: null, error: 'Invalid season; use a four-digit year' }
    }

    const data = season
      ? await lazyFetcher.getTeamSchedule(league, teamId, season)
      : await lazyFetcher.getTeamSchedule(league, teamId)
    if (!data) {
      reply.header('Cache-Control', 'no-store')
      return {
        success: true,
        data: { teamId, team: null, season: null, games: [], fetchedAt: null },
        error: null,
      }
    }
    const maxAge = season && isPastSeason(season) ? DATE_CACHE_TTL_SECONDS : 300
    reply.header('Cache-Control', `public, max-age=${maxAge}`)
    return { success: true, data, error: null }
  })

  // Polls in force on ?date= (today when absent); college leagues only
  fastify.get('/api/scores/:league/rankings', async (request, reply) => {
    const { league } = request.params
    reply.header('X-Content-Type-Options', 'nosniff')
    if (!VALID_KEYS.has(league)) return unknownLeague(reply)
    if (!POLL_KEYS.has(league)) {
      reply.code(404)
      return { success: false, data: null, error: `No polls for ${league}. Rankings: ${[...POLL_KEYS].join(', ')}` }
    }
    const { date, error } = readDate(request.query)
    if (error) {
      reply.code(400)
      return { success: false, data: null, error }
    }
    // Each unseen day costs several ESPN requests, so only seasons ESPN
    // can answer for are accepted
    if (date && !isValidSeason(date.slice(0, 4))) {
      reply.code(400)
      return { success: false, data: null, error: 'Date out of range for rankings' }
    }

    const data = date ? await getRankings(league, date) : await getRankings(league)
    if (!data) {
      reply.header('Cache-Control', 'no-store')
      return { success: true, data: { league, date: date ?? null, polls: [], fetchedAt: null }, error: null }
    }
    reply.header('Cache-Control', date && isPastDate(date) ? `public, max-age=${DATE_CACHE_TTL_SECONDS}` : 'public, max-age=300')
    return { success: true, data, error: null }
  })

  // Conference and division standings, current or for ?season=YYYY
  fastify.get('/api/scores/:league/standings', async (request, reply) => {
    const { league } = request.params
    reply.header('X-Content-Type-Options', 'nosniff')
    if (!VALID_KEYS.has(league)) return unknownLeague(reply)
    const season = request.query?.season
    if (season !== undefined && season !== '' && !isValidSeason(season)) {
      reply.code(400)
      return { success: false, data: null, error: 'Invalid season; use a four-digit year' }
    }

    const data = season ? await getStandings(league, season) : await getStandings(league)
    if (!data) {
      reply.header('Cache-Control', 'no-store')
      return { success: true, data: { league, season: null, columns: [], groups: [], fetchedAt: null }, error: null }
    }
    const maxAge = season && isPastSeason(season) ? DATE_CACHE_TTL_SECONDS : 300
    reply.header('Cache-Control', `public, max-age=${maxAge}`)
    return { success: true, data, error: null }
  })
  // Name search over ESPN athletes, only ever called on demand
  fastify.get('/api/scores/players/search', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff')
    const query = normalizePlayerQuery(request.query?.q)
    if (!query) {
      reply.code(400)
      return { success: false, data: null, error: `Query must be ${PLAYER_QUERY_MIN}-${PLAYER_QUERY_MAX} letters` }
    }
    const data = await searchPlayers(query)
    if (!data) {
      reply.header('Cache-Control', 'no-store')
      return { success: true, data: { query, players: [], fetchedAt: null }, error: null }
    }
    reply.header('Cache-Control', 'public, max-age=3600')
    return { success: true, data, error: null }
  })

  // One player's bio and game log: current season, or ?season=YYYY;
  // ?category=batting|pitching for MLB
  fastify.get('/api/scores/:league/players/:playerId', async (request, reply) => {
    const { league, playerId } = request.params
    reply.header('X-Content-Type-Options', 'nosniff')
    if (!VALID_KEYS.has(league)) return unknownLeague(reply)
    if (!PLAYER_ID_PATTERN.test(playerId)) {
      reply.code(400)
      return { success: false, data: null, error: 'Invalid player id' }
    }
    const season = request.query?.season || undefined
    if (season !== undefined && !isValidSeason(season)) {
      reply.code(400)
      return { success: false, data: null, error: 'Invalid season; use a four-digit year' }
    }
    const category = request.query?.category || undefined
    if (category !== undefined && (league !== 'mlb' || !PLAYER_CATEGORIES.includes(category))) {
      reply.code(400)
      return { success: false, data: null, error: 'Invalid category' }
    }

    const data = await getPlayer(league, playerId, season, category)
    if (!data) {
      reply.header('Cache-Control', 'no-store')
      return { success: true, data: { league, playerId, athlete: null, sections: [], fetchedAt: null }, error: null }
    }
    const maxAge = season && isPastSeason(season) ? DATE_CACHE_TTL_SECONDS : 300
    reply.header('Cache-Control', `public, max-age=${maxAge}`)
    return { success: true, data, error: null }
  })
}
