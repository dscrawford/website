import { poseIndex } from './surfaces.js'

// Dark-theme team chips: abbreviations hash to a stable color, nudged so the
// two sides never share one
const PALETTE = ['#e05a5a', '#4f8fe8', '#f0b429', '#3dbb7e', '#b072e0', '#f07c3a', '#2ec4c4', '#e86fb0']

function hash(text) {
  let h = 0
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}

export function teamColors(home, away) {
  const h = hash(home) % PALETTE.length
  let a = hash(away) % PALETTE.length
  if (a === h) a = (a + 3) % PALETTE.length
  return { home: PALETTE[h], away: PALETTE[a] }
}

const BALLS = {
  football: { color: '#8b4a1f', rx: 5, ry: 3.5 },
  basketball: { color: '#f07c1e', rx: 5, ry: 5 },
  baseball: { color: '#ffffff', rx: 3.5, ry: 3.5 },
}

const TONES = { info: '#ffffff', alert: '#ff6b6b', muted: '#c9c9d6', flag: '#ffd400' }

const ready = (img) => img && img.complete && img.naturalWidth > 0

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

function drawActor(ctx, { cfg, sport, sprite, frame, color, w, h }) {
  const { actor } = frame
  const { frameWidth: fw, frameHeight: fh } = cfg.sprite
  const scale = (cfg.actorHeight * h) / fh
  const dw = Math.round(fw * scale)
  const dh = Math.round(fh * scale)
  const x = Math.round(actor.x * w)
  const y = Math.round(actor.y * h)

  // Team-colored ring under the feet says whose play it is
  ctx.fillStyle = color
  ctx.globalAlpha = 0.75
  ctx.beginPath()
  ctx.ellipse(x, y - 2, dw * 0.38, dw * 0.12, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1

  if (!ready(sprite)) {
    ctx.fillStyle = color
    ctx.fillRect(x - 6, y - dh, 12, dh)
    return
  }
  ctx.save()
  ctx.translate(x, y - dh)
  if (actor.flip) ctx.scale(-1, 1)
  ctx.drawImage(sprite, poseIndex(sport, actor.pose) * fw, 0, fw, fh, -dw / 2, 0, dw, dh)
  ctx.restore()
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

function drawBanner(ctx, { banner, teams, colors, face, w, h }) {
  if (!banner) return
  const color = colors[banner.side]
  const bh = Math.round(h * 0.2)
  const y = Math.round(h * 0.04)
  ctx.fillStyle = 'rgba(10, 10, 26, 0.82)'
  ctx.fillRect(0, y, w, bh)
  ctx.fillStyle = color
  ctx.fillRect(0, y, w, 4)
  ctx.fillRect(0, y + bh - 4, w, 4)

  const r = bh * 0.36
  const fx = w * 0.12
  drawFace(ctx, { x: fx, y: y + bh / 2, r, color, face, abbreviation: teams[banner.side] })

  pixelText(ctx, banner.title, w / 2, y + bh * 0.4, { size: Math.round(bh * 0.26), color: '#ffd400' })
  const sub = [banner.player?.name, `+${banner.points}`].filter(Boolean).join('  ')
  pixelText(ctx, sub, w / 2, y + bh * 0.76, { size: Math.round(bh * 0.14), color: '#ffffff' })

  // The new score opposite the face, away over home like the HUD
  if (!banner.score) return
  const size = Math.round(bh * 0.2)
  ;['away', 'home'].forEach((side, i) => {
    const text = `${teams[side]} ${banner.score[side]}`
    pixelText(ctx, text, w * 0.88, y + bh * (0.32 + i * 0.36), { size, color: side === banner.side ? '#ffd400' : '#ffffff' })
  })
}

/// Paints one replay frame onto a canvas sized to the surface art
export function drawReplay(ctx, { sport, cfg, images, frame, side, teams, colors }) {
  if (!ctx || !cfg) return
  const { width: w, height: h } = cfg.surface
  ctx.imageSmoothingEnabled = false
  ctx.clearRect(0, 0, w, h)
  if (ready(images.surface)) ctx.drawImage(images.surface, 0, 0, w, h)
  else {
    ctx.fillStyle = '#2f6b34'
    ctx.fillRect(0, 0, w, h)
  }
  if (!frame) return

  drawLines(ctx, frame, w, h)
  if (frame.markers?.onBase && cfg.bases) drawBases(ctx, frame.markers.onBase, cfg.bases, w, h)
  const color = colors[side] ?? colors.home
  drawTrail(ctx, frame.trail, color, w, h)
  drawActor(ctx, { cfg, sport, sprite: images.sprite, frame, color, w, h })
  drawBall(ctx, sport, frame.ball, w, h)
  const banner = frame.banner
  // the banner sits where popups float, and says more
  if (!banner) drawPopup(ctx, frame.popup, w, h)
  const face = banner && (images.headshot ?? images.logos?.[banner.side])
  drawBanner(ctx, { banner, teams, colors, face, w, h })
}
