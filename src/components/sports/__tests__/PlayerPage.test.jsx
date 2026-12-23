// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/react'
import PlayerPage from '../PlayerPage.jsx'

const DATA = {
  league: 'nba',
  playerId: '1966',
  athlete: {
    name: 'LeBron James',
    jersey: '23',
    position: 'F',
    headshot: 'https://a.espncdn.com/i/headshots/nba/players/full/1966.png',
    team: { id: '20', name: 'Philadelphia 76ers', abbreviation: 'PHI', logo: null },
  },
  season: '2027',
  seasons: [
    { value: '2027', label: '2026-27' },
    { value: '2026', label: '2025-26' },
  ],
  category: null,
  categories: [],
  labels: ['MIN', 'PTS'],
  descriptions: ['Minutes', 'Points'],
  sections: [
    {
      name: '2026-27 Regular Season',
      type: 'regular',
      games: [
        {
          id: '401909450',
          date: '2026-12-05T00:00:00.000+00:00',
          home: false,
          opponent: { id: '1', name: 'Atlanta Hawks', abbreviation: 'ATL', logo: null },
          result: 'L',
          teamScore: '98',
          opponentScore: '107',
          note: null,
          stats: ['36', '28'],
        },
      ],
    },
  ],
}

const ok = (data) => ({ ok: true, json: async () => ({ success: true, data, error: null }) })

describe('PlayerPage', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue(ok(DATA))
  })

  afterEach(() => {
    cleanup()
    delete globalThis.fetch
  })

  it('shows the bio and each game with its box score line', async () => {
    const navigate = vi.fn()
    render(<PlayerPage navigate={navigate} leagueKey="nba" playerId="1966" search="" />)
    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/scores/nba/players/1966')
    expect(await screen.findByRole('heading', { name: /LeBron James/ })).toBeTruthy()
    expect(screen.getByText('#23')).toBeTruthy()

    const log = screen.getByRole('region', { name: '2026-27 Regular Season' })
    const row = within(log).getAllByRole('row')[1]
    expect(within(row).getByText('36')).toBeTruthy()
    expect(within(row).getByText('28')).toBeTruthy()

    fireEvent.click(within(row).getByRole('link', { name: 'L 98-107 box score' }))
    expect(navigate).toHaveBeenLastCalledWith('/sports/401909450?league=nba&date=2026-12-04')
    fireEvent.click(within(row).getByRole('link', { name: /ATL/ }))
    expect(navigate).toHaveBeenLastCalledWith('/sports/teams/nba/1')
    fireEvent.click(screen.getByRole('link', { name: 'Philadelphia 76ers' }))
    expect(navigate).toHaveBeenLastCalledWith('/sports/teams/nba/20')
  })

  it('switches seasons, dropping the param for the current one', async () => {
    const navigate = vi.fn()
    render(<PlayerPage navigate={navigate} leagueKey="nba" playerId="1966" search="?season=2026" />)
    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/scores/nba/players/1966?season=2026')
    const select = await screen.findByRole('combobox', { name: 'Season' })
    fireEvent.change(select, { target: { value: '2027' } })
    expect(navigate).toHaveBeenCalledWith('/sports/players/nba/1966')
  })

  it('offers batting and pitching for two-way MLB players', async () => {
    globalThis.fetch.mockResolvedValue(ok({ ...DATA, league: 'mlb', category: 'batting', categories: ['batting', 'pitching'] }))
    const navigate = vi.fn()
    render(<PlayerPage navigate={navigate} leagueKey="mlb" playerId="39832" search="?category=bogus" />)
    expect(globalThis.fetch.mock.calls[0][0]).toBe('/api/scores/mlb/players/39832')
    fireEvent.click(await screen.findByRole('button', { name: 'Pitching' }))
    expect(navigate).toHaveBeenCalledWith('/sports/players/mlb/39832?category=pitching')
    expect(screen.getByRole('button', { name: 'Batting' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('handles empty seasons, failures and unknown leagues', async () => {
    globalThis.fetch.mockResolvedValueOnce(ok({ ...DATA, sections: [] }))
    render(<PlayerPage leagueKey="nba" playerId="1966" search="" />)
    expect(await screen.findByText('No games this season.')).toBeTruthy()
    cleanup()

    globalThis.fetch.mockResolvedValueOnce({ ok: false, status: 502 })
    render(<PlayerPage leagueKey="nba" playerId="1966" search="" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: /LeBron James/ })).toBeTruthy())
    cleanup()

    render(<PlayerPage leagueKey="cricket" playerId="1" search="" />)
    expect(screen.getByText('Unknown league.')).toBeTruthy()
  })

  it('shows the season summary above the games, ESPN rows first', async () => {
    const summary = [
      { label: 'Totals', source: 'espn', stats: ['36', '28'] },
      { label: 'Mean', source: 'games', stats: ['36.0', ''] },
      { label: 'Max', source: 'games', stats: ['36', '28'] },
    ]
    globalThis.fetch.mockResolvedValue(ok({ ...DATA, sections: [{ ...DATA.sections[0], summary }] }))
    render(<PlayerPage leagueKey="nba" playerId="1966" search="" />)
    const log = await screen.findByRole('region', { name: '2026-27 Regular Season' })
    const rows = within(log).getAllByRole('row')
    expect(rows.map((r) => within(r).queryByRole('rowheader')?.textContent ?? null)).toEqual([null, 'Totals', 'Mean', 'Max', null])
    const mean = within(log).getByRole('rowheader', { name: 'Mean' }).closest('tr')
    expect(mean.getAttribute('class')).toContain('player-summary-row--games')
    expect(within(mean).getByText('—')).toBeTruthy()
    expect(within(log).getByRole('rowheader', { name: 'Totals' }).getAttribute('title')).toBe('Season figure from ESPN')
  })
})
