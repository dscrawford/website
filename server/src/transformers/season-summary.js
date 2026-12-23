// A season type's summary rows: ESPN's own Totals/Averages, plus Mean,
// Median, Min and Max worked out from the game log
import { str } from './sanitize.js'

const MAX_COLUMNS = 24
// Season-to-date rates ESPN repeats on every game row, so per-game spread is meaningless
const RUNNING = new Set(['avg', 'onBasePct', 'slugAvg', 'OPS', 'ERA', 'WHIP'])
const NUMBER = /^-?(\d+\.?\d*|\.\d+)$/
const PAIR = /^(\d+)-(\d+)$/

function parse(cell) {
  if (typeof cell !== 'string') return null
  const s = cell.replace(/,/g, '').trim()
  if (NUMBER.test(s)) return { values: [Number(s)], decimals: [s.split('.')[1]?.length ?? 0], lead: s.startsWith('.') || s.startsWith('-.') }
  const pair = PAIR.exec(s)
  if (pair) return { values: [Number(pair[1]), Number(pair[2])], decimals: [0, 0], lead: false }
  return null
}

// Baseball innings count outs after the dot: 5.2 is five and two thirds
const fromInnings = (v) => Math.trunc(v) + Math.round((v % 1) * 10) / 3
const toInnings = (v) => {
  const outs = Math.round(v * 3)
  return Number(`${Math.trunc(outs / 3)}.${outs % 3}`)
}

function format(value, decimals, lead) {
  const s = value.toFixed(decimals)
  return lead ? s.replace(/^(-?)0\./, '$1.') : s
}

const median = (sorted) => {
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const isInt = (v) => Math.abs(v - Math.round(v)) < 1e-9

// Each computed stat for one column, or '' where it doesn't apply
function column(cells, name) {
  if (RUNNING.has(name)) return null
  const parsed = cells.map(parse).filter(Boolean)
  if (parsed.length === 0) return null
  const width = parsed[0].values.length
  const rows = parsed.filter((p) => p.values.length === width)
  const innings = name === 'innings'
  const lead = rows.some((p) => p.lead)
  const parts = Array.from({ length: width }, (_, i) => {
    const raw = rows.map((p) => p.values[i])
    const values = innings ? raw.map(fromInnings) : raw
    const decimals = Math.max(...rows.map((p) => p.decimals[i]))
    const sorted = [...values].sort((a, b) => a - b)
    const out = (v, minDecimals = decimals) => {
      if (innings) return format(toInnings(v), 1, false)
      return format(v, isInt(v) && decimals === 0 && minDecimals === 0 ? 0 : Math.max(decimals, minDecimals), lead)
    }
    const mid = median(sorted)
    return {
      mean: out(values.reduce((a, b) => a + b, 0) / values.length, 1),
      median: out(mid, isInt(mid) ? 0 : 1),
      min: out(sorted[0]),
      max: out(sorted[sorted.length - 1]),
    }
  })
  const join = (key) => parts.map((p) => p[key]).join('-')
  return { mean: join('mean'), median: join('median'), min: join('min'), max: join('max') }
}

const cells = (values) => (Array.isArray(values) ? values.slice(0, MAX_COLUMNS).map((v) => str(v, 16) ?? '') : [])
const hasNumbers = (row) => row.some((c) => parse(c))
// A shooting % after a 0-0 line is no shot taken, not a miss
const noAttempts = (cell) => /^\d+-0$/.test(cell ?? '')

// `type` is a raw ESPN season type, `games` its transformed games
export function seasonSummary(type, games, labels, names) {
  const espn = Array.isArray(type?.summary?.stats) ? type.summary.stats : []
  const find = (kind) => cells(espn.find((s) => s?.type === kind)?.stats)
  let totals = find('total')
  if (!hasNumbers(totals)) {
    const cat = Array.isArray(type?.categories) ? type.categories.find((c) => c?.type === 'total') : null
    totals = cells(cat?.totals)
  }
  const averages = find('avg')

  const columns = labels.map((label, i) =>
    column(
      games.filter((g) => !(label.endsWith('%') && noAttempts(g.stats[i - 1]))).map((g) => g.stats[i]),
      Array.isArray(names) ? names[i] : undefined
    )
  )
  const computed = (key) => columns.map((c) => c?.[key] ?? '')

  const rows = []
  if (hasNumbers(totals)) rows.push({ label: 'Totals', source: 'espn', stats: totals })
  if (hasNumbers(averages)) rows.push({ label: 'Averages', source: 'espn', stats: averages })
  if (games.length === 0) return rows
  if (!hasNumbers(averages)) rows.push({ label: 'Mean', source: 'games', stats: computed('mean') })
  rows.push(
    { label: 'Median', source: 'games', stats: computed('median') },
    { label: 'Min', source: 'games', stats: computed('min') },
    { label: 'Max', source: 'games', stats: computed('max') }
  )
  return rows
}
