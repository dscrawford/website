// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import PlayerResults from '../PlayerResults.jsx'

const LEBRON = {
  id: '1966',
  name: 'LeBron James',
  league: 'nba',
  position: 'F',
  headshot: 'https://a.espncdn.com/i/headshots/nba/players/full/1966.png',
  team: { id: '20', name: 'Philadelphia 76ers', abbreviation: 'PHI', logo: null },
}

describe('PlayerResults', () => {
  afterEach(cleanup)

  it('lists players with position, team and league, linking their pages', () => {
    const navigate = vi.fn()
    render(<PlayerResults players={[LEBRON, { id: '7', name: 'No Team', league: 'cbb', headshot: null, team: null }]} query="lebron" navigate={navigate} />)
    expect(screen.getByRole('region', { name: 'PLAYERS' })).toBeTruthy()
    expect(screen.getByText('F · PHI')).toBeTruthy()
    expect(screen.getByText('CBB')).toBeTruthy()
    const link = screen.getByRole('link', { name: 'LeBron James' })
    expect(link.getAttribute('href')).toBe('/sports/players/nba/1966')
    fireEvent.click(link)
    expect(navigate).toHaveBeenCalledWith('/sports/players/nba/1966')
  })

  it("links a past day's season", () => {
    render(<PlayerResults players={[LEBRON]} query="lebron" date="2025-01-10" />)
    expect(screen.getByRole('link', { name: 'LeBron James' }).getAttribute('href')).toBe('/sports/players/nba/1966?season=2025')
  })

  it('shows loading, error and empty states', () => {
    const { rerender } = render(<PlayerResults players={[]} query="zzz" loading />)
    expect(screen.getByText('Searching players…')).toBeTruthy()
    rerender(<PlayerResults players={[]} query="zzz" error />)
    expect(screen.getByText('Unable to search players.')).toBeTruthy()
    rerender(<PlayerResults players={[]} query="zzz" />)
    expect(screen.getByText('No players match "zzz".')).toBeTruthy()
  })
})
