import {
  LEAGUES,
  IDLE_REFRESH_MS,
  ACTIVE_REFRESH_MS,
  LIVE_GAME_REFRESH_MS,
  REFRESHER_TICK_MS,
  STANDINGS_CACHE_TTL_SECONDS,
  RANKINGS_CACHE_TTL_SECONDS,
} from '../config.js'
import * as activity from './activity.js'
import { refreshLeague, refreshBoxScore } from './lazy-fetcher.js'
import { refreshStandings } from './standings-fetcher.js'
import { refreshRankings } from './rankings-fetcher.js'

// Collects today's ESPN data ahead of visitors so /sports is served from
// the cache. Every tick checks what is due:
//   scoreboards   every 10 min idle, every 30s while anyone is browsing
//   standings,    on their own 10 min cadence; they move a few times a
//   rankings      week, so traffic does not speed them up
//   open games    every 5s while live, 30s before tip-off, 10 min once final
// Timestamps are kept here rather than read back from the cache: cached
// CBB standings are megabytes of JSON to parse.
const STANDINGS_EVERY_MS = STANDINGS_CACHE_TTL_SECONDS * 1000
const RANKINGS_EVERY_MS = RANKINGS_CACHE_TTL_SECONDS * 1000

const lastRun = new Map()
// Last known game state per open box score: only a live one gets 5s
const gameState = new Map()
let timer = null
let unsubscribe = null
let ticking = null

function due(key, everyMs, now) {
  const last = lastRun.get(key)
  if (last !== undefined && now - last < everyMs) return false
  lastRun.set(key, now)
  return true
}

function boardEvery(now) {
  return activity.isActive(now) ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS
}

function gameEvery(key) {
  const state = gameState.get(key)
  if (state === 'in') return LIVE_GAME_REFRESH_MS
  // A final box score only sees the odd stat correction
  if (state === 'post') return IDLE_REFRESH_MS
  return ACTIVE_REFRESH_MS
}

// One pass over everything that is due; resolves once those fetches settle
export async function tick(now = Date.now()) {
  const jobs = []
  const boardMs = boardEvery(now)
  for (const { key, polls } of LEAGUES) {
    if (due(`board:${key}`, boardMs, now)) jobs.push(refreshLeague(key))
    if (due(`stand:${key}`, STANDINGS_EVERY_MS, now)) jobs.push(refreshStandings(key))
    if (polls && due(`rank:${key}`, RANKINGS_EVERY_MS, now)) jobs.push(refreshRankings(key))
  }

  const open = new Set()
  for (const { league, gameId } of activity.watchedGames(now)) {
    const key = `box:${league}:${gameId}`
    open.add(key)
    if (!due(key, gameEvery(key), now)) continue
    jobs.push(
      refreshBoxScore(league, gameId).then((box) => {
        if (box?.live) gameState.set(key, box.live.status.state)
      })
    )
  }
  for (const key of gameState.keys()) {
    if (!open.has(key)) {
      gameState.delete(key)
      lastRun.delete(key)
    }
  }

  await Promise.allSettled(jobs)
}

// A tick never overlaps the previous one; a slow ESPN just delays the next
function runTick() {
  if (ticking) return ticking
  ticking = tick().finally(() => {
    ticking = null
  })
  return ticking
}

// Warms the cache straight away (a deploy restarts the pod with it empty)
// and keeps it warm until stop()
export function start() {
  if (timer) return
  unsubscribe = activity.onWake(() => {
    // Whoever woke us is looking at a board up to the idle cadence old
    for (const { key } of LEAGUES) lastRun.delete(`board:${key}`)
    void runTick()
  })
  void runTick()
  timer = setInterval(runTick, REFRESHER_TICK_MS)
  timer.unref?.()
}

export function stop() {
  clearInterval(timer)
  timer = null
  unsubscribe?.()
  unsubscribe = null
}

export function reset() {
  stop()
  lastRun.clear()
  gameState.clear()
  ticking = null
}
