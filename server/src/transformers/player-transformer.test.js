import { describe, it, expect } from 'vitest'
import { transformPlayerSearch, transformAthlete, transformGamelog } from './player-transformer.js'

function hit(overrides = {}) {
  return {
    id: '4431611',
    displayName: 'Caleb Williams',
    shortName: 'C. Williams',
    type: 'player',
    sport: 'football',
    league: 'nfl',
    jersey: '18',
    position: { abbreviation: 'QB' },
    headshot: { href: 'https://a.espncdn.com/i/headshots/nfl/players/full/4431611.png' },
    teamRelationships: [
      { type: 'team', core: { id: '3', displayName: 'Chicago Bears', abbreviation: 'CHI', logos: [{ href: 'https://a.espncdn.com/i/teamlogos/nfl/500/chi.png' }] } },
    ],
    ...overrides,
  }
}

describe('transformPlayerSearch', () => {
  it('keeps players from tracked leagues with their team and headshot', () => {
    const out = transformPlayerSearch({ items: [hit()] })
    expect(out).toEqual([
      {
        id: '4431611',
        name: 'Caleb Williams',
        league: 'nfl',
        position: 'QB',
        headshot: 'https://a.espncdn.com/i/headshots/nfl/players/full/4431611.png',
        team: { id: '3', name: 'Chicago Bears', abbreviation: 'CHI', logo: 'https://a.espncdn.com/i/teamlogos/nfl/500/chi.png' },
      },
    ])
  })

  it('maps ESPN league slugs to our league keys', () => {
    const out = transformPlayerSearch({
      items: [
        hit({ id: '1', sport: 'basketball', league: 'mens-college-basketball' }),
        hit({ id: '2', sport: 'football', league: 'college-football' }),
      ],
    })
    expect(out.map((p) => p.league)).toEqual(['cbb', 'ncaaf'])
  })

  it('drops untracked leagues, non-players, bad ids and off-CDN images', () => {
    const out = transformPlayerSearch({
      items: [
        hit({ id: '1', sport: 'soccer', league: 'eng.1' }),
        hit({ id: '2', type: 'team' }),
        hit({ id: '../3' }),
        hit({ id: '4', displayName: '' }),
        hit({ id: '5', headshot: { href: 'https://evil.example/x.png' }, teamRelationships: [] }),
      ],
    })
    expect(out).toEqual([expect.objectContaining({ id: '5', headshot: null, team: null })])
  })

  it('caps the result count and tolerates junk', () => {
    const items = Array.from({ length: 20 }, (_, i) => hit({ id: String(i + 1) }))
    expect(transformPlayerSearch({ items })).toHaveLength(8)
    expect(transformPlayerSearch(null)).toEqual([])
    expect(transformPlayerSearch({ items: [null, 5, 'x'] })).toEqual([])
  })
})

describe('transformAthlete', () => {
  it('reads the bio card', () => {
    const out = transformAthlete({
      athlete: {
        id: '1966',
        displayName: 'LeBron James',
        jersey: '23',
        position: { abbreviation: 'F' },
        headshot: { href: 'https://a.espncdn.com/i/headshots/nba/players/full/1966.png' },
        team: { id: '20', displayName: 'Philadelphia 76ers', abbreviation: 'PHI', logos: [{ href: 'https://a.espncdn.com/i/teamlogos/nba/500/phi.png' }] },
      },
    })
    expect(out).toEqual({
      name: 'LeBron James',
      jersey: '23',
      position: 'F',
      headshot: 'https://a.espncdn.com/i/headshots/nba/players/full/1966.png',
      team: { id: '20', name: 'Philadelphia 76ers', abbreviation: 'PHI', logo: 'https://a.espncdn.com/i/teamlogos/nba/500/phi.png' },
    })
  })

  it('is null without a name', () => {
    expect(transformAthlete({ athlete: {} })).toBeNull()
    expect(transformAthlete(null)).toBeNull()
  })
})

