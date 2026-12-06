// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import TeamResults from '../TeamResults.jsx'

const teams = (n, league = 'ncaaf') =>
  Array.from({ length: n }, (_, i) => ({ id: String(i + 1), league, name: `Team ${i + 1}`, abbreviation: `T${i + 1}`, logo: null }))

const names = () => screen.getAllByRole('listitem').map((li) => within(li).getByRole('link').textContent)

describe('TeamResults', () => {
  afterEach(cleanup)

  it('shows ten teams a page and pages through the rest', () => {
    render(<TeamResults teams={teams(23)} />)
    expect(names()).toHaveLength(10)
    expect(names()[0]).toBe('Team 1')
    expect(screen.getByText('Teams 1–10 of 23')).toBeTruthy()
    const prev = screen.getByRole('button', { name: /prev/i })
    const next = screen.getByRole('button', { name: /next/i })
    expect(prev.disabled).toBe(true)

    fireEvent.click(next)
    expect(names()[0]).toBe('Team 11')
    fireEvent.click(next)
    expect(names()).toEqual(['Team 21', 'Team 22', 'Team 23'])
    expect(screen.getByText('Teams 21–23 of 23')).toBeTruthy()
    expect(next.disabled).toBe(true)

    fireEvent.click(prev)
    expect(names()[0]).toBe('Team 11')
  })

  it('hides the pager when everything fits on one page', () => {
    render(<TeamResults teams={teams(4)} />)
    expect(names()).toHaveLength(4)
    expect(screen.queryByRole('button', { name: /next/i })).toBeNull()
  })

  it('links each team to its page client-side, in the browsed season', () => {
    const navigate = vi.fn()
    render(<TeamResults teams={teams(1, 'nba')} navigate={navigate} date="2023-11-01" />)
    const link = screen.getByRole('link', { name: 'Team 1' })
    expect(link.getAttribute('href')).toBe('/sports/teams/nba/1?season=2024')
    fireEvent.click(link)
    expect(navigate).toHaveBeenCalledWith('/sports/teams/nba/1?season=2024')
    expect(screen.getByText('NBA')).toBeTruthy()
    expect(screen.getByText('T1')).toBeTruthy()
  })

  it('links to the current season on the live board', () => {
    render(<TeamResults teams={teams(1, 'mlb')} />)
    expect(screen.getByRole('link').getAttribute('href')).toBe('/sports/teams/mlb/1')
  })

  it('reports loading, failure and no matches', () => {
    const { rerender } = render(<TeamResults teams={[]} loading />)
    expect(screen.getByText(/loading teams/i)).toBeTruthy()
    rerender(<TeamResults teams={[]} error />)
    expect(screen.getByText(/unable to load teams/i)).toBeTruthy()
    rerender(<TeamResults teams={[]} query="zzz" />)
    expect(screen.getByText('No teams match "zzz".')).toBeTruthy()
  })
})
