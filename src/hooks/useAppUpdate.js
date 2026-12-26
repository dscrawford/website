import { useCallback, useEffect, useState } from 'react'

export const VERSION_URL = '/version.json'
export const RELOADED_KEY = 'sports-reloaded-for'
// A check that lands this soon after the app comes back is still "on resume",
// before anyone has started reading, so reloading then is unnoticeable
export const RESUME_GRACE_MS = 3_000
export const POLL_MS = 10 * 60_000

export async function fetchBuild() {
  try {
    const res = await fetch(VERSION_URL, { cache: 'no-store' })
    if (!res.ok) return null
    const { build } = await res.json()
    return typeof build === 'string' ? build : null
  } catch {
    // Offline, or a pre-version.json deploy answering with index.html
    return null
  }
}

// Picks up a new service worker too, so the reload is served by it
export async function hardReload() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    await reg?.update()
  } catch {
    // A failed worker check must not block the reload
  }
  window.location.reload()
}

export default function useAppUpdate({
  enabled = import.meta.env.PROD,
  currentBuild = __BUILD_ID__,
  reload = hardReload,
} = {}) {
  const [updateAvailable, setUpdateAvailable] = useState(false)

  useEffect(() => {
    if (!enabled) return undefined
    let resumedAt = Date.now()
    let cancelled = false

    const check = async () => {
      const build = await fetchBuild()
      if (cancelled || !build || build === currentBuild) return
      const resuming = document.visibilityState === 'hidden' || Date.now() - resumedAt < RESUME_GRACE_MS
      // Reload at most once per build, so a server whose HTML and
      // version.json disagree can't trap the app in a reload loop
      if (resuming && sessionStorage.getItem(RELOADED_KEY) !== build) {
        sessionStorage.setItem(RELOADED_KEY, build)
        reload()
        return
      }
      setUpdateAvailable(true)
    }

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return
      resumedAt = Date.now()
      check()
    }

    check()
    document.addEventListener('visibilitychange', onVisibility)
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') check()
    }, POLL_MS)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      clearInterval(timer)
    }
  }, [enabled, currentBuild, reload])

  const applyUpdate = useCallback(() => reload(), [reload])
  return { updateAvailable, applyUpdate }
}
