import { describe, it, expect } from 'vitest'
import { drawReplay, RIM_FRONT, NET_FRONT, DECAL_ALPHA } from '../drawReplay.js'
import { SPORTS } from '../surfaces.js'
import { frameAt, SCORE_AT } from '../frame.js'
import { teamKits, numberInk } from '../kit.js'

// Records every canvas call (and the style in force) so a frame's drawing
// can be asserted without a real canvas
function fakeCtx() {
  const calls = []
  const state = {}
  const ctx = new Proxy(state, {
    get(target, key) {
      if (key === 'calls') return calls
      if (key in target) return target[key]
      return (...args) => calls.push({ fn: key, args, fillStyle: target.fillStyle, strokeStyle: target.strokeStyle, globalAlpha: target.globalAlpha, smooth: target.imageSmoothingEnabled })
    },
    set(target, key, value) {
      target[key] = value
      return true
    },
  })
  return ctx
}

const img = (w = 10, h = 10) => ({ complete: true, naturalWidth: w, naturalHeight: h })
const teams = { home: 'KC', away: 'BUF' }
const kits = teamKits('KC', 'BUF', { home: { color: '#e31837', alternate: '#ffb612' }, away: { color: '#00338d', alternate: '#c60c30' } })
const colors = { home: kits.home.primary, away: kits.away.primary }
const names = (ctx) => ctx.calls.map((c) => c.fn)
const texts = (ctx) => ctx.calls.filter((c) => c.fn === 'fillText').map((c) => c.args[0])

function draw(sport, play, t, images = {}, prev = null, scale) {
  const ctx = fakeCtx()
  drawReplay(ctx, { sport, cfg: SPORTS[sport], images, frame: frameAt(sport, play, t, prev), side: play.side, teams, colors, kits, scale })
  return ctx
}

// The translate before the last sprite draw: the player with the ball goes on top
function actorTranslate(ctx, sprite) {
  const last = ctx.calls.findLastIndex((c) => c.fn === 'drawImage' && c.args[0] === sprite)
  return ctx.calls.slice(0, last).findLast((c) => c.fn === 'translate')
}

