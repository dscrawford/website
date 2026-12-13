// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import GameCard from '../GameCard.jsx'

const GAME = {
  id: '401',
  startTime: '2026-08-28T20:00:00Z',
  status: { state: 'in', detail: 'Top 5th' },
  broadcasts: [],
  homeTeam: { name: 'Cubs', abbreviation: 'CHC', score: 3, logo: null, record: null, homeAway: 'home' },
  awayTeam: { name: 'Reds', abbreviation: 'CIN', score: 2, logo: null, record: null, homeAway: 'away' },
}

describe('GameCard box score link', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn()
  })

  afterEach(() => {
    cleanup()
    delete globalThis.fetch
  })

  it('renders a box score link without fetching anything', () => {
    render(<GameCard game={GAME} navigate={vi.fn()} />)
    expect(globalThis.fetch).not.toHaveBeenCalled()
    const link = screen.getByRole('link', { name: /box score/i })
    expect(link.getAttribute('href')).toBe('/sports/401')
  })

  it('navigates client-side to /sports/{gameId} on click', () => {
    const navigate = vi.fn()
    render(<GameCard game={GAME} navigate={navigate} />)
    fireEvent.click(screen.getByRole('link', { name: /box score/i }))
    expect(navigate).toHaveBeenCalledWith('/sports/401')
  })

  it("links a past day's game with its league and board day so the game page can find it", () => {
    const navigate = vi.fn()
    render(<GameCard game={GAME} navigate={navigate} leagueKey="mlb" date="2026-08-27" />)
    const link = screen.getByRole('link', { name: /box score/i })
    expect(link.getAttribute('href')).toBe('/sports/401?league=mlb&date=2026-08-27')
    fireEvent.click(link)
    expect(navigate).toHaveBeenCalledWith('/sports/401?league=mlb&date=2026-08-27')
  })

  it('omits the link when the game has no id', () => {
    render(<GameCard game={{ ...GAME, id: null }} navigate={vi.fn()} />)
    expect(screen.queryByRole('link', { name: /box score/i })).toBeNull()
  })

  it("shows each team's rank between its logo and name, and nothing when it has none", () => {
    const { container } = render(
      <GameCard game={{ ...GAME, homeTeam: { ...GAME.homeTeam, rank: 3, logo: 'https://a.espncdn.com/x.png' }, awayTeam: { ...GAME.awayTeam, rank: null } }} navigate={vi.fn()} />
    )
    const ranks = container.querySelectorAll('.team-rank')
    expect(ranks).toHaveLength(1)
    expect(ranks[0].textContent).toBe('3')
    expect(ranks[0].previousElementSibling.className).toBe('team-logo')
    expect(ranks[0].nextElementSibling.className).toBe('team-name')
  })

  it("shows each team's record beside its name, and nothing when it is unknown", () => {
    const withRecords = {
      ...GAME,
      homeTeam: { ...GAME.homeTeam, record: '71-70' },
      awayTeam: { ...GAME.awayTeam, record: '80-61' },
    }
    const { container, rerender } = render(<GameCard game={withRecords} navigate={vi.fn()} />)
    expect(screen.getByText('71-70').className).toBe('team-record')
    expect(screen.getByText('80-61').className).toBe('team-record')

    rerender(<GameCard game={GAME} navigate={vi.fn()} />)
    expect(container.querySelector('.team-record')).toBeNull()
  })
})
