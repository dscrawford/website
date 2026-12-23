import { poseIndex, scoringEnd } from './surfaces.js'
import { numberInk } from './kit.js'

const BALLS = {
  football: { color: '#8b4a1f', rx: 5, ry: 3.5 },
  basketball: { color: '#f07c1e', rx: 6, ry: 6 },
  baseball: { color: '#ffffff', rx: 3.5, ry: 3.5 },
}

const TONES = { info: '#ffffff', alert: '#ff6b6b', muted: '#c9c9d6', flag: '#ffd400' }

// images must have loaded; canvases (the team-kit strips) are always ready
const ready = (img) => Boolean(img) && ('complete' in img ? img.complete && img.naturalWidth > 0 : img.width > 0)

// Logos are big photos shrunk a lot; nearest-neighbour turns them to noise
function drawLogo(ctx, logo, x, y, size) {
  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(logo, x - size / 2, y - size / 2, size, size)
  ctx.restore()
}

// Each end zone is painted for the team that scores in it, so a touchdown
// visibly lands on that team's paint
function drawEndZones(ctx, { cfg, ends, w, h }) {
  const { endZones } = cfg
  const top = endZones.top * h
  const height = (endZones.bottom - endZones.top) * h
  for (const { end, color, logo, abbreviation } of ends) {
    const [a, b] = endZones[end]
    const x = a * w
    const width = (b - a) * w
    const cx = x + width / 2
    const cy = top + height / 2
    ctx.globalAlpha = 0.65
    ctx.fillStyle = color
    ctx.fillRect(x, top, width, height)
    ctx.globalAlpha = 1

    // lettering reads up the left zone and down the right, facing the field
    const turn = end === 'left' ? -Math.PI / 2 : Math.PI / 2
    const size = Math.round(width * 0.42)
    const offsets = ready(logo) ? [-height * 0.3, height * 0.3] : [0]
    for (const dy of offsets) {
      ctx.save()
      ctx.translate(cx, cy + dy)
      ctx.rotate(turn)
      pixelText(ctx, abbreviation, 0, 0, { size, color: '#ffffff' })
      ctx.restore()
    }
    if (!ready(logo)) continue
    const r = width * 0.4
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.fill()
    drawLogo(ctx, logo, cx, cy, r * 1.6)
  }
}

function drawLines(ctx, frame, w, h) {
  const { scrimmage, firstDown } = frame.markers ?? {}
  ctx.globalAlpha = 0.85
  if (scrimmage != null) {
    ctx.fillStyle = '#4fa3ff'
    ctx.fillRect(Math.round(scrimmage * w) - 1, 0, 3, h)
  }
  if (firstDown != null) {
    ctx.fillStyle = '#ffd400'
    ctx.fillRect(Math.round(firstDown * w) - 1, 0, 3, h)
  }
  ctx.globalAlpha = 1
}

