// Service worker for the installable /sports app: caches the app shell so it
// opens offline. Scores (/api/) and /version.json always go to the network and
// are never cached.
const CACHE = 'sports-shell-v1'
const SHELL_URL = '/sports'
const PRECACHE = [
  SHELL_URL,
  '/sports.webmanifest',
  '/sports-icon-192.png',
  '/sports-icon-512.png',
  '/sports-icon-maskable-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('sports-shell-') && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  )
})

async function put(request, response) {
  if (response.ok) {
    const cache = await caches.open(CACHE)
    await cache.put(request, response.clone())
  }
  return response
}

// Every /sports route serves the same index.html, so one cached copy covers them all
async function networkFirstShell(request) {
  try {
    const res = await fetch(request)
    // The scope prefix also matches files like /sports-replay/*.png
    const isHtml = (res.headers.get('content-type') ?? '').includes('text/html')
    return isHtml ? await put(SHELL_URL, res) : res
  } catch (err) {
    const cached = await caches.match(SHELL_URL)
    if (cached) return cached
    throw err
  }
}

// Vite names assets by content hash, so a cached copy never goes stale
async function cacheFirst(request) {
  return (await caches.match(request)) ?? put(request, await fetch(request))
}

async function staleWhileRevalidate(event) {
  const cached = await caches.match(event.request)
  const fresh = fetch(event.request).then((res) => put(event.request, res))
  if (cached) {
    event.waitUntil(fresh.catch(() => {}))
    return cached
  }
  return fresh
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  // The app's update check must see the live deploy, never a cached answer
  if (url.pathname === '/version.json') return

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstShell(request))
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request))
  } else {
    event.respondWith(staleWhileRevalidate(event))
  }
})
