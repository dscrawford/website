import { useEffect, useSyncExternalStore } from 'react'

export const SPORTS_MANIFEST = '/sports.webmanifest'
export const SPORTS_SW = '/sports-sw.js'
export const SPORTS_SCOPE = '/sports'
const THEME_COLOR = '#0a0a1a'

export function isSportsPath(pathname) {
  return pathname === SPORTS_SCOPE || pathname.startsWith(`${SPORTS_SCOPE}/`)
}

const HEAD_TAGS = [
  ['link', { rel: 'manifest', href: SPORTS_MANIFEST }],
  ['link', { rel: 'apple-touch-icon', href: '/sports-apple-touch-icon.png' }],
  ['meta', { name: 'theme-color', content: THEME_COLOR }],
]

function addHeadTags() {
  return HEAD_TAGS.map(([tag, attrs]) => {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    el.dataset.sportsApp = ''
    document.head.appendChild(el)
    return el
  })
}

// Only /sports pages link the manifest, so Chrome offers to install there and
// nowhere else on the site
export default function useSportsApp(pathname, { registerWorker = import.meta.env.PROD } = {}) {
  const sports = isSportsPath(pathname)

  useEffect(() => {
    if (!sports) return undefined
    const tags = addHeadTags()
    return () => tags.forEach((el) => el.remove())
  }, [sports])

  useEffect(() => {
    if (!sports || !registerWorker || !('serviceWorker' in navigator)) return
    navigator.serviceWorker.register(SPORTS_SW, { scope: SPORTS_SCOPE }).catch(() => {})
  }, [sports, registerWorker])
}

export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
}

function subscribeOnline(onChange) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

export function useOnlineStatus() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true)
}
