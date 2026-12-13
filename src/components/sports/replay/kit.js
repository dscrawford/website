// Team uniforms for the replay sprites. The strips are drawn in a white kit;
// a mask (scripts/pack-kit-masks.py) marks the cloth red and its trim green,
// and those pixels are repainted in the team's colors, keeping the shading.

const ROAD_WHITE = '#f4f4f8'
const INK = '#1a1a2e'

// Fallback when the feed has no team colors: abbreviations hash to a stable
// color, nudged so the two sides never share one
const PALETTE = ['#e05a5a', '#4f8fe8', '#f0b429', '#3dbb7e', '#b072e0', '#f07c3a', '#2ec4c4', '#e86fb0']

function hash(text) {
  let h = 0
  for (const ch of String(text)) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}

export function parseHex(value) {
  const m = typeof value === 'string' && /^#?([0-9a-f]{6})$/i.exec(value)
  if (!m) return null
  const n = Number.parseInt(m[1], 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

const toHex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`
const normal = (value) => (parseHex(value) ? toHex(parseHex(value)) : null)

const luminance = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255

// "redmean" RGB distance: cheap and close enough to how far apart colors look
function distance(a, b) {
  const [x, y] = [parseHex(a), parseHex(b)]
  const rm = (x[0] + y[0]) / 2
  const [dr, dg, db] = [x[0] - y[0], x[1] - y[1], x[2] - y[2]]
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db)
}

const CLASH = 150
const clash = (a, b) => distance(a, b) < CLASH

/// The scorer's number color: the trim, unless it is too dark to read inside
/// the number's dark outline
export function numberInk(kit) {
  const trim = parseHex(kit?.trim)
  return trim && luminance(trim) >= 0.25 ? kit.trim : '#ffffff'
}

function kitFor(team) {
  const primary = normal(team?.color)
  if (!primary) return null
  const alternate = normal(team?.alternate)
  const plain = luminance(parseHex(primary)) > 0.8 ? INK : ROAD_WHITE
  return { primary, alternate, trim: alternate && !clash(alternate, primary) ? alternate : plain }
}

/// Each side's { primary, trim }, from the feed's team colors when it has
/// them; the away side changes into its alternate (then road white) on a clash
export function teamKits(home, away, colors = {}) {
  let h = kitFor(colors?.home)
  let a = kitFor(colors?.away)
  if (!h || !a) {
    const hi = hash(home) % PALETTE.length
    let ai = hash(away) % PALETTE.length
    if (ai === hi) ai = (ai + 3) % PALETTE.length
    h ??= { primary: PALETTE[hi], trim: ROAD_WHITE }
    a ??= { primary: PALETTE[ai], trim: ROAD_WHITE }
  }
  if (clash(a.primary, h.primary)) {
    a = a.alternate && !clash(a.alternate, h.primary) ? { primary: a.alternate, trim: a.primary } : { primary: ROAD_WHITE, trim: a.primary }
  }
  return { home: { primary: h.primary, trim: h.trim }, away: { primary: a.primary, trim: a.trim } }
}

// A near-black jersey is lifted a little so its folds stay visible
function base(hex) {
  const rgb = parseHex(hex)
  return luminance(rgb) < 0.12 ? rgb.map((v) => v + (255 - v) * 0.22) : rgb
}

/// Repaints masked pixels (RGBA arrays of the same size) in the kit's colors
export function paintKit(pixels, mask, kit) {
  const cloth = base(kit.primary)
  const trim = base(kit.trim)
  for (let i = 0; i < pixels.length; i += 4) {
    if (mask[i + 3] === 0) continue
    const color = mask[i] > 127 ? cloth : mask[i + 1] > 127 ? trim : null
    if (!color) continue
    // the art's brightness becomes the shade of the new color
    const value = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) / 255
    const k = Math.max(0, Math.min(1, (value - 0.2) / 0.75))
    const f = 0.35 + 0.65 * k
    pixels[i] = Math.round(color[0] * f)
    pixels[i + 1] = Math.round(color[1] * f)
    pixels[i + 2] = Math.round(color[2] * f)
  }
  return pixels
}

const loaded = (img) => img && img.complete && img.naturalWidth > 0

function defaultCanvas() {
  return typeof document === 'undefined' ? null : document.createElement('canvas')
}

/// The sprite strip in a team's kit, as a canvas drawImage takes; null when
/// the art or a 2D canvas isn't available (the white strip is drawn instead)
export function kitSprite(sprite, mask, kit, createCanvas = defaultCanvas) {
  if (!loaded(sprite) || !loaded(mask) || !kit?.primary) return null
  const read = (img) => {
    const canvas = createCanvas()
    const ctx = canvas?.getContext?.('2d')
    if (!ctx) return null
    canvas.width = sprite.naturalWidth
    canvas.height = sprite.naturalHeight
    ctx.drawImage(img, 0, 0)
    return { canvas, ctx, image: ctx.getImageData(0, 0, canvas.width, canvas.height) }
  }
  const out = read(sprite)
  const m = out && read(mask)
  if (!m) return null
  paintKit(out.image.data, m.image.data, kit)
  out.ctx.putImageData(out.image, 0, 0)
  return out.canvas
}
