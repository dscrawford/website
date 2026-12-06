import { useEffect, useReducer } from 'react'

// Every league's teams ({ leagueKey: [team] }) for team search. Fetched the
// first time a search needs it and shared for the rest of the visit: the
// directory changes about once a year. A failed fetch is retried the next
// time a search turns it on.
let entry = null

export function resetTeamDirectory() {
  entry = null
}

function load() {
  if (entry && !entry.error) return entry
  const next = { directory: null, error: false, promise: null }
  next.promise = fetch('/api/scores/teams')
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    })
    .then((body) => {
      next.directory = body?.data?.leagues ?? {}
    })
    .catch(() => {
      next.error = true
    })
  entry = next
  return next
}

export default function useTeamDirectory(enabled) {
  const [, rerender] = useReducer((n) => n + 1, 0)

  useEffect(() => {
    if (!enabled) return undefined
    const current = load()
    let live = true
    current.promise.then(() => live && rerender())
    return () => {
      live = false
    }
  }, [enabled])

  const directory = entry?.directory ?? null
  const error = Boolean(entry?.error)
  return { directory, loading: enabled && !directory && !error, error }
}
