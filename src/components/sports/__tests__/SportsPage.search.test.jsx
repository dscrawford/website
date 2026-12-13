// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'

const LEAGUES = {
  nfl: { league: 'nfl', label: 'NFL', games: [] },
  ncaaf: {
    league: 'ncaaf',
    label: 'NCAAF',
    games: [
      {
        id: '1',
        startTime: 'x',
        status: { state: 'pre', detail: '' },
        broadcasts: [],
        awayTeam: { name: 'Oklahoma Sooners', abbreviation: 'OU', score: 0 },
        homeTeam: { name: 'Texas Longhorns', abbreviation: 'TEX', score: 0 },
      },
      {
        id: '2',
        startTime: 'x',
        status: { state: 'pre', detail: '' },
        broadcasts: [],
        awayTeam: { name: 'NC State Wolfpack', abbreviation: 'NCSU', score: 0 },
        homeTeam: { name: 'Virginia Cavaliers', abbreviation: 'UVA', score: 0 },
      },
    ],
  },
  nba: { league: 'nba', label: 'NBA', games: [] },
  cbb: { league: 'cbb', label: 'College Basketball', games: [] },
  mlb: { league: 'mlb', label: 'MLB', games: [] },
}

vi.mock('../../../hooks/useSportsData.js', () => ({
  default: () => ({
    leagues: LEAGUES,
    loading: false,
    error: null,
    lastUpdated: new Date(),
    refetch: vi.fn(),
  }),
}))

const teamDirectory = vi.hoisted(() => ({ calls: [] }))
vi.mock('../../../hooks/useTeamDirectory.js', () => ({
  default: (enabled) => {
    teamDirectory.calls.push(enabled)
    return {
      directory: {
        ncaaf: [
          { id: '201', name: 'Oklahoma Sooners', abbreviation: 'OU', logo: null },
          { id: '197', name: 'Oklahoma State Cowboys', abbreviation: 'OKST', logo: null },
        ],
        nfl: [{ id: '6', name: 'Dallas Cowboys', abbreviation: 'DAL', logo: null }],
      },
      loading: false,
      error: false,
    }
  },
}))

vi.mock('../../../hooks/usePlayerSearch.js', () => ({
  default: (query) =>
    query.trim().length >= 3
      ? { active: true, players: [{ id: '4431611', name: 'Caleb Williams', league: 'nfl', position: 'QB', headshot: null, team: null }], loading: false, error: false }
      : { active: false, players: [], loading: false, error: false },
}))

import SportsPage from '../SportsPage.jsx'

describe('SportsPage search', () => {
  afterEach(cleanup)

  it('filters cards by full name when the card shows the abbreviation', () => {
    render(<SportsPage navigate={vi.fn()} />)
    expect(screen.getByText('OU')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'oklahoma' } })
    expect(document.querySelector('#ncaaf').textContent).toContain('OU')
    expect(screen.queryByText('NCSU')).toBeNull()
  })

  it("links a searched game on a past day to that day's box score", () => {
    const navigate = vi.fn()
    render(<SportsPage navigate={navigate} search="?date=2026-09-05" />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'oklahoma' } })
    const link = within(document.querySelector('#ncaaf')).getByRole('link', { name: /box score/i })
    expect(link.getAttribute('href')).toBe('/sports/1?league=ncaaf&date=2026-09-05')
    fireEvent.click(link)
    expect(navigate).toHaveBeenCalledWith('/sports/1?league=ncaaf&date=2026-09-05')
  })

  it('filters by abbreviation', () => {
    render(<SportsPage navigate={vi.fn()} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'uva' } })
    expect(screen.getByText('NCSU')).toBeTruthy()
    expect(screen.queryByText('OU')).toBeNull()
  })

  it('hides empty leagues while searching and shows a no-match message', () => {
    render(<SportsPage navigate={vi.fn()} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(screen.queryByRole('heading', { name: 'NFL' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'NCAAF' })).toBeNull()
    expect(screen.getByText(/no games match/i)).toBeTruthy()
  })

  it('Ctrl+F focuses the search box instead of browser find', () => {
    render(<SportsPage navigate={vi.fn()} />)
    const box = screen.getByRole('searchbox')
    const ev = fireEvent.keyDown(window, { key: 'f', ctrlKey: true })
    expect(document.activeElement).toBe(box)
    expect(ev).toBe(false) // preventDefault was called
  })

  it('Escape clears the query from the search box', () => {
    render(<SportsPage navigate={vi.fn()} />)
    const box = screen.getByRole('searchbox')
    fireEvent.change(box, { target: { value: 'uva' } })
    box.focus()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(box.value).toBe('')
    expect(screen.getByText('OU')).toBeTruthy()
  })

  it('lists matching teams after the games only while searching', () => {
    render(<SportsPage navigate={vi.fn()} />)
    expect(screen.queryByRole('heading', { name: 'TEAMS' })).toBeNull()
    expect(teamDirectory.calls.at(-1)).toBe(false)

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'cowboys' } })
    expect(teamDirectory.calls.at(-1)).toBe(true)
    const section = screen.getByRole('region', { name: 'TEAMS' })
    expect(within(section).getByRole('link', { name: 'Dallas Cowboys' })).toBeTruthy()
    expect(within(section).getByRole('link', { name: 'Oklahoma State Cowboys' })).toBeTruthy()
    expect(within(section).queryByRole('link', { name: 'Oklahoma Sooners' })).toBeNull()
    expect(screen.getByText(/no games match/i)).toBeTruthy()
    const games = screen.getByText(/no games match/i)
    expect(games.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
    expect(screen.queryByRole('region', { name: 'TEAMS' })).toBeNull()
  })

  it('lists players after teams once the query is long enough', () => {
    render(<SportsPage navigate={vi.fn()} />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ok' } })
    expect(screen.queryByRole('region', { name: 'PLAYERS' })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'caleb' } })
    const players = screen.getByRole('region', { name: 'PLAYERS' })
    expect(within(players).getByRole('link', { name: 'Caleb Williams' })).toBeTruthy()
    const teams = screen.getByRole('region', { name: 'TEAMS' })
    expect(teams.compareDocumentPosition(players) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})
