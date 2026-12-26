import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const ORIGIN = 'https://dcraw.net'
const SOURCE = readFileSync(new URL('../../public/sports-sw.js', import.meta.url), 'utf8')

const keyOf = (req) => new URL(typeof req === 'string' ? req : req.url, ORIGIN).href

function fakeCaches() {
  const stores = new Map()
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map())
    const store = stores.get(name)
    return {
      put: async (req, res) => void store.set(keyOf(req), res),
      match: async (req) => store.get(keyOf(req))?.clone(),
      addAll: async (urls) => {
        for (const u of urls) store.set(keyOf(u), new Response(`pre ${u}`))
      },
    }
  }
  return {
    stores,
    open,
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (req) => {
      for (const store of stores.values()) {
        const hit = store.get(keyOf(req))
        if (hit) return hit.clone()
      }
      return undefined
    },
  }
}

function loadWorker() {
  const listeners = {}
  const caches = fakeCaches()
  const fetch = vi.fn()
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => void (listeners[type] = fn),
    skipWaiting: vi.fn(() => Promise.resolve()),
    clients: { claim: vi.fn(() => Promise.resolve()) },
  }
  runInNewContext(SOURCE, { self, caches, fetch, URL, Response, Promise })
  return { listeners, caches, fetch, self }
}

function fire(listener, request) {
  const event = { request, waits: [], waitUntil(p) { this.waits.push(p) }, respondWith(p) { this.response = p } }
  listener(event)
  return event
}

const html = (body) => new Response(body, { headers: { 'content-type': 'text/html' } })
const get = (path, mode = 'cors') => ({ url: `${ORIGIN}${path}`, method: 'GET', mode })

describe('sports service worker', () => {
  let sw
  beforeEach(() => {
    sw = loadWorker()
  })

  it('precaches the shell and takes over on install', async () => {
    const event = { waitUntil: (p) => (event.done = p) }
    sw.listeners.install(event)
    await event.done
    const shell = sw.caches.stores.get('sports-shell-v1')
    expect(shell.has(`${ORIGIN}/sports`)).toBe(true)
    expect(shell.has(`${ORIGIN}/sports.webmanifest`)).toBe(true)
    expect(sw.self.skipWaiting).toHaveBeenCalled()
  })

  it('drops older shell caches on activate and leaves other caches alone', async () => {
    await sw.caches.open('sports-shell-v0')
    await sw.caches.open('sports-shell-v1')
    await sw.caches.open('other')
    const event = { waitUntil: (p) => (event.done = p) }
    sw.listeners.activate(event)
    await event.done
    expect([...sw.caches.stores.keys()].sort()).toEqual(['other', 'sports-shell-v1'])
    expect(sw.self.clients.claim).toHaveBeenCalled()
  })

  it.each([
    ['scores API', get('/api/scores')],
    ['build version', get('/version.json')],
    ['non-GET', { ...get('/sports'), method: 'POST' }],
    ['cross-origin', { url: 'https://a.espncdn.com/logo.png', method: 'GET', mode: 'no-cors' }],
  ])('leaves %s requests to the network untouched', (_, request) => {
    const event = fire(sw.listeners.fetch, request)
    expect(event.response).toBeUndefined()
  })

  it('serves navigations from the network and caches them as the shell', async () => {
    sw.fetch.mockResolvedValue(html('fresh'))
    const res = await fire(sw.listeners.fetch, get('/sports/401', 'navigate')).response
    expect(await res.text()).toBe('fresh')
    expect(await (await sw.caches.match('/sports')).text()).toBe('fresh')
  })

  it('falls back to the cached shell when offline', async () => {
    await (await sw.caches.open('sports-shell-v1')).put('/sports', html('cached'))
    sw.fetch.mockRejectedValue(new TypeError('offline'))
    const res = await fire(sw.listeners.fetch, get('/sports/teams/nfl/6', 'navigate')).response
    expect(await res.text()).toBe('cached')
  })

  it('fails an offline navigation when nothing is cached', async () => {
    sw.fetch.mockRejectedValue(new TypeError('offline'))
    await expect(fire(sw.listeners.fetch, get('/sports', 'navigate')).response).rejects.toThrow('offline')
  })

  it('does not cache a non-HTML navigation as the shell', async () => {
    sw.fetch.mockResolvedValue(new Response('png', { headers: { 'content-type': 'image/png' } }))
    await fire(sw.listeners.fetch, get('/sports-replay/ball.png', 'navigate')).response
    expect(await sw.caches.match('/sports')).toBeUndefined()
  })

  it('does not cache an error page as the shell', async () => {
    sw.fetch.mockResolvedValue(new Response('down', { status: 502, headers: { 'content-type': 'text/html' } }))
    await fire(sw.listeners.fetch, get('/sports', 'navigate')).response
    expect(await sw.caches.match('/sports')).toBeUndefined()
  })

  it('serves hashed assets from cache first', async () => {
    sw.fetch.mockResolvedValue(new Response('js v1'))
    await fire(sw.listeners.fetch, get('/assets/index-abc.js')).response
    sw.fetch.mockResolvedValue(new Response('js v2'))
    const res = await fire(sw.listeners.fetch, get('/assets/index-abc.js')).response
    expect(await res.text()).toBe('js v1')
    expect(sw.fetch).toHaveBeenCalledTimes(1)
  })

  it('serves other files stale while revalidating them', async () => {
    sw.fetch.mockResolvedValue(new Response('icon v1'))
    const first = await fire(sw.listeners.fetch, get('/sports-icon-192.png')).response
    expect(await first.text()).toBe('icon v1')

    sw.fetch.mockResolvedValue(new Response('icon v2'))
    const event = fire(sw.listeners.fetch, get('/sports-icon-192.png'))
    expect(await (await event.response).text()).toBe('icon v1')
    await Promise.all(event.waits)
    expect(await (await sw.caches.match('/sports-icon-192.png')).text()).toBe('icon v2')
  })

  it('keeps serving the stale copy when revalidation fails', async () => {
    await (await sw.caches.open('sports-shell-v1')).put('/sports.webmanifest', new Response('{}'))
    sw.fetch.mockRejectedValue(new TypeError('offline'))
    const event = fire(sw.listeners.fetch, get('/sports.webmanifest'))
    expect(await (await event.response).text()).toBe('{}')
    await Promise.all(event.waits)
  })
})
