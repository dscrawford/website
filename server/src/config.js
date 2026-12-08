// College scoreboards default to ~25 featured games; groups=80 (FBS) and
// groups=50 (all D1) with an explicit limit return the full slate
//
// ESPN's ids for the polls a college league publishes
export const POLL = Object.freeze({ AP: '1', COACHES: '2', CFP: '21' })
// Standings grouped down to each division rather than whole conferences
const DIVISION_LEVEL = 3

export const LEAGUES = Object.freeze([
  { key: 'nfl', sport: 'football', league: 'nfl', label: 'NFL', params: '', standingsLevel: DIVISION_LEVEL },
  { key: 'ncaaf', sport: 'football', league: 'college-football', label: 'NCAAF', params: 'groups=80&limit=300', polls: [POLL.AP, POLL.COACHES, POLL.CFP], weeks: 'calendar' },
  { key: 'nba', sport: 'basketball', league: 'nba', label: 'NBA', params: '', standingsLevel: DIVISION_LEVEL },
  { key: 'cbb', sport: 'basketball', league: 'mens-college-basketball', label: 'College Basketball', params: 'groups=50&limit=300', polls: [POLL.AP, POLL.COACHES], weeks: 'uniform' },
  { key: 'mlb', sport: 'baseball', league: 'mlb', label: 'MLB', params: '', standingsLevel: DIVISION_LEVEL },
])

// ESPN event ids are short numeric strings; reject anything else at the edge
export const GAME_ID_PATTERN = /^\d{1,12}$/
// Fallback ids for events ESPN gave no id: FNV-1a hex of the matchup
export const HASH_ID_PATTERN = /^h[0-9a-f]{8,16}$/
// ESPN team ids are short numeric strings; no leading zeros so each team
// has exactly one cache key and upstream URL
export const TEAM_ID_PATTERN = /^(?:0|[1-9]\d{0,9})$/

export const ESPN_BASE_URL = 'https://site.api.espn.com/apis/site/v2/sports'
// Standings live under a different site API root than scoreboards
export const ESPN_STANDINGS_URL = 'https://site.api.espn.com/apis/v2/sports'
// The core API addresses rankings by season year, season type and week,
// which is what makes past weeks reachable at all
export const ESPN_CORE_URL = 'https://sports.core.api.espn.com/v2/sports'

export const CACHE_TTL_SECONDS = 60
// Season schedules change at most a few times a day
export const SCHEDULE_CACHE_TTL_SECONDS = 300
// A finished day's scoreboard never changes; the same fetch is reused for
// a browsing session rather than every minute
export const DATE_CACHE_TTL_SECONDS = 6 * 60 * 60
// Polls and standings move a few times a week; the live copy is refreshed
// every ten minutes, past weeks and seasons are held like past days
export const RANKINGS_CACHE_TTL_SECONDS = 600
export const STANDINGS_CACHE_TTL_SECONDS = 600
// Team directories and season week layouts change about once a year
export const SEASON_CACHE_TTL_SECONDS = 24 * 60 * 60
// College standings carry every team's logos and links: ~6MB for CBB
export const STANDINGS_MAX_BYTES = 10 * 1024 * 1024
// ?season= on team schedules: a four-digit year, from ESPN's earliest
// box scores up to next season
export const SEASON_PATTERN = /^\d{4}$/
export const MIN_SEASON = 2000
// Calendar dates from the ?date= query: ISO day only
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
export const CACHE_KEY_PREFIX = 'scores'

// Background refresher (refresher.js). Today's data is collected ahead of
// visitors and served stale-while-revalidate, so a page load never waits
// on ESPN. Cadence follows traffic: slow when nobody is browsing, faster
// while someone is, fastest for a live game someone has open.
export const IDLE_REFRESH_MS = 10 * 60_000
export const ACTIVE_REFRESH_MS = 30_000
export const LIVE_GAME_REFRESH_MS = 5_000
// Any /api/scores request keeps the board on the active cadence this long
export const ACTIVE_WINDOW_MS = 5 * 60_000
// A game page polls every 5s while live and every 30s otherwise; it counts
// as open until it misses a poll by this much
export const WATCH_WINDOW_MS = 45_000
// Each open game costs an ESPN call per cycle; past this many, the oldest
// falls back to its lazy 30s cache
export const MAX_WATCHED_GAMES = 12
export const REFRESHER_TICK_MS = 5_000
// Warmed entries outlive the idle cadence so a quiet stretch never empties
// the cache; freshness is judged by fetchedAt, not by expiry
export const RETAIN_TTL_SECONDS = 30 * 60
// Lazily served box scores are refreshed in the background past this age
export const BOX_FRESH_SECONDS = 30

export const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379'
export const PORT = Number.parseInt(process.env.PORT ?? '3001', 10) || 3001
// Loopback by default: the reverse proxy fronts /api in production
export const HOST = process.env.HOST || '127.0.0.1'
export const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  'http://localhost:5173,https://dcraw.net,https://danielcrawford.dev'
).split(',')

// ESPN athlete ids, same shape as team ids
export const PLAYER_ID_PATTERN = /^[1-9]\d{0,9}$/
// Player search and game logs live on ESPN's "common" API, not the site API
export const ESPN_COMMON_URL = 'https://site.web.api.espn.com/apis/common/v3'
// Player search runs only on demand: a name prefix, cached per query
export const PLAYER_QUERY_MIN = 3
export const PLAYER_QUERY_MAX = 40
export const PLAYER_SEARCH_LIMIT = 8
export const PLAYER_SEARCH_TTL_SECONDS = 60 * 60
// A current season's game log gains a row a few times a week
export const PLAYER_CACHE_TTL_SECONDS = 300
// MLB logs split by role; a two-way player has both
export const PLAYER_CATEGORIES = Object.freeze(['batting', 'pitching'])
// Bios (team, jersey) change only on a trade or signing
export const ATHLETE_CACHE_TTL_SECONDS = 60 * 60