function gamelog(extra = {}) {
  return {
    labels: ['MIN', 'PTS'],
    displayNames: ['Minutes', 'Points'],
    filters: [
      { name: 'season', value: '2025', options: [{ value: '2025', displayValue: '2024-25' }, { value: '2024', displayValue: '2023-24' }] },
    ],
    events: {
      10: {
        id: '10',
        atVs: 'vs',
        gameDate: '2025-05-01T02:00:00.000+00:00',
        homeTeamId: '13',
        awayTeamId: '16',
        homeTeamScore: '96',
        awayTeamScore: '103',
        gameResult: 'L',
        eventNote: 'West 1st Round - Game 5',
        team: { id: '13', abbreviation: 'LAL' },
        opponent: { id: '16', displayName: 'Minnesota Timberwolves', abbreviation: 'MIN', logo: 'https://a.espncdn.com/i/teamlogos/nba/500/min.png' },
      },
      11: {
        id: '11',
        atVs: '@',
        gameDate: '2025-04-10T23:00:00.000+00:00',
        homeTeamId: '9',
        awayTeamId: '13',
        homeTeamScore: '100',
        awayTeamScore: '110',
        gameResult: 'W',
        team: { id: '13', abbreviation: 'LAL' },
        opponent: { id: '9', displayName: 'Golden State Warriors', abbreviation: 'GS', logo: null },
      },
      12: {
        id: '12',
        atVs: '@',
        gameDate: '2025-03-01T23:00:00.000+00:00',
        homeTeamId: '9',
        awayTeamId: '13',
        homeTeamScore: '90',
        awayTeamScore: '95',
        gameResult: 'W',
        team: { id: '13', abbreviation: 'LAL' },
        opponent: { id: '9', displayName: 'Golden State Warriors', abbreviation: 'GS' },
      },
      20: { id: '20', gameDate: '2024-10-10T23:00:00.000+00:00', opponent: { id: '1', abbreviation: 'ATL' } },
    },
    seasonTypes: [
      {
        displayName: '2024-25 Postseason',
        categories: [
          { displayName: 'Round 1', type: 'event', events: [{ eventId: '10', stats: ['40', '22'] }] },
          { displayName: 'Postseason', type: 'total', totals: ['40', '22'] },
        ],
      },
      {
        displayName: '2024-25 Regular Season',
        categories: [
          { displayName: 'april', type: 'event', events: [{ eventId: '11', stats: ['35', '30'] }] },
          { displayName: 'march', type: 'event', events: [{ eventId: '12', stats: ['33', '18'] }] },
          { displayName: 'Regular Season', type: 'total', totals: ['34', '24'] },
        ],
      },
      {
        displayName: '2024-25 Preseason',
        categories: [{ displayName: 'Preseason', type: 'event', events: [{ eventId: '20', stats: ['20', '8'] }] }],
      },
    ],
    ...extra,
  }
}

describe('transformGamelog', () => {
  it('lists regular and postseason games newest first, preseason dropped', () => {
    const out = transformGamelog(gamelog())
    expect(out.labels).toEqual(['MIN', 'PTS'])
    expect(out.descriptions).toEqual(['Minutes', 'Points'])
    expect(out.sections.map((s) => [s.name, s.type, s.games.map((g) => g.id)])).toEqual([
      ['2024-25 Postseason', 'post', ['10']],
      ['2024-25 Regular Season', 'regular', ['11', '12']],
    ])
  })

  it("scores each game from the player's team's side", () => {
    const [post, regular] = transformGamelog(gamelog()).sections
    expect(post.games[0]).toEqual({
      id: '10',
      date: '2025-05-01T02:00:00.000+00:00',
      home: true,
      opponent: { id: '16', name: 'Minnesota Timberwolves', abbreviation: 'MIN', logo: 'https://a.espncdn.com/i/teamlogos/nba/500/min.png' },
      result: 'L',
      teamScore: '96',
      opponentScore: '103',
      note: 'West 1st Round - Game 5',
      stats: ['40', '22'],
    })
    expect(regular.games[0]).toMatchObject({ home: false, result: 'W', teamScore: '110', opponentScore: '100', note: null })
  })

  it('reads the season and category choices ESPN offers', () => {
    const out = transformGamelog(
      gamelog({
        filters: [
          { name: 'season', value: '2025', options: [{ value: '2025', displayValue: '2025' }] },
          { name: 'category', value: 'pitching', options: [{ value: 'batting' }, { value: 'pitching' }, { value: 'fielding' }] },
        ],
      })
    )
    expect(out.season).toBe('2025')
    expect(out.seasons).toEqual([{ value: '2025', label: '2025' }])
    expect(out.category).toBe('pitching')
    expect(out.categories).toEqual(['batting', 'pitching'])
  })

  it('is empty for a season the player sat out', () => {
    const out = transformGamelog({ filters: [{ name: 'league', value: 'nba' }] })
    expect(out).toEqual({ season: null, seasons: [], category: null, categories: [], labels: [], descriptions: [], sections: [] })
    expect(transformGamelog(null).sections).toEqual([])
  })

  it('summarizes each season type', () => {
    const [post, regular] = transformGamelog(gamelog()).sections
    expect(post.summary.map((r) => r.label)).toEqual(['Totals', 'Mean', 'Median', 'Min', 'Max'])
    expect(regular.summary.find((r) => r.label === 'Totals').stats).toEqual(['34', '24'])
    expect(regular.summary.find((r) => r.label === 'Max').stats).toEqual(['35', '30'])
  })

  it('skips rows for events it has no details for', () => {
    const raw = gamelog()
    raw.seasonTypes[1].categories[0].events.push({ eventId: '999', stats: ['1', '1'] }, { eventId: 'x' })
    const out = transformGamelog(raw)
    expect(out.sections[1].games.map((g) => g.id)).toEqual(['11', '12'])
  })
})
