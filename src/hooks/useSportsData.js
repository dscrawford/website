import { useState, useEffect, useRef, useCallback } from 'react'

// The server refreshes today's boards every 30s while anyone is browsing,
// so polling faster only re-fetches identical cached data
const POLL_INTERVAL_MS = 45_000
// After an idle stretch the server answers at once with its last copy (up
// to 10 min old) and refreshes behind it; one early re-fetch picks that up
// instead of leaving old scores up until the next poll
const STALE_AFTER_MS = 60_000
const CATCH_UP_DELAY_MS = 6_000

function oldestFetch(leagues) {
  const times = Object.values(leagues ?? {})
    .map((l) => Date.parse(l?.fetchedAt))
    .filter(Number.isFinite)
  return times.length ? Math.min(...times) : null
}

// Today's live board when `date` is omitted, otherwise that calendar day
// (YYYY-MM-DD). Past days never change, so only the live board polls.
export default function useSportsData(date) {
  const [leagues, setLeagues] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [lastUpdated, setLastUpdated] = useState(null)
  const abortRef = useRef(null)
  const catchUpRef = useRef({ timer: null, used: false })

  const fetchScores = useCallback(async ({ revalidate = false } = {}) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    try {
      const url = date ? `/api/scores?date=${encodeURIComponent(date)}` : '/api/scores'
      // The catch-up must get past the browser's 15s cache of the stale copy
      const init = revalidate ? { signal: controller.signal, cache: 'no-cache' } : { signal: controller.signal }
      const res = await fetch(url, init)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)

      const json = await res.json()
      if (!json.success) throw new Error(json.error || 'Unknown error')

      // Keep the previous reference when payloads are identical so
      // memoized children skip re-rendering
      setLeagues((prev) =>
        prev && JSON.stringify(prev) === JSON.stringify(json.data.leagues)
          ? prev
          : json.data.leagues
      )
      setLastUpdated(new Date())
      setError(null)

      const oldest = oldestFetch(json.data.leagues)
      const catchUp = catchUpRef.current
      if (!date && !catchUp.used && oldest !== null && Date.now() - oldest > STALE_AFTER_MS) {
        catchUp.used = true
        catchUp.timer = setTimeout(() => fetchScores({ revalidate: true }), CATCH_UP_DELAY_MS)
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError(err.message)
      }
    } finally {
      setLoading(false)
    }
  }, [date])

  useEffect(() => {
    setLeagues(null)
    setLoading(true)
    const catchUp = { timer: null, used: false }
    catchUpRef.current = catchUp
    fetchScores()
    const timer = date ? null : setInterval(fetchScores, POLL_INTERVAL_MS)

    return () => {
      if (timer) clearInterval(timer)
      clearTimeout(catchUp.timer)
      abortRef.current?.abort()
    }
  }, [fetchScores, date])

  return { leagues, loading, error, lastUpdated, refetch: fetchScores }
}