describe('drawReplay', () => {
  const run = { id: '1', side: 'home', kind: 'run', start: 30, end: 40, down: 1, distance: 10, scoring: null }

  it('does nothing without a context or sport', () => {
    expect(() => drawReplay(null, { sport: 'football', cfg: SPORTS.football, images: {} })).not.toThrow()
    const ctx = fakeCtx()
    drawReplay(ctx, { sport: 'hockey', cfg: null, images: {} })
    expect(ctx.calls).toEqual([])
  })

  it('dots the progress trail in the team color under the carrier', () => {
    const ctx = draw('football', run, 0.5)
    const dash = ctx.calls.findIndex((c) => c.fn === 'setLineDash' && c.args[0].length > 0)
    const stroke = ctx.calls.findIndex((c, i) => i > dash && c.fn === 'stroke')
    const ring = ctx.calls.findIndex((c) => c.fn === 'ellipse')
    expect(dash).toBeGreaterThan(-1)
    expect(stroke).toBeGreaterThan(dash)
    expect(stroke).toBeLessThan(ring)
    expect(names(draw('football', { ...run, end: 25 }, 0.5))).not.toContain('setLineDash')
  })

  it('paints the surface art and the sprite frame for the pose', () => {
    const ctx = draw('football', run, 0.5, { surface: img(960, 407), sprite: img(365, 96) })
    const images = ctx.calls.filter((c) => c.fn === 'drawImage')
    expect(images[0].args.slice(1)).toEqual([0, 0, 960, 407])
    // 'run' is the second frame of the strip
    expect(images[1].args[1]).toBe(SPORTS.football.sprite.frameWidth)
    expect(ctx.imageSmoothingEnabled).toBe(false)
  })

  it('draws all 22 players, the ball carrier full size and the rest at 40%', () => {
    const sprite = img(365, 96)
    const draws = draw('football', run, 0.5, { sprite }).calls.filter((c) => c.fn === 'drawImage' && c.args[0] === sprite)
    expect(draws).toHaveLength(22)
    const { frameWidth, frameHeight } = SPORTS.football.sprite
    const full = Math.round(frameWidth * ((SPORTS.football.actorHeight * SPORTS.football.surface.height) / frameHeight))
    expect(draws.at(-1).args[7]).toBe(full)
    for (const d of draws.slice(0, -1)) expect(d.args[7]).toBeCloseTo(full * 0.4, -1)
  })

  it('falls back to flat shapes while art is still loading', () => {
    const ctx = draw('football', run, 0.5, { sprite: { complete: false, naturalWidth: 0 } })
    expect(names(ctx)).not.toContain('drawImage')
    expect(ctx.calls.filter((c) => c.fn === 'fillRect').length).toBeGreaterThan(2)
  })

  it('draws the scrimmage and first-down lines', () => {
    const ctx = draw('football', run, 0)
    const lines = ctx.calls.filter((c) => c.fn === 'fillRect' && c.args[2] === 3)
    expect(lines.map((c) => c.fillStyle)).toEqual(['#4fa3ff', '#ffd400'])
  })

  it('mirrors the sprite for the away side', () => {
    const ctx = draw('football', { ...run, side: 'away', start: 70, end: 60 }, 0.5, { sprite: img() })
    expect(ctx.calls.find((c) => c.fn === 'scale').args).toEqual([-1, 1])
  })

  it('shows a popup, then lets a scoring banner replace it', () => {
    expect(texts(draw('football', { ...run, kind: 'sack', end: 22 }, 1))).toContain('SACK!')
    const td = { ...run, kind: 'touchdown', via: 'run', end: 105, scoring: { points: 6 }, player: { name: 'KC RB' } }
    const ctx = draw('football', td, 1)
    expect(texts(ctx)).toEqual(expect.arrayContaining(['TOUCHDOWN!', 'KC RB  +6', 'KC']))
    expect(names(ctx)).toContain('arc')
  })

  it("prints the new score on the banner, the scorer's line highlighted", () => {
    const td = { ...run, kind: 'touchdown', via: 'run', end: 105, scoring: { points: 6 }, homeScore: 13, awayScore: 7 }
    const ctx = draw('football', td, 1)
    const lines = ctx.calls.filter((c) => c.fn === 'fillText' && /^(BUF|KC) \d+$/.test(c.args[0]))
    expect(lines.map((c) => [c.args[0], c.fillStyle])).toEqual([
      ['BUF 7', '#ffffff'],
      ['KC 13', '#ffd400'],
    ])
  })

  it("puts the scorer's headshot, else the team logo, in the face icon", () => {
    const fg = { ...run, kind: 'field-goal', start: 75, end: 110, made: true, scoring: { points: 3 } }
    const logo = img(500, 500)
    const withLogo = draw('football', fg, 1, { logos: { home: logo } })
    expect(withLogo.calls.some((c) => c.fn === 'drawImage' && c.args[0] === logo)).toBe(true)
    // nothing is lettered inside the face's clip
    const clip = withLogo.calls.findIndex((c) => c.fn === 'clip')
    const unclip = withLogo.calls.findIndex((c, i) => i > clip && c.fn === 'restore')
    expect(withLogo.calls.slice(clip, unclip).some((c) => c.fn === 'fillText')).toBe(false)
    const head = img(350, 254)
    const withHead = draw('football', fg, 1, { headshot: head, logos: { home: logo } })
    expect(withHead.calls.some((c) => c.fn === 'drawImage' && c.args[0] === head)).toBe(true)
  })

  it("draws the acting side's team-kit strip in place of the white one", () => {
    const white = img(365, 96)
    // kit strips are canvases: no complete/naturalWidth
    const home = { width: 365, height: 96 }
    const away = { width: 365, height: 96 }
    const sprites = (side) =>
      draw('football', { ...run, side }, 0.5, { sprite: white, kits: { home, away } })
        .calls.filter((c) => c.fn === 'drawImage')
        .map((c) => c.args[0])
    // both teams take the field; the side with the ball is drawn last, on top
    expect(new Set(sprites('home'))).toEqual(new Set([home, away]))
    expect(sprites('home').at(-1)).toBe(home)
    expect(sprites('away').at(-1)).toBe(away)
    expect(sprites('home')).not.toContain(white)
    expect(draw('football', run, 0.5, { sprite: white }).calls.find((c) => c.fn === 'drawImage').args[0]).toBe(white)
  })

  describe("the scorer's number", () => {
    const td = { ...run, kind: 'touchdown', via: 'run', end: 105, scoring: { points: 6 }, player: { name: 'Travis Kelce', jersey: '87' } }
    const number = (ctx) => ctx.calls.find((c) => c.fn === 'fillText' && c.args[0] === '87')

    it('goes on the jersey in the trim color once the score lands', () => {
      expect(number(draw('football', td, SCORE_AT - 0.05, { sprite: img(365, 96) }))).toBeUndefined()
      const n = number(draw('football', td, 1, { sprite: img(365, 96) }))
      expect(n.fillStyle).toBe('#ffb612')
    })

    it('sits on the chest of the pose, mirrored with the sprite', () => {
      const x = (side, end) => number(draw('football', { ...td, side, end }, 1, { sprite: img(365, 96) })).args[1]
      const frame = (side, end) => frameAt('football', { ...td, side, end }, 1)
      const [cx] = SPORTS.football.chest.celebrate
      const scale = (SPORTS.football.actorHeight * SPORTS.football.surface.height) / SPORTS.football.sprite.frameHeight
      const actorX = (side, end) => Math.round(frame(side, end).actor.x * SPORTS.football.surface.width)
      const off = (cx - SPORTS.football.sprite.frameWidth / 2) * scale
      expect(x('home', 105)).toBeCloseTo(actorX('home', 105) + off, 0)
      expect(x('away', -5)).toBeCloseTo(actorX('away', -5) - off, 0)
    })

    it('leads the banner line, and is left off when the feed has no number', () => {
      expect(texts(draw('football', td, 1))).toContain('#87 Travis Kelce  +6')
      const plain = draw('football', { ...td, player: { name: 'Travis Kelce' } }, 1, { sprite: img(365, 96) })
      expect(texts(plain)).toContain('Travis Kelce  +6')
      expect(texts(plain).some((t) => /^#?\d+$/.test(t))).toBe(false)
    })
  })

  describe('an assisted basket', () => {
    const layup = { id: '1', side: 'away', kind: 'layup', spot: { x: 0.15, y: 0.5 }, made: true, assisted: true, scoring: { points: 2 }, player: { name: 'Jalen Brunson', jersey: '11' }, assister: { name: 'Josh Hart', jersey: '3' } }
    const sprite = img(352, 96)
    const number = (ctx, n) => ctx.calls.find((c) => c.fn === 'fillText' && c.args[0] === n)

    it("shows the passer's number on the passer and the scorer's on the shooter, in their kit's trim", () => {
      const ctx = draw('basketball', layup, 0.2, { sprite })
      const f = frameAt('basketball', layup, 0.2)
      const passer = f.players.find((p) => p.role === f.passer)
      const W = SPORTS.basketball.surface.width
      expect(Math.abs(number(ctx, '3').args[1] - passer.x * W)).toBeLessThan(15)
      expect(Math.abs(number(ctx, '11').args[1] - f.actor.x * W)).toBeLessThan(15)
      expect(number(ctx, '3').fillStyle).toBe(number(ctx, '11').fillStyle)
    })

    it('draws the ball over everyone, off the sprite frame', () => {
      const ctx = draw('basketball', layup, 0.26, { sprite })
      const f = frameAt('basketball', layup, 0.26)
      const lastSprite = ctx.calls.findLastIndex((c) => c.fn === 'drawImage' && c.args[0] === sprite)
      const ball = ctx.calls.findIndex((c, i) => i > lastSprite && c.fn === 'ellipse' && c.fillStyle === '#f07c1e')
      expect(ball).toBeGreaterThan(lastSprite)
      const { width: W, height: H } = SPORTS.basketball.surface
      expect(ctx.calls[ball].args[0]).toBeCloseTo(f.ball.x * W)
      expect(ctx.calls[ball].args[1]).toBeCloseTo((f.ball.y - f.ball.lift) * H)
    })
  })

  describe('scoring ends', () => {
    const W = SPORTS.football.surface.width
    const { endZones } = SPORTS.football
    const inZone = (x, [a, b]) => x >= a * W && x <= b * W
    const homeLogo = img(500, 500)
    const awayLogo = img(500, 500)
    const logoAt = (ctx, logo) => ctx.calls.find((c) => c.fn === 'drawImage' && c.args[0] === logo)
    const centerX = (call) => call.args[1] + call.args[3] / 2

    it('paints each end zone with the logo of the team that scores there', () => {
      const ctx = draw('football', run, 0.5, { logos: { home: homeLogo, away: awayLogo } })
      expect(inZone(centerX(logoAt(ctx, awayLogo)), endZones.left)).toBe(true)
      expect(inZone(centerX(logoAt(ctx, homeLogo)), endZones.right)).toBe(true)
    })

    it('tints the end zones in team colors and spells the team without a logo', () => {
      const ctx = draw('football', run, 0.5)
      const tint = (color) => ctx.calls.find((c) => c.fn === 'fillRect' && c.fillStyle === color && c.args[3] > 300)
      expect(inZone(tint(colors.away).args[0], endZones.left)).toBe(true)
      expect(inZone(tint(colors.home).args[0], endZones.right)).toBe(true)
      // the lettering is rotated into the zone, so it's drawn at the origin
      const rotations = ctx.calls.filter((c) => c.fn === 'rotate').map((c) => Math.sign(c.args[0]))
      expect(rotations).toEqual(expect.arrayContaining([-1, 1]))
      expect(texts(ctx)).toEqual(expect.arrayContaining(['BUF', 'KC']))
    })

    it('paints the end zones before a play is picked, under the players', () => {
      const ctx = fakeCtx()
      drawReplay(ctx, { sport: 'football', cfg: SPORTS.football, images: { logos: { home: homeLogo } }, frame: null, teams, colors })
      expect(logoAt(ctx, homeLogo)).toBeDefined()
      const played = draw('football', run, 0.5, { logos: { home: homeLogo }, sprite: img(365, 96) })
      const logo = played.calls.indexOf(logoAt(played, homeLogo))
      const ring = played.calls.findIndex((c) => c.fn === 'ellipse')
      expect(logo).toBeLessThan(ring)
    })

    describe('backboard decals', () => {
      const BW = SPORTS.basketball.surface.width
      const play = { id: '1', side: 'home', kind: 'three', spot: { x: 0.7, y: 0.4 }, made: false }
      const columns = (ctx, logo) => ctx.calls.filter((c) => c.fn === 'drawImage' && c.args[0] === logo)
      // [source x, dest x, dest y, dest height] per logo column
      const strips = (ctx, logo) => columns(ctx, logo).map((c) => [c.args[1], c.args[5], c.args[6], c.args[8]])

      it("puts each team's logo on the backboard it shoots at", () => {
        const ctx = draw('basketball', play, 0, { hoop: img(119, 160), logos: { home: homeLogo, away: awayLogo } })
        expect(columns(ctx, awayLogo).every((c) => c.args[5] < BW * 0.1)).toBe(true)
        expect(columns(ctx, homeLogo).every((c) => c.args[5] > BW * 0.9)).toBe(true)
        expect(columns(ctx, homeLogo).length).toBeGreaterThan(10)
      })

      it('slants the logo to the glass: taller at the near edge, reading left to right on both boards', () => {
        const ctx = draw('basketball', play, 0, { hoop: img(119, 160), logos: { home: homeLogo, away: awayLogo } })
        for (const [logo, nearIsLeft] of [[awayLogo, true], [homeLogo, false]]) {
          const s = strips(ctx, logo)
          // source columns advance with screen x, so neither board is mirrored
          for (let i = 1; i < s.length; i++) {
            expect(s[i][0]).toBeGreaterThan(s[i - 1][0])
            expect(s[i][1]).toBeGreaterThan(s[i - 1][1])
          }
          const [first, last] = [s[0], s[s.length - 1]]
          const [near, far] = nearIsLeft ? [first, last] : [last, first]
          expect(near[3]).toBeGreaterThan(far[3] * 1.2)
          // the far edge's top dips lower, as on the art
          expect(far[2]).toBeGreaterThan(near[2])
        }
      })

      it('lets the glass show through and leaves the shooter square uncovered', () => {
        const ctx = draw('basketball', play, 0, { hoop: img(119, 160), logos: { home: homeLogo, away: awayLogo } })
        expect(columns(ctx, homeLogo).every((c) => c.globalAlpha === DECAL_ALPHA)).toBe(true)
        expect(DECAL_ALPHA).toBeLessThan(1)
        expect(ctx.calls.some((c) => c.fn === 'fillRect' && c.fillStyle === '#f4f4f8')).toBe(false)
      })

      it('tints the decal area in the team color without a logo', () => {
        const ctx = draw('basketball', play, 0, { hoop: img(119, 160) })
        const decals = ctx.calls
          .map((c, i) => ({ c, i }))
          .filter(({ c, i }) => c.fn === 'fill' && c.globalAlpha === DECAL_ALPHA && ctx.calls[i - 1].fn === 'closePath')
          .map(({ c, i }) => ({ color: c.fillStyle, x: ctx.calls.slice(0, i).findLast((m) => m.fn === 'moveTo').args[0] }))
        expect(decals).toEqual([
          { color: colors.away, x: expect.any(Number) },
          { color: colors.home, x: expect.any(Number) },
        ])
        expect(decals[0].x).toBeLessThan(BW / 2)
        expect(decals[1].x).toBeGreaterThan(BW / 2)
      })
    })
  })

  it('draws in surface units at any backing scale', () => {
    const at = (scale) => draw('football', run, 0.5, {}, null, scale).calls.find((c) => c.fn === 'setTransform').args
    expect(at(3)).toEqual([3, 0, 0, 3, 0, 0])
    expect(at(undefined)).toEqual([1, 0, 0, 1, 0, 0])
  })

  describe("the scorer's face", () => {
    const td = { ...run, kind: 'touchdown', start: 80, end: 100, scoring: { points: 6 } }
    const head = img(350, 254)
    const sprite = img(365, 96)
    const faces = (ctx) => ctx.calls.filter((c) => c.fn === 'drawImage' && c.args[0] === head)
    const centre = (c) => [c.args[5] + c.args[7] / 2, c.args[6] + c.args[8] / 2]

    // Where a pose's head lands on the surface, mirrored for a flipped actor
    function headSpot(play) {
      const { sprite: s, heads, actorHeight, surface } = SPORTS.football
      const { actor } = frameAt('football', play, 1)
      const scale = (actorHeight * surface.height) / s.frameHeight
      const dw = Math.round(s.frameWidth * scale)
      const dx = (heads[actor.pose][0] - s.frameWidth / 2) * (dw / s.frameWidth)
      const top = Math.round(actor.y * surface.height) - Math.round(s.frameHeight * scale)
      return [Math.round(actor.x * surface.width) + (actor.flip ? -dx : dx), top + heads[actor.pose][1] * scale]
    }

    it('is a smoothed, square crop of the photo so it is neither blocky nor squashed', () => {
      const [banner] = faces(draw('football', td, 1, { headshot: head, sprite }))
      // the middle 254px of a 350x254 headshot
      expect(banner.args.slice(1, 5)).toEqual([48, 0, 254, 254])
      expect(banner.smooth).toBe(true)
    })

    it("sits on the sprite's head once the score lands", () => {
      expect(faces(draw('football', td, SCORE_AT - 0.05, { headshot: head, sprite }))).toHaveLength(0)
      const ctx = draw('football', td, 1, { headshot: head, sprite })
      expect(faces(ctx)).toHaveLength(2)
      const [x, y] = headSpot(td)
      expect(faces(ctx).some((c) => Math.abs(centre(c)[0] - x) < 1 && Math.abs(centre(c)[1] - y) < 1)).toBe(true)
    })

    it('mirrors the head spot, not the photo, when the scorer runs left', () => {
      const away = { ...td, side: 'away', start: 20, end: 0 }
      expect(frameAt('football', away, 1).actor.flip).toBe(true)
      const ctx = draw('football', away, 1, { headshot: head, sprite })
      const [x] = headSpot(away)
      expect(faces(ctx).some((c) => Math.abs(centre(c)[0] - x) < 1)).toBe(true)
      expect(faces(ctx).every((c) => c.args[7] > 0)).toBe(true)
    })

    it('falls back to the team logo, and skips plays that do not score', () => {
      const logo = img(500, 500)
      const withLogo = draw('football', td, 1, { sprite, logos: { home: logo } })
      const logos = (ctx) => ctx.calls.filter((c) => c.fn === 'drawImage' && c.args[0] === logo).length
      // banner and head, on top of the end-zone decal every frame has
      expect(logos(withLogo) - logos(draw('football', run, 1, { sprite, logos: { home: logo } }))).toBe(2)
      expect(faces(draw('football', run, 1, { headshot: head, sprite }))).toHaveLength(0)
    })

    it("goes on the interceptor's head, in the defense's colors, with no points", () => {
      const pick = { ...run, kind: 'interception', start: 20, end: 45, homeScore: 10, awayScore: 3, player: { name: 'Kyle Hamilton', jersey: '14' } }
      const ctx = draw('football', pick, 1, { headshot: head, sprite })
      expect(faces(ctx)).toHaveLength(2)
      const [x, y] = headSpot(pick)
      expect(faces(ctx).some((c) => Math.abs(centre(c)[0] - x) < 1 && Math.abs(centre(c)[1] - y) < 1)).toBe(true)
      expect(texts(ctx)).toEqual(expect.arrayContaining(['INTERCEPTION!', '#14 Kyle Hamilton', 'BUF 3', 'KC 10']))
      expect(texts(ctx).some((t) => t.includes('+'))).toBe(false)
      // nothing went on the board, so neither score line is picked out
      const lines = ctx.calls.filter((c) => c.fn === 'fillText' && /^(BUF|KC) \d+$/.test(c.args[0]))
      expect(lines.map((c) => c.fillStyle)).toEqual(['#ffffff', '#ffffff'])
      // the banner trim and the jersey number are the defense's
      expect(ctx.calls.some((c) => c.fn === 'fillRect' && c.fillStyle === colors.away && c.args[3] === 4)).toBe(true)
      expect(ctx.calls.find((c) => c.fn === 'fillText' && c.args[0] === '14').fillStyle).toBe(numberInk(kits.away))
    })

    it('stays on the banner alone when the other side scores, as on a safety', () => {
      const safety = { ...run, kind: 'safety', start: 5, end: -2, scorer: 'away', scoring: { points: 2 } }
      expect(faces(draw('football', safety, 1, { headshot: head, sprite }))).toHaveLength(1)
    })
  })

  it('draws a ball in flight with its shadow', () => {
    const ctx = draw('basketball', { id: '1', side: 'home', kind: 'three', spot: { x: 0.7, y: 0.4 }, made: false }, 0.6)
    expect(ctx.calls.filter((c) => c.fn === 'ellipse').length).toBeGreaterThanOrEqual(3)
  })

  describe('standing hoops', () => {
    const bb = (over) => ({ id: '1', side: 'home', kind: 'three', spot: { x: 0.7, y: 0.4 }, made: true, scoring: { points: 3 }, ...over })
    const hoopArt = img(119, 160)
    const W = SPORTS.basketball.surface.width
    const H = SPORTS.basketball.surface.height
    // lowest net point drawn right of center (the home hoop)
    const netBottom = (ctx) =>
      Math.max(...ctx.calls.filter((c) => c.fn === 'lineTo' && c.strokeStyle === NET_FRONT && c.args[0] > W / 2).map((c) => c.args[1]))

    it('stands the backboard art at both ends, mirrored for the right', () => {
      const ctx = draw('basketball', bb(), 0, { hoop: hoopArt })
      expect(ctx.calls.filter((c) => c.fn === 'drawImage' && c.args[0] === hoopArt)).toHaveLength(2)
      expect(ctx.calls.some((c) => c.fn === 'scale' && c.args[0] === -1)).toBe(true)
    })

    it('draws the hoops before any play is picked, and plain shapes while art loads', () => {
      const ctx = fakeCtx()
      drawReplay(ctx, { sport: 'basketball', cfg: SPORTS.basketball, images: {}, frame: null, teams, colors })
      expect(ctx.calls.filter((c) => c.fn === 'stroke' && c.strokeStyle === RIM_FRONT)).toHaveLength(2)
      expect(names(ctx)).not.toContain('drawImage')
    })

    it('puts the rim up at rim height, not on the floor', () => {
      const ctx = draw('basketball', bb(), 0)
      const rim = ctx.calls.filter((c) => c.fn === 'lineTo' && c.strokeStyle === RIM_FRONT)
      const floor = SPORTS.basketball.hoops.right.y * H
      expect(rim.length).toBeGreaterThan(0)
      expect(Math.max(...rim.map((c) => floor - c.args[1]))).toBeGreaterThan(SPORTS.basketball.hoop.rimLift * H * 0.8)
    })

    it('draws the ball between the back and front of the rim as it drops through', () => {
      const ctx = draw('basketball', bb(), SCORE_AT)
      const ball = ctx.calls.findIndex((c) => c.fn === 'fill' && c.fillStyle === '#f07c1e')
      const fronts = ctx.calls.map((c, i) => (c.fn === 'stroke' && c.strokeStyle === RIM_FRONT ? i : -1)).filter((i) => i >= 0)
      expect(ball).toBeGreaterThan(-1)
      expect(fronts.some((i) => i > ball)).toBe(true)
    })

    it('stretches the net down when the ball swishes through', () => {
      const rest = netBottom(draw('basketball', bb(), 0.5))
      const swish = Math.max(...[0.6, 0.62, 0.64].map((t) => netBottom(draw('basketball', bb(), t))))
      expect(swish).toBeGreaterThan(rest + 3)
    })

    it('drops the score banner below the hoops so the swish stays in view', () => {
      const bannerY = (sport, play) => draw(sport, play, 1).calls.find((c) => c.fn === 'fillRect' && c.fillStyle === 'rgba(10, 10, 26, 0.82)').args[1]
      expect(bannerY('basketball', bb())).toBeGreaterThan(H / 2)
      const fg = { id: '1', side: 'home', kind: 'field-goal', start: 75, end: 110, made: true, scoring: { points: 3 } }
      expect(bannerY('football', fg)).toBeLessThan(SPORTS.football.surface.height / 2)
    })

    it('lifts the dunker off the floor while the ring stays down', () => {
      const dunk = bb({ kind: 'dunk', spot: { x: 0.8, y: 0.5 }, scoring: { points: 2 } })
      const sprite = img(280, 96)
      const y = (t) => actorTranslate(draw('basketball', dunk, t, { sprite }), sprite).args[1]
      expect(y(0.7)).toBeLessThan(y(1) - 5)
    })
  })

  it('lights up occupied bases', () => {
    const play = { id: '1', side: 'away', kind: 'single', hit: { x: 0.6, y: 0.5 }, onBase: [true, false, true] }
    const ctx = draw('baseball', play, 1)
    const diamonds = ctx.calls.filter((c) => c.fn === 'fillRect' && c.args[0] === -7)
    expect(diamonds).toHaveLength(2)
  })
})
