import { describe, it, expect } from 'vitest'
import { parseHex, teamKits, paintKit, kitSprite, numberInk } from '../kit.js'

const rgb = (pixels, i) => Array.from(pixels.slice(i * 4, i * 4 + 4))

describe('parseHex', () => {
  it('reads six-digit hex with or without #, and nothing else', () => {
    expect(parseHex('#ff8000')).toEqual([255, 128, 0])
    expect(parseHex('0b1315')).toEqual([11, 19, 21])
    expect(parseHex('fff')).toBeNull()
    expect(parseHex('red')).toBeNull()
    expect(parseHex(null)).toBeNull()
  })
})

describe('teamKits', () => {
  const chiefs = { color: '#e31837', alternate: '#ffb612' }
  const bills = { color: '#00338d', alternate: '#c60c30' }

  it("dresses each side in its team's colors", () => {
    expect(teamKits('KC', 'BUF', { home: chiefs, away: bills })).toEqual({
      home: { primary: '#e31837', trim: '#ffb612' },
      away: { primary: '#00338d', trim: '#c60c30' },
    })
  })

  it('puts the away side in its alternate when the colors clash', () => {
    const wsh = { color: '#e31837', alternate: '#002b5c' }
    expect(teamKits('KC', 'WSH', { home: chiefs, away: wsh }).away).toEqual({ primary: '#002b5c', trim: '#e31837' })
  })

  it('falls back to a white road kit when the alternate clashes too', () => {
    const twin = { color: '#e31837', alternate: '#e01a3a' }
    expect(teamKits('KC', 'X', { home: chiefs, away: twin }).away).toEqual({ primary: '#f4f4f8', trim: '#e31837' })
  })

  it('uses the stable hashed palette without feed colors', () => {
    const kits = teamKits('KC', 'BUF')
    expect(kits).toEqual(teamKits('KC', 'BUF', {}))
    expect(kits.home.primary).not.toBe(kits.away.primary)
    expect(kits.home.trim).toBe('#f4f4f8')
  })

  it('makes trim the same as the jersey readable', () => {
    const plain = { color: '#123456', alternate: null }
    expect(teamKits('A', 'B', { home: plain }).home.trim).toBe('#f4f4f8')
  })
})

describe('numberInk', () => {
  it('prints the number in the trim, or white when the trim would vanish in its dark outline', () => {
    expect(numberInk({ primary: '#007a33', trim: '#ba9653' })).toBe('#ba9653')
    expect(numberInk({ primary: '#fd5a1e', trim: '#27251f' })).toBe('#ffffff')
    expect(numberInk(undefined)).toBe('#ffffff')
  })
})

describe('paintKit', () => {
  // four pixels: white cloth, shaded cloth, trim, skin
  const pixels = () => new Uint8ClampedArray([255, 255, 255, 255, 120, 120, 140, 255, 200, 40, 40, 255, 200, 150, 110, 255])
  const mask = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0])

  it('paints cloth the primary and trim the trim color, keeping shading', () => {
    const out = paintKit(pixels(), mask, { primary: '#00338d', trim: '#ffb612' })
    expect(rgb(out, 0)).toEqual([0, 51, 141, 255])
    const shaded = rgb(out, 1)
    expect(shaded[2]).toBeLessThan(141)
    expect(shaded[2]).toBeGreaterThan(0)
    expect(rgb(out, 2)[0]).toBeGreaterThan(200)
    expect(rgb(out, 3)).toEqual([200, 150, 110, 255])
  })

  it('lifts a black jersey enough that its folds still show', () => {
    const out = paintKit(pixels(), mask, { primary: '#000000', trim: '#fdb827' })
    expect(rgb(out, 0)[0]).toBeGreaterThan(rgb(out, 1)[0])
  })
})

describe('kitSprite', () => {
  const image = (w, h) => ({ complete: true, naturalWidth: w, naturalHeight: h, width: w, height: h })

  function fakeCanvas() {
    const data = new Uint8ClampedArray(2 * 1 * 4)
    const ctx = {
      drawImage() {},
      getImageData: () => ({ data: data.slice() }),
      putImageData: (img) => (ctx.put = img),
    }
    return { canvas: { width: 0, height: 0, getContext: () => ctx }, ctx }
  }

  it('returns a canvas with the strip repainted', () => {
    const made = []
    const create = () => {
      const c = fakeCanvas()
      made.push(c)
      return c.canvas
    }
    const out = kitSprite(image(2, 1), image(2, 1), { primary: '#ff0000', trim: '#00ff00' }, create)
    expect(out).toBe(made[0].canvas)
    expect(out.width).toBe(2)
    expect(made[0].ctx.put).toBeTruthy()
  })

  it('gives up without loaded art or a 2D canvas', () => {
    expect(kitSprite(null, image(2, 1), {}, () => fakeCanvas().canvas)).toBeNull()
    expect(kitSprite(image(2, 1), { complete: false }, {}, () => fakeCanvas().canvas)).toBeNull()
    expect(kitSprite(image(2, 1), image(2, 1), {}, () => ({ getContext: () => null }))).toBeNull()
  })
})
