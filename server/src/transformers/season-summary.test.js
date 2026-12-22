import { describe, it, expect } from 'vitest'
import { seasonSummary } from './season-summary.js'

const games = (...rows) => rows.map((stats) => ({ stats }))
const row = (rows, label) => rows.find((r) => r.label === label)?.stats

describe('seasonSummary', () => {
  it("keeps ESPN's totals and averages and adds median, min and max", () => {
    const type = {
      summary: {
        stats: [
          { displayName: 'Averages', type: 'avg', stats: ['31.0', '7.0-13.0', '21.0'] },
          { displayName: 'Totals', type: 'total', stats: ['93', '21-39', '63'] },
        ],
      },
    }
    const out = seasonSummary(type, games(['36', '10-16', '28'], ['27', '8-13', '21'], ['30', '3-10', '14']), ['MIN', 'FG', 'PTS'], [])
    expect(out.map((r) => [r.label, r.source])).toEqual([
      ['Totals', 'espn'],
      ['Averages', 'espn'],
      ['Median', 'games'],
      ['Min', 'games'],
      ['Max', 'games'],
    ])
    expect(row(out, 'Median')).toEqual(['30', '8-13', '21'])
    expect(row(out, 'Min')).toEqual(['27', '3-10', '14'])
    expect(row(out, 'Max')).toEqual(['36', '10-16', '28'])
  })

  it('works out a mean when ESPN sends no averages', () => {
    const type = { summary: { stats: [{ type: 'total', stats: ['3,550', '64.3'] }, { type: 'avg', stats: ['-', '-'] }] } }
    const out = seasonSummary(type, games(['109', '48.2'], ['243', '55.9'], ['1,315', '65.1'], ['-4', '60.0']), ['YDS', 'CMP%'], [])
    expect(out.map((r) => r.label)).toEqual(['Totals', 'Mean', 'Median', 'Min', 'Max'])
    expect(row(out, 'Totals')).toEqual(['3,550', '64.3'])
    expect(row(out, 'Mean')).toEqual(['415.8', '57.3'])
    expect(row(out, 'Median')).toEqual(['176', '58.0'])
    expect(row(out, 'Min')).toEqual(['-4', '48.2'])
    expect(row(out, 'Max')).toEqual(['1315', '65.1'])
  })

  it("falls back to the game log's total row", () => {
    const type = { categories: [{ type: 'event', events: [] }, { type: 'total', totals: ['40', '22'] }] }
    expect(row(seasonSummary(type, games(['40', '22']), ['MIN', 'PTS'], []), 'Totals')).toEqual(['40', '22'])
  })

  it('leaves season-to-date rates and words blank, and counts innings in outs', () => {
    const names = ['innings', 'ERA', 'wins-losses']
    const out = seasonSummary({}, games(['5.2', '1.80', 'L(0-1)'], ['6.0', '2.10', '-'], ['4.1', '2.45', 'W(1-1)']), ['IP', 'ERA', 'Dec'], names)
    expect(out.map((r) => r.label)).toEqual(['Mean', 'Median', 'Min', 'Max'])
    expect(row(out, 'Mean')).toEqual(['5.1', '', ''])
    expect(row(out, 'Median')).toEqual(['5.2', '', ''])
    expect(row(out, 'Min')).toEqual(['4.1', '', ''])
    expect(row(out, 'Max')).toEqual(['6.0', '', ''])
  })

  it('skips shooting percentages from games with no attempts', () => {
    const out = seasonSummary({}, games(['0-0', '0.0'], ['3-4', '75.0'], ['1-2', '50.0']), ['FT', 'FT%'], [])
    expect(row(out, 'Min')).toEqual(['0-0', '50.0'])
    expect(row(out, 'Mean')).toEqual(['1.3-2.0', '62.5'])
  })

  it('keeps baseball-style leading dots and has nothing for no data', () => {
    expect(row(seasonSummary({}, games(['.250'], ['.500']), ['X'], []), 'Mean')).toEqual(['.375'])
    expect(seasonSummary(null, [], ['PTS'], null)).toEqual([])
    expect(row(seasonSummary(undefined, games([]), ['PTS'], undefined), 'Max')).toEqual([''])
  })
})