function drawTrail(ctx, trail, color, w, h) {
  if (!trail) return
  const y = Math.round(trail.from.y * h) - 2
  const x0 = trail.from.x * w
  const x1 = trail.to.x * w
  ctx.save()
  ctx.lineCap = 'round'
  // round caps on near-zero dashes make dots; the dark pass outlines them on the grass
  for (const [style, width] of [['rgba(10, 10, 26, 0.6)', 8], [color, 5]]) {
    ctx.strokeStyle = style
    ctx.fillStyle = style
    ctx.lineWidth = width
    ctx.setLineDash([0.1, 11])
    ctx.beginPath()
    ctx.moveTo(x0, y)
    ctx.lineTo(x1, y)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.arc(x0, y, width - 1, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawBases(ctx, onBase, bases, w, h) {
  onBase.forEach((on, i) => {
    if (!on) return
    const { x, y } = bases[i + 1]
    ctx.save()
    ctx.translate(x * w, y * h)
    ctx.rotate(Math.PI / 4)
    ctx.fillStyle = '#ffd400'
    ctx.strokeStyle = '#1a1a2e'
    ctx.lineWidth = 2
    ctx.fillRect(-7, -7, 14, 14)
    ctx.strokeRect(-7, -7, 14, 14)
    ctx.restore()
  })
}

// The scorer's face as a big head on the sprite, sized off the surface so it
// reads at a glance whatever the sprite scale
const BIG_HEAD = 0.045

function drawActor(ctx, { cfg, sport, sprite, actor, color, number, w, h, face, abbreviation }) {
  const { frameWidth: fw, frameHeight: fh } = cfg.sprite
  const size = actor.size ?? 1
  const scale = (cfg.actorHeight * h * size) / fh
  const dw = Math.round(fw * scale)
  const dh = Math.round(fh * scale)
  const x = Math.round(actor.x * w)
  const y = Math.round(actor.y * h)
  // off the floor (a dunk), the ring stays down as a shadow
  const top = y - dh - Math.round((actor.lift ?? 0) * h)

  // Team-colored ring under the feet; the one with the ball wears it brightest
  ctx.fillStyle = color
  ctx.globalAlpha = size < 1 ? 0.45 : 0.75
  ctx.beginPath()
  ctx.ellipse(x, y - 2, dw * 0.38, dw * 0.12, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1

  if (!ready(sprite)) {
    ctx.fillStyle = color
    ctx.fillRect(x - 6, top, 12, dh)
  } else {
    ctx.save()
    ctx.translate(x, top)
    if (actor.flip) ctx.scale(-1, 1)
    ctx.drawImage(sprite, poseIndex(sport, actor.pose) * fw, 0, fw, fh, -dw / 2, 0, dw, dh)
    ctx.restore()
  }

  // the number and face are drawn upright, so only their spots are mirrored
  const mirror = (px) => (px - fw / 2) * scale * (actor.flip ? -1 : 1)
  const chest = number && cfg.chest?.[actor.pose]
  if (chest) {
    pixelText(ctx, number.text, x + mirror(chest[0]), top + chest[1] * scale, { size: Math.max(8, Math.round(dh * 0.15)), color: number.color })
  }
  if (!abbreviation) return
  const [hx, hy] = cfg.heads[actor.pose] ?? cfg.heads[cfg.sprite.poses[0]]
  drawFace(ctx, { x: x + mirror(hx), y: top + hy * scale, r: BIG_HEAD * h * size, color, face, abbreviation, ring: 2 })
}

function drawBall(ctx, sport, ball, w, h) {
  if (!ball) return
  const { color, rx, ry } = BALLS[sport]
  const x = ball.x * w
  const y = ball.y * h
  const lifted = y - (ball.lift ?? 0) * h
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry * 0.5, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = color
  ctx.strokeStyle = '#1a1a2e'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.ellipse(x, lifted, rx, ry, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
}

function pixelText(ctx, text, x, y, { size, color, align = 'center' }) {
  ctx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.lineWidth = Math.max(3, size / 4)
  ctx.strokeStyle = '#0a0a1a'
  ctx.lineJoin = 'round'
  ctx.strokeText(text, x, y)
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
}

function drawPopup(ctx, popup, w, h) {
  if (!popup?.text) return
  const x = Math.min(w - 60, Math.max(60, popup.x * w))
  const y = Math.max(24, popup.y * h - h * 0.2)
  pixelText(ctx, popup.text, x, y, { size: Math.round(h * 0.05), color: TONES[popup.tone] ?? TONES.info })
}

// The face icon: player headshot when the feed has one, else team logo, else
// the abbreviation on the team color
function drawFace(ctx, { x, y, r, color, face, abbreviation, ring = 3 }) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  ctx.lineWidth = ring
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  ctx.clip()
  if (ready(face)) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
    // photos, unlike the pixel art, want smoothing; the centre square keeps
    // a 350x254 headshot from being squashed into the circle
    const side = Math.min(face.naturalWidth, face.naturalHeight)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(face, (face.naturalWidth - side) / 2, 0, side, side, x - r, y - r, r * 2, r * 2)
  } else {
    pixelText(ctx, abbreviation, x, y + 1, { size: Math.round(r * 0.62), color: '#ffffff' })
  }
  ctx.restore()
}

function drawBanner(ctx, { banner, teams, colors, face, w, h, at }) {
  if (!banner) return
  const color = colors[banner.side]
  const bh = Math.round(h * 0.2)
  const y = at === 'bottom' ? h - bh - Math.round(h * 0.04) : Math.round(h * 0.04)
  ctx.fillStyle = 'rgba(10, 10, 26, 0.82)'
  ctx.fillRect(0, y, w, bh)
  ctx.fillStyle = color
  ctx.fillRect(0, y, w, 4)
  ctx.fillRect(0, y + bh - 4, w, 4)

  const r = bh * 0.36
  const fx = w * 0.12
  drawFace(ctx, { x: fx, y: y + bh / 2, r, color, face, abbreviation: teams[banner.side] })

  pixelText(ctx, banner.title, w / 2, y + bh * 0.4, { size: Math.round(bh * 0.26), color: '#ffd400' })
  const { name, jersey } = banner.player ?? {}
  const sub = [jersey && name ? `#${jersey} ${name}` : name, banner.points != null && `+${banner.points}`].filter(Boolean).join('  ')
  pixelText(ctx, sub, w / 2, y + bh * 0.76, { size: Math.round(bh * 0.14), color: '#ffffff' })

  // The new score opposite the face, away over home like the HUD; a pick that
  // doesn't score picks out neither line
  if (!banner.score) return
  const size = Math.round(bh * 0.2)
  ;['away', 'home'].forEach((side, i) => {
    const text = `${teams[side]} ${banner.score[side]}`
    const scored = side === banner.side && banner.points != null
    pixelText(ctx, text, w * 0.88, y + bh * (0.32 + i * 0.36), { size, color: scored ? '#ffd400' : '#ffffff' })
  })
}

// ---- standing hoop ---------------------------------------------------------
// Top-down court, upright hoop: the rim floats `rimLift` above its floor spot

export const RIM_FRONT = '#ff6a1f'
const RIM_BACK = '#a8401a'
export const NET_FRONT = '#f4f4f8'
const NET_BACK = '#8d90a3'
const NET_STRINGS = 10

function hoopGeometry(cfg, side, state, w, h) {
  const { hoop } = cfg
  const spot = cfg.hoops[side]
  const shake = state?.shake ?? 0
  const r = hoop.rimRadius
  const cy = spot.y * h - hoop.rimLift * h
  return {
    face: side === 'left' ? 1 : -1, // the rim reaches toward center court
    cx: spot.x * w + shake,
    cy: cy - Math.abs(shake) * 0.3,
    floor: spot.y * h,
    r,
    ry: r * 0.38,
    scale: (hoop.rimLift * h) / (hoop.height - hoop.mount.y),
    dip: (state?.dip ?? 0) * h,
    depth: hoop.netDepth * h * Math.max(0.35, 1 + 0.6 * (state?.stretch ?? 0)),
    squeeze: 1 - 0.3 * Math.max(0, state?.stretch ?? 0),
    sway: (state?.sway ?? 0) * r,
  }
}

// A point on the ring `f` of the way down the net (0 = the rim itself). The
// rim bends down away from the board when a dunker hangs on it
function netPoint(g, theta, f) {
  const radius = g.r * (1 - 0.42 * f) * (f > 0 ? g.squeeze : 1)
  const bend = (g.dip * (1 + g.face * Math.cos(theta))) / 2
  return {
    x: g.cx + g.sway * f * f + radius * Math.cos(theta),
    y: g.cy + g.depth * f + g.ry * (1 - 0.3 * f) * Math.sin(theta) + bend * (1 - f * 0.5),
  }
}

const isBack = (theta) => Math.sin(theta) < 0

function strokePath(ctx, points, color, width) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
  ctx.stroke()
}

function drawNet(ctx, g, back) {
  const step = (Math.PI * 2) / NET_STRINGS
  for (let i = 0; i < NET_STRINGS; i++) {
    const theta = i * step
    // two strings per knot crossing to the neighbours make the diamond mesh
    for (const lean of [-0.5, 0.5]) {
      const mid = theta + lean * step
      if (isBack((theta + mid) / 2) !== back) continue
      const pts = [netPoint(g, theta, 0), netPoint(g, mid, 0.5), netPoint(g, theta, 1)]
      strokePath(ctx, pts, back ? NET_BACK : NET_FRONT, back ? 1 : 1.25)
    }
  }
}

function rimArc(g, from, to) {
  const pts = []
  for (let k = 0; k <= 16; k++) pts.push(netPoint(g, from + ((to - from) * k) / 16, 0))
  return pts
}

function drawStanchion(ctx, cfg, img, g) {
  const { hoop } = cfg
  const s = g.scale
  const mountX = g.cx - g.face * (g.r + 2)
  if (!ready(img)) {
    // plain pole and board until the art loads
    ctx.fillStyle = '#7d8597'
    ctx.fillRect(mountX - g.face * 34 - 3, g.cy - 30, 6, g.floor - g.cy + 30)
    ctx.fillStyle = '#f4f4f8'
    ctx.fillRect(mountX - (g.face > 0 ? 6 : 0), g.cy - 52, 6, 60)
    return
  }
  ctx.save()
  ctx.translate(mountX, g.cy)
  if (g.face < 0) ctx.scale(-1, 1)
  ctx.drawImage(img, -hoop.mount.x * s, -hoop.mount.y * s, hoop.width * s, hoop.height * s)
  ctx.restore()
}

export const DECAL_ALPHA = 0.75

// The decal's outline on screen at `u` across the glass (0 = near edge): x,
// and the top and bottom of the column there
function decalColumn(cfg, g, u) {
  const { mount, board } = cfg.hoop
  const { near, far, decal } = board
  const lerp = (a, b, f) => a + (b - a) * f
  const across = lerp(decal.u[0], decal.u[1], u)
  const top = lerp(near.top, far.top, across)
  const bottom = lerp(near.bottom, far.bottom, across)
  const spriteY = (v) => g.cy + (lerp(top, bottom, v) - mount.y) * g.scale
  const mountX = g.cx - g.face * (g.r + 2)
  return {
    x: mountX + g.face * (lerp(near.x, far.x, across) - mount.x) * g.scale,
    top: spriteY(decal.v[0]),
    bottom: spriteY(decal.v[1]),
  }
}

// Canvas has no perspective transform, so the logo goes on in 1px columns
// stretched to the glass's slant; drawn unmirrored so both boards read L→R
function drawBoardMark(ctx, cfg, g, mark) {
  if (!mark) return
  const a = decalColumn(cfg, g, 0)
  const b = decalColumn(cfg, g, 1)
  ctx.save()
  ctx.globalAlpha = DECAL_ALPHA
  if (!ready(mark.logo)) {
    ctx.fillStyle = mark.color
    ctx.beginPath()
    ctx.moveTo(a.x, a.top)
    ctx.lineTo(b.x, b.top)
    ctx.lineTo(b.x, b.bottom)
    ctx.lineTo(a.x, a.bottom)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
    return
  }
  ctx.imageSmoothingEnabled = true
  const { logo } = mark
  const columns = Math.max(1, Math.ceil(Math.abs(b.x - a.x)))
  const sw = logo.naturalWidth / columns
  for (let i = 0; i < columns; i++) {
    // walk the screen left to right; on the right hoop that's far to near
    const u = (i + 0.5) / columns
    const col = decalColumn(cfg, g, g.face > 0 ? u : 1 - u)
    const x = Math.min(a.x, b.x) + i
    // +0.5 px overlap hides seams between columns
    ctx.drawImage(logo, i * sw, 0, sw, logo.naturalHeight, x, col.top, 1.5, col.bottom - col.top)
  }
  ctx.restore()
}

function drawHoopBack(ctx, cfg, img, g, mark) {
  ctx.fillStyle = 'rgba(0,0,0,0.22)'
  ctx.beginPath()
  ctx.ellipse(g.cx, g.floor, g.r * 1.3, g.ry * 1.3, 0, 0, Math.PI * 2)
  ctx.fill()
  drawStanchion(ctx, cfg, img, g)
  drawBoardMark(ctx, cfg, g, mark)
  drawNet(ctx, g, true)
  strokePath(ctx, rimArc(g, Math.PI, Math.PI * 2), RIM_BACK, 2.5)
}

function drawHoopFront(ctx, g) {
  drawNet(ctx, g, false)
  strokePath(ctx, rimArc(g, 0, Math.PI), RIM_FRONT, 3)
}

function hoopsFor(cfg, frame, w, h) {
  if (!cfg.hoop) return []
  return ['left', 'right'].map((side) => ({ end: side, ...hoopGeometry(cfg, side, frame?.hoop?.side === side ? frame.hoop : null, w, h) }))
}

// Who scores at which end, with what to mark it with
function scoringEnds({ teams, colors, images }) {
  return ['away', 'home'].map((side) => ({
    end: scoringEnd(side),
    color: colors?.[side],
    logo: images.logos?.[side],
    abbreviation: teams?.[side] ?? '',
  }))
}

/// Paints one replay frame onto a canvas `scale` times the surface art's size
export function drawReplay(ctx, { sport, cfg, images, frame, side, teams, colors, kits, scale = 1 }) {
  if (!ctx || !cfg) return
  const { width: w, height: h } = cfg.surface
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.imageSmoothingEnabled = false
  ctx.clearRect(0, 0, w, h)
  if (ready(images.surface)) ctx.drawImage(images.surface, 0, 0, w, h)
  else {
    ctx.fillStyle = '#2f6b34'
    ctx.fillRect(0, 0, w, h)
  }
  // back of the hoops, then the players and ball, then the front of the rims
  // so a ball dropping through is framed by the rim
  const ends = scoringEnds({ teams, colors, images })
  if (cfg.endZones) drawEndZones(ctx, { cfg, ends, w, h })
  const hoops = hoopsFor(cfg, frame, w, h)
  hoops.forEach((g) => drawHoopBack(ctx, cfg, images.hoop, g, ends.find((e) => e.end === g.end)))
  if (!frame) {
    hoops.forEach((g) => drawHoopFront(ctx, g))
    return
  }

  drawLines(ctx, frame, w, h)
  if (frame.markers?.onBase && cfg.bases) drawBases(ctx, frame.markers.onBase, cfg.bases, w, h)
  const team = colors[side] ? side : 'home'
  drawTrail(ctx, frame.trail, colors[team], w, h)
  // once a score lands the scorer wears their number, and their face (not on
  // a safety, where the scoring side isn't the one on the ball); on a pick
  // the one on the ball is the defender
  const banner = frame.banner
  const holder = colors[frame.actor?.side] ? frame.actor.side : team
  const jersey = banner?.player?.jersey
  const number = jersey && { text: jersey, color: numberInk(kits?.[holder]) }
  const face = banner && (images.headshot ?? images.logos?.[banner.side])
  const head = banner?.side === holder && { face, abbreviation: teams[banner.side] }
  // small players back to front, then the ones with the ball on top
  const players = frame.players ?? [{ ...frame.actor, side: team }]
  const order = [...players].sort((a, b) => a.size - b.size || a.y - b.y)
  for (const p of order) {
    const kit = colors[p.side] ? p.side : team
    const isActor = p === frame.actor || !frame.players
    // the frame numbers players itself when it wants more than the scorer (an assist)
    const own = p.jersey && { text: p.jersey, color: numberInk(kits?.[kit]) }
    drawActor(ctx, {
      cfg,
      sport,
      sprite: images.kits?.[kit] ?? images.sprite,
      actor: p,
      color: colors[kit],
      number: (isActor && number) || own || null,
      w,
      h,
      ...(isActor && head),
    })
  }
  drawBall(ctx, sport, frame.ball, w, h)
  hoops.forEach((g) => drawHoopFront(ctx, g))
  // the banner sits where popups float, and says more
  if (!banner) drawPopup(ctx, frame.popup, w, h)
  drawBanner(ctx, { banner, teams, colors, face, w, h, at: cfg.banner })
}
