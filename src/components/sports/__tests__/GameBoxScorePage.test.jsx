// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react'
import GameBoxScorePage from '../GameBoxScorePage.jsx'

const GAME = {
  id: '401',
  startTime: '2026-08-28T20:00:00Z',
  status: { state: 'in', period: 5, clock: '0:00', detail: 'Top 5th', completed: false },
  broadcasts: [],
  homeTeam: { id: '16', name: 'Cubs', abbreviation: 'CHC', score: 3, logo: null, record: null, homeAway: 'home' },
  awayTeam: { id: '17', name: 'Reds', abbreviation: 'CIN', score: 2, logo: null, record: null, homeAway: 'away' },
}

const PLAYS = {
  groups: [
    {
      title: 'Bottom 1st Inning',
      subtitle: null,
      team: null,
      plays: [
        {
          id: 'g',
          text: 'Happ homered to right.',
          clock: null,
          team: 'CHC',
          awayScore: 0,
          homeScore: 1,
          scoring: true,
          replay: { kind: 'home-run', side: 'home', field: 'right', fly: true, onBase: [false, false, false], player: null },
        },
      ],
    },
  ],
}

const BOX = {
  gameId: '401',
  fetchedAt: 'x',
  teams: [
    {
      name: 'Cincinnati Reds',
      abbreviation: 'CIN',
      groups: [
        {
          name: 'batting',
          labels: ['AB'],
          totals: ['33'],
          players: [{ name: 'Dane Myers', shortName: 'D. Myers', position: 'CF', stats: ['3'] }],
        },
      ],
    },
  ],
}

function mockEndpoints({ leagues, box } = {}) {
  globalThis.fetch = vi.fn((url) => {
    const sched = String(url).match(/\/api\/scores\/mlb\/teams\/(\d+)\/schedule/)
    if (sched) {
      const abbreviation = sched[1] === '16' ? 'CHC' : 'CIN'
      return Promise.resolve({
        ok: true,
        json: async () => ({
          success: true,
          data: { teamId: sched[1], team: { abbreviation, name: abbreviation }, season: '2026', fetchedAt: 'x', games: [] },
          error: null,
        }),
      })
    }
    if (String(url).startsWith('/api/scores/mlb/games/')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ success: true, data: box ?? BOX, error: null }),
      })
    }
    if (String(url) === '/api/scores' || String(url).startsWith('/api/scores?date=')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({
          success: true,
          data: { leagues: leagues ?? { mlb: { league: 'mlb', sport: 'baseball', label: 'MLB', games: [GAME] } } },
          error: null,
        }),
      })
    }
    return Promise.reject(new Error(`unexpected ${url}`))
  })
}

