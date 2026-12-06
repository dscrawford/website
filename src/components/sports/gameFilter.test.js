import { describe, it, expect } from 'vitest'
import { filterGames, filterTeams } from './gameFilter.js'

function game(id, away, awayAbbr, home, homeAbbr) {
  return {
    id,
    awayTeam: { name: away, abbreviation: awayAbbr },
    homeTeam: { name: home, abbreviation: homeAbbr },
  }
}

const GAMES = [
  game('1', 'Oklahoma Sooners', 'OU', 'Texas Longhorns', 'TEX'),
  game('2', 'Ohio Bobcats', 'OHIO', 'Miami RedHawks', 'M-OH'),
  game('3', 'NC State Wolfpack', 'NCSU', 'Virginia Cavaliers', 'UVA'),
]

describe('filterGames', () => {
  it('returns all games for an empty or whitespace query', () => {
    expect(filterGames(GAMES, '')).toBe(GAMES)
    expect(filterGames(GAMES, '   ')).toBe(GAMES)
    expect(filterGames(GAMES, null)).toBe(GAMES)
  })

  it('matches by abbreviation', () => {
    expect(filterGames(GAMES, 'OU').map((g) => g.id)).toEqual(['1'])
    expect(filterGames(GAMES, 'uva').map((g) => g.id)).toEqual(['3'])
  })

  it('matches by full team name, case-insensitively and partially', () => {
    expect(filterGames(GAMES, 'oklahoma').map((g) => g.id)).toEqual(['1'])
    expect(filterGames(GAMES, 'WOLFPACK').map((g) => g.id)).toEqual(['3'])
    expect(filterGames(GAMES, 'state').map((g) => g.id)).toEqual(['3'])
  })

  it('matches either side of the matchup', () => {
    expect(filterGames(GAMES, 'longhorns').map((g) => g.id)).toEqual(['1'])
    expect(filterGames(GAMES, 'miami').map((g) => g.id)).toEqual(['2'])
  })

  it('abbreviation queries only match whole abbreviations, not name substrings', () => {
    // "OU" must not surface every team containing the letters "ou"
    // (Sooners/Bobcats both contain "ou" in other fields)
    const ids = filterGames(GAMES, 'ou').map((g) => g.id)
    expect(ids).toEqual(['1'])
  })

  it('multi-word queries require every word to match', () => {
    expect(filterGames(GAMES, 'nc state').map((g) => g.id)).toEqual(['3'])
    expect(filterGames(GAMES, 'oklahoma texas').map((g) => g.id)).toEqual(['1'])
    expect(filterGames(GAMES, 'oklahoma virginia')).toEqual([])
  })

  it('returns empty for no matches and tolerates malformed games', () => {
    expect(filterGames(GAMES, 'zzz')).toEqual([])
    expect(filterGames([{ id: 'x' }], 'ou')).toEqual([])
  })
})

describe('filterTeams', () => {
  const t = (id, name, abbreviation) => ({ id, name, abbreviation, logo: null })
  const DIRECTORY = {
    nfl: [t('1', 'Dallas Cowboys', 'DAL')],
    ncaaf: [t('201', 'Oklahoma Sooners', 'OU'), t('197', 'Oklahoma State Cowboys', 'OKST'), t('97', 'Louisville Cardinals', 'LOU')],
    nba: null,
    mlb: [t('11', 'Oakland Athletics', 'OAK')],
  }

  it('returns nothing for an empty query or a missing directory', () => {
    expect(filterTeams(DIRECTORY, '  ')).toEqual([])
    expect(filterTeams(null, 'ok')).toEqual([])
  })

  it('matches name word-prefixes and abbreviations, tagging each team with its league', () => {
    expect(filterTeams(DIRECTORY, 'cowboys').map((x) => [x.league, x.id])).toEqual([
      ['nfl', '1'],
      ['ncaaf', '197'],
    ])
    expect(filterTeams(DIRECTORY, 'ou').map((x) => x.id)).toEqual(['201'])
  })

  it('needs every token to match', () => {
    expect(filterTeams(DIRECTORY, 'oklahoma st').map((x) => x.id)).toEqual(['197'])
  })

  it('puts exact abbreviation hits first, then league order', () => {
    const ids = filterTeams(DIRECTORY, 'oak').map((x) => x.id)
    expect(ids).toEqual(['11'])
    const both = filterTeams({ ncaaf: [t('2', 'Okie Dokes', 'OKD')], mlb: [t('3', 'Shmok', 'OK')] }, 'ok')
    expect(both.map((x) => x.id)).toEqual(['3', '2'])
  })
})
