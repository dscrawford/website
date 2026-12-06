import { dedupe } from './inflight.js'
import * as cache from './cache.js'

export function isStale(data, freshSeconds, now = Date.now()) {
  const at = Date.parse(data?.fetchedAt)
  return !Number.isFinite(at) || now - at >= freshSeconds * 1000
}

// Fetch now and cache for `retainSeconds`; concurrent callers share one
// upstream request. `produce` resolves to null when ESPN cannot answer,
// and a null never overwrites the last good copy.
export function refresh(key, retainSeconds, produce) {
  return dedupe(key, async () => {
    const value = await produce()
    if (value) await cache.set(key, value, retainSeconds)
    return value
  }).catch((err) => {
    console.error(`[swr] ${key} refresh failed:`, err.message)
    return null
  })
}

// Stale-while-revalidate: any cached copy is returned at once; one older
// than `freshSeconds` (by its fetchedAt) is refreshed in the background.
// Only a cold miss waits on the upstream. Without a longer
// `retainSeconds` this is a plain TTL cache.
export async function swr(key, { freshSeconds, retainSeconds = freshSeconds }, produce) {
  const hit = await cache.get(key)
  if (!hit) return refresh(key, retainSeconds, produce)
  if (retainSeconds > freshSeconds && isStale(hit, freshSeconds)) void refresh(key, retainSeconds, produce)
  return hit
}
