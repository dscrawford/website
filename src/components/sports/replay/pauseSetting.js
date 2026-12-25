import { useCallback, useState } from 'react'
import { DEFAULT_PAUSE } from './frame.js'

export const PAUSE_KEY = 'pbp.basketballPause'
export const PAUSE_RANGE = { min: 0, max: 2000, step: 100 }

export const clampPause = (ms) =>
  Math.min(PAUSE_RANGE.max, Math.max(PAUSE_RANGE.min, Math.round(ms / PAUSE_RANGE.step) * PAUSE_RANGE.step))

// Storage is visitor-editable and can be missing or blocked, so anything odd means the default
export function readPause(storage) {
  try {
    const raw = storage?.getItem(PAUSE_KEY)
    const ms = raw ? Number(raw) : NaN
    return Number.isFinite(ms) ? clampPause(ms) : DEFAULT_PAUSE
  } catch {
    return DEFAULT_PAUSE
  }
}

const storage = () => (typeof localStorage === 'undefined' ? undefined : localStorage)

/** The basketball pause after scores and fouls, saved across visits. */
export function usePause() {
  const [pause, setState] = useState(() => readPause(storage()))
  const setPause = useCallback((ms) => {
    const next = clampPause(ms)
    setState(next)
    try {
      storage()?.setItem(PAUSE_KEY, String(next))
    } catch {
      // still applies for this visit
    }
  }, [])
  return [pause, setPause]
}
