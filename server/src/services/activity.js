import { ACTIVE_WINDOW_MS, WATCH_WINDOW_MS, MAX_WATCHED_GAMES } from '../config.js'

// Who is browsing right now, as the refresher sees it: the last request
// for anything sports, and the game pages currently open
let lastSeenAt = -Infinity
const watched = new Map()
const wakeListeners = new Set()

export function isActive(now = Date.now()) {
  return now - lastSeenAt < ACTIVE_WINDOW_MS
}

// A request after an idle stretch wakes the refresher at once, so the
// visitor's next poll already sees fresh scores
export function touch(now = Date.now()) {
  const waking = !isActive(now)
  lastSeenAt = now
  if (waking) for (const listener of wakeListeners) listener()
}

// Only games ESPN answered for are watched (see the box score route)
export function watchGame(league, gameId, now = Date.now()) {
  const key = `${league}:${gameId}`
  // Re-inserting keeps the map ordered by last poll, oldest first
  watched.delete(key)
  watched.set(key, { league, gameId, seenAt: now })
  if (watched.size > MAX_WATCHED_GAMES) watched.delete(watched.keys().next().value)
}

export function watchedGames(now = Date.now()) {
  const open = []
  for (const [key, entry] of watched) {
    if (now - entry.seenAt < WATCH_WINDOW_MS) open.push({ league: entry.league, gameId: entry.gameId })
    else watched.delete(key)
  }
  return open
}

export function onWake(listener) {
  wakeListeners.add(listener)
  return () => wakeListeners.delete(listener)
}

export function reset() {
  lastSeenAt = -Infinity
  watched.clear()
  wakeListeners.clear()
}