describe('GameBoxScorePage', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    HTMLElement.prototype.scrollTo = vi.fn()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    delete globalThis.fetch
    delete HTMLElement.prototype.scrollTo
  })

  it('resolves the league from the scoreboard and renders header + box score', async () => {
    mockEndpoints()
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" />)
    await waitFor(() => expect(screen.getAllByText('CHC').length).toBeGreaterThan(0))
    expect(screen.getAllByText('CIN').length).toBeGreaterThan(0)
    await waitFor(() => expect(screen.getByText('D. Myers')).toBeTruthy())
    // box fetch went to the resolved league
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/scores/mlb/games/401', expect.anything())
  })

  it("ticks the header with the box score's live score and clock", async () => {
    const live = { status: { state: 'in', period: 6, clock: '0:00', detail: 'Bot 6th', completed: false }, homeScore: 7, awayScore: 4 }
    mockEndpoints({ box: { ...BOX, live } })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" />)
    await waitFor(() => expect(screen.getByText('Bot 6th')).toBeTruthy())
    const header = document.querySelector('.game-page-header')
    expect(header.textContent).toContain('7')
    expect(header.textContent).toContain('4')
    expect(header.textContent).not.toContain('Top 5th')
  })

  it('shows not-found when no league contains the game', async () => {
    mockEndpoints({ leagues: { mlb: { league: 'mlb', label: 'MLB', games: [] } } })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="999" />)
    await waitFor(() => expect(screen.getByText(/game not found/i)).toBeTruthy())
  })

  it("still shows the box score from ?league= when the game is not on that day's board", async () => {
    mockEndpoints({ leagues: { mlb: { league: 'mlb', label: 'MLB', games: [] } } })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" search="?league=mlb&date=2026-08-28" />)
    await waitFor(() => expect(screen.getByText('D. Myers')).toBeTruthy())
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/scores/mlb/games/401', expect.anything())
    expect(screen.getByText('MLB')).toBeTruthy()
    expect(screen.queryByText(/game not found/i)).toBeNull()
  })

  it('ignores an unknown ?league= and reports the game as not found', async () => {
    mockEndpoints({ leagues: { mlb: { league: 'mlb', label: 'MLB', games: [] } } })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="999" search="?league=xfl" />)
    await waitFor(() => expect(screen.getByText(/game not found/i)).toBeTruthy())
    expect(globalThis.fetch).not.toHaveBeenCalledWith(expect.stringContaining('/games/'), expect.anything())
  })

  it('offers a back link to the scoreboard', async () => {
    mockEndpoints()
    const navigate = vi.fn()
    render(<GameBoxScorePage navigate={navigate} gameId="401" />)
    const back = await screen.findByRole('link', { name: /scoreboard/i })
    expect(back.getAttribute('href')).toBe('/sports')
  })
  it('passes the league sport through so stat headers explain themselves', async () => {
    mockEndpoints()
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" />)
    const header = await screen.findByRole('columnheader', { name: 'AB' })
    fireEvent.mouseEnter(header)
    expect(screen.getByRole('tooltip').textContent).toContain('At Bats')
  })
  it('degrades to no tooltip when cached league data predates the sport field', async () => {
    const box = {
      gameId: '401',
      fetchedAt: 'x',
      teams: [{ name: 'T', abbreviation: 'T', groups: [{ name: 'stats', labels: ['STL'], totals: ['2'], players: [{ name: 'P', shortName: 'P', position: 'G', stats: ['2'] }] }] }],
    }
    mockEndpoints({ leagues: { mlb: { league: 'mlb', label: 'MLB', games: [GAME] } }, box })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" />)
    fireEvent.mouseEnter(await screen.findByRole('columnheader', { name: 'STL' }))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('shows both teams season schedules once the game resolves', async () => {
    mockEndpoints()
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" />)
    await waitFor(() => expect(screen.getAllByRole('region')).toHaveLength(2))
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/scores/mlb/teams/17/schedule', expect.anything())
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/scores/mlb/teams/16/schedule', expect.anything())
  })

  it('shows the matchup with the stadium, city and state', async () => {
    const venue = { name: 'Wrigley Field', city: 'Chicago', state: 'IL' }
    mockEndpoints({ leagues: { mlb: { league: 'mlb', sport: 'baseball', label: 'MLB', games: [{ ...GAME, venue, neutralSite: false }] } } })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" />)
    expect((await screen.findByText('CIN @ CHC')).className).toBe('game-page-matchup')
    expect(screen.getByText('Wrigley Field \u00B7 Chicago, IL')).toBeTruthy()
  })

  it('reads "vs" at a neutral site and omits the stadium line when unknown', async () => {
    mockEndpoints({ leagues: { mlb: { league: 'mlb', sport: 'baseball', label: 'MLB', games: [{ ...GAME, venue: null, neutralSite: true }] } } })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" />)
    expect(await screen.findByText('CIN vs CHC')).toBeTruthy()
    expect(document.querySelector('.game-page-stadium')).toBeNull()
  })

  it("looks a past game up on its own day's board and links back to that day", async () => {
    mockEndpoints()
    const navigate = vi.fn()
    render(<GameBoxScorePage navigate={navigate} gameId="401" search="?league=mlb&date=2026-08-28" />)
    await waitFor(() => expect(screen.getAllByText('CHC').length).toBeGreaterThan(0))
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/scores?date=2026-08-28', expect.anything())
    expect(globalThis.fetch).not.toHaveBeenCalledWith('/api/scores', expect.anything())
    const back = screen.getByRole('link', { name: /scoreboard/i })
    expect(back.getAttribute('href')).toBe('/sports?date=2026-08-28')
  })

  it('links both header teams to their team pages', async () => {
    mockEndpoints()
    const navigate = vi.fn()
    render(<GameBoxScorePage navigate={navigate} gameId="401" />)
    // Header team link; the schedule panel header links the team too
    const chc = (await screen.findAllByRole('link', { name: 'CHC' })).find((a) => a.className === 'team-link')
    expect(chc.getAttribute('href')).toBe('/sports/teams/mlb/16')
    fireEvent.click(chc)
    expect(navigate).toHaveBeenCalledWith('/sports/teams/mlb/16')
  })
  it('switches between the box score and the play-by-play replay', async () => {
    mockEndpoints({ box: { ...BOX, plays: PLAYS } })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" />)
    const boxTab = await screen.findByRole('tab', { name: 'BOX SCORE' })
    expect(boxTab.getAttribute('aria-selected')).toBe('true')
    await waitFor(() => expect(screen.getByText('D. Myers')).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: 'PLAY-BY-PLAY' }))
    expect(screen.getByRole('tab', { name: 'PLAY-BY-PLAY' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('region', { name: 'Play-by-play replay' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Happ homered to right/ })).toBeTruthy()
    expect(screen.queryByText('D. Myers')).toBeNull()
    expect(window.location.search).toContain('tab=plays')

    fireEvent.click(boxTab)
    expect(screen.getByText('D. Myers')).toBeTruthy()
    expect(window.location.search).not.toContain('tab=plays')
  })

  it('opens straight on the replay from ?tab=plays', async () => {
    mockEndpoints({ box: { ...BOX, plays: PLAYS } })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" search="?tab=plays" />)
    expect(await screen.findByRole('region', { name: 'Play-by-play replay' })).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Plays' }).textContent).toContain('Bottom 1st Inning')
    expect(screen.getByTestId('pbp-score').textContent).toBe('CIN 0 – CHC 1')
  })

  it('says when a game has no play-by-play yet', async () => {
    mockEndpoints()
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" search="?tab=plays" />)
    expect(await screen.findByText('Play-by-play not available yet.')).toBeTruthy()
  })

  it('offers no replay tab for a sport without one', async () => {
    const leagues = { nhl: { league: 'nhl', sport: 'hockey', label: 'NHL', games: [GAME] } }
    mockEndpoints({ leagues })
    render(<GameBoxScorePage navigate={vi.fn()} gameId="401" search="?tab=plays" />)
    await waitFor(() => expect(screen.getAllByText('CHC').length).toBeGreaterThan(0))
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Play-by-play replay' })).toBeNull()
  })
})
