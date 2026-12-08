import { describe, it, expect } from 'vitest'
import { seasonForDate, playerPath } from './leagues.js'

describe('seasonForDate', () => {
  it('counts January and February football toward the season that started the fall before', () => {
    expect(seasonForDate('nfl', '2024-02-11')).toBe('2023')
    expect(seasonForDate('ncaaf', '2024-01-08')).toBe('2023')
    expect(seasonForDate('nfl', '2023-09-10')).toBe('2023')
  })

  it('names basketball seasons by the year they end', () => {
    expect(seasonForDate('nba', '2023-11-01')).toBe('2024')
    expect(seasonForDate('cbb', '2024-03-20')).toBe('2024')
  })

  it('uses the calendar year for baseball', () => {
    expect(seasonForDate('mlb', '2023-10-30')).toBe('2023')
  })

  it('returns undefined without a valid day', () => {
    expect(seasonForDate('nfl', undefined)).toBeUndefined()
    expect(seasonForDate('nfl', '2023-13-01')).toBeUndefined()
  })
})

describe('playerPath', () => {
  it('links the current season by default and carries season and category', () => {
    expect(playerPath('nba', '1966')).toBe('/sports/players/nba/1966')
    expect(playerPath('nba', '1966', { season: '2025' })).toBe('/sports/players/nba/1966?season=2025')
    expect(playerPath('mlb', '39832', { season: '2024', category: 'pitching' })).toBe('/sports/players/mlb/39832?season=2024&category=pitching')
  })
})
