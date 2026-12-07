import { useEffect, useState } from 'react'

// Typing settles before ESPN is asked; each keystroke would be a request
export const PLAYER_SEARCH_DEBOUNCE_MS = 300
const MIN_LENGTH = 3
const MAX_LENGTH = 40
// Mirrors the server: letters (any script), digits and name punctuation
const QUERY_CHARS = /^[\p{L}\p{M}\d .'-]+$/u

// Answers kept for the visit, so retyping a name costs nothing
const answers = new Map()

export function resetPlayerSearch() {
  answers.clear()
}

export function normalizePlayerQuery(value) {
  if (typeof value !== 'string') return null
  const q = value.trim().replace(/\s+/g, ' ').toLowerCase()
  if (q.length < MIN_LENGTH || q.length > MAX_LENGTH || !QUERY_CHARS.test(q)) return null
  return q
}

// Players matching the search box, fetched on demand: only for a name-like
// query of 3+ characters, after typing pauses, with superseded requests
// aborted. `active` is false when the query does not qualify.
export default function usePlayerSearch(value) {
  const query = normalizePlayerQuery(value)
  const [result, setResult] = useState({ query: null, players: null, error: false })

  useEffect(() => {
    if (!query || answers.has(query)) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetch(`/api/scores/players/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.json()
        })
        .then((body) => {
          const players = Array.isArray(body?.data?.players) ? body.data.players : []
          // An empty answer from an ESPN outage is not remembered
          if (body?.data?.fetchedAt) answers.set(query, players)
          setResult({ query, players, error: false })
        })
        .catch((err) => {
          if (err.name === 'AbortError') return
          setResult({ query, players: null, error: true })
        })
    }, PLAYER_SEARCH_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  if (!query) return { active: false, players: [], loading: false, error: false }
  const known = answers.get(query)
  if (known) return { active: true, players: known, loading: false, error: false }
  if (result.query === query) return { active: true, players: result.players ?? [], loading: false, error: result.error }
  return { active: true, players: [], loading: true, error: false }
}
