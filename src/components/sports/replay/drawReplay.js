import { poseIndex } from './surfaces.js'
import { numberInk } from './kit.js'

const BALLS = {
  football: { color: '#8b4a1f', rx: 5, ry: 3.5 },
  basketball: { color: '#f07c1e', rx: 6, ry: 6 },
  baseball: { color: '#ffffff', rx: 3.5, ry: 3.5 },
}

const TONES = { info: '#ffffff', alert: '#ff6b6b', muted: '#c9c9d6', flag: '#ffd400' }

// images must have loaded; canvases (the team-kit strips) are always ready
const ready = (img) => Boolean(img) && ('complete' in img ? img.complete && img.naturalWidth > 0 : img.width > 0)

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

function drawActor(ctx, { cfg, sport, sprite, actor, color, number, w, h }) {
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
    return
  }
  ctx.save()
  ctx.translate(x, top)
  if (actor.flip) ctx.scale(-1, 1)
  ctx.drawImage(sprite, poseIndex(sport, actor.pose) * fw, 0, fw, fh, -dw / 2, 0, dw, dh)
  ctx.restore()

  // the number is drawn upright, so only its spot is mirrored
  const chest = number && cfg.chest?.[actor.pose]
  if (!chest) return
  const dx = (chest[0] - fw / 2) * scale * (actor.flip ? -1 : 1)
  pixelText(ctx, number.text, x + dx, top + chest[1] * scale, { size: Math.max(8, Math.round(dh * 0.15)), color: number.color })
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
function drawFace(ctx, { x, y, r, color, face, abbreviation }) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  ctx.clip()
  if (ready(face)) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
    ctx.drawImage(face, x - r, y - r, r * 2, r * 2)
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
  const sub = [jersey && name ? `#${jersey} ${name}` : name, `+${banner.points}`].filter(Boolean).join('  ')
  pixelText(ctx, sub, w / 2, y + bh * 0.76, { size: Math.round(bh * 0.14), color: '#ffffff' })

  // The new score opposite the face, away over home like the HUD
  if (!banner.score) return
  const size = Math.round(bh * 0.2)
  ;['away', 'home'].forEach((side, i) => {
    const text = `${teams[side]} ${banner.score[side]}`
    pixelText(ctx, text, w * 0.88, y + bh * (0.32 + i * 0.36), { size, color: side === banner.side ? '#ffd400' : '#ffffff' })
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

function drawHoopBack(ctx, cfg, img, g) {
  ctx.fillStyle = 'rgba(0,0,0,0.22)'
  ctx.beginPath()
  ctx.ellipse(g.cx, g.floor, g.r * 1.3, g.ry * 1.3, 0, 0, Math.PI * 2)
  ctx.fill()
  drawStanchion(ctx, cfg, img, g)
  drawNet(ctx, g, true)
  strokePath(ctx, rimArc(g, Math.PI, Math.PI * 2), RIM_BACK, 2.5)
}

function drawHoopFront(ctx, g) {
  drawNet(ctx, g, false)
  strokePath(ctx, rimArc(g, 0, Math.PI), RIM_FRONT, 3)
}

function hoopsFor(cfg, frame, w, h) {
  if (!cfg.hoop) return []
  return ['left', 'right'].map((side) => hoopGeometry(cfg, side, frame?.hoop?.side === side ? frame.hoop : null, w, h))
}

/// Paints one replay frame onto a canvas sized to the surface art
export function drawReplay(ctx, { sport, cfg, images, frame, side, teams, colors, kits }) {
  if (!ctx || !cfg) return
  const { width: w, height: h } = cfg.surface
  ctx.imageSmoothingEnabled = false
  ctx.clearRect(0, 0, w, h)
  if (ready(images.surface)) ctx.drawImage(images.surface, 0, 0, w, h)
  else {
    ctx.fillStyle = '#2f6b34'
    ctx.fillRect(0, 0, w, h)
  }
  // back of the hoops, then the players and ball, then the front of the rims
  // so a ball dropping through is framed by the rim
  const hoops = hoopsFor(cfg, frame, w, h)
  hoops.forEach((g) => drawHoopBack(ctx, cfg, images.hoop, g))
  if (!frame) {
    hoops.forEach((g) => drawHoopFront(ctx, g))
    return
  }

  drawLines(ctx, frame, w, h)
  if (frame.markers?.onBase && cfg.bases) drawBases(ctx, frame.markers.onBase, cfg.bases, w, h)
  const team = colors[side] ? side : 'home'
  drawTrail(ctx, frame.trail, colors[team], w, h)
  // the scorer wears their number once the score lands
  const jersey = frame.banner?.player?.jersey
  const number = jersey && { text: jersey, color: numberInk(kits?.[team]) }
  // small players back to front, then the ones with the ball on top
  const players = frame.players ?? [{ ...frame.actor, side: team }]
  const order = [...players].sort((a, b) => a.size - b.size || a.y - b.y)
  for (const p of order) {
    const kit = colors[p.side] ? p.side : team
    const isActor = p === frame.actor || !frame.players
    drawActor(ctx, {
      cfg,
      sport,
      sprite: images.kits?.[kit] ?? images.sprite,
      actor: p,
      color: colors[kit],
      number: isActor ? number : null,
      w,
      h,
    })
  }
  drawBall(ctx, sport, frame.ball, w, h)
  hoops.forEach((g) => drawHoopFront(ctx, g))
  const banner = frame.banner
  // the banner sits where popups float, and says more
  if (!banner) drawPopup(ctx, frame.popup, w, h)
  const face = banner && (images.headshot ?? images.logos?.[banner.side])
  drawBanner(ctx, { banner, teams, colors, face, w, h, at: cfg.banner })
}
