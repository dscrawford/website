import { LEAGUES } from './leagues.js'

function tokensOf(query) {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : ''
  return q ? q.split(/\s+/) : []
}

// Tokens match word-prefixes, not raw substrings — "ou" must not surface
// every team with "ou" buried in its name (e.g. Louisville).
function matches(teams, tokens) {
  const words = []
  const abbrs = []
  for (const team of teams) {
    if (!team) continue
    if (team.name) {
      words.push(...String(team.name).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))
    }
    if (team.abbreviation) {
      abbrs.push(String(team.abbreviation).toLowerCase())
    }
  }
  return tokens.every((t) => abbrs.some((a) => a.startsWith(t)) || words.some((w) => w.startsWith(t)))
}

// Matches a query against both team abbreviations and full names so either
// direction works: "OU" finds Oklahoma, "Oklahoma" finds the card showing OU.
export function filterGames(games, query) {
  const tokens = tokensOf(query)
  if (tokens.length === 0) return games
  return games.filter((game) => matches([game.awayTeam, game.homeTeam], tokens))
}

// Teams from the league directory ({ leagueKey: [team] }) matching the
// query, each tagged with its league. An exact abbreviation ("OU") comes
// first; the rest keep league display order.
export function filterTeams(directory, query) {
  const tokens = tokensOf(query)
  if (!directory || tokens.length === 0) return []
  const exact = tokens.join(' ')
  const hits = LEAGUES.flatMap(({ key }) =>
    (directory[key] || []).filter((team) => matches([team], tokens)).map((team) => ({ ...team, league: key }))
  )
  const isExact = (team) => String(team.abbreviation).toLowerCase() === exact
  return [...hits.filter(isExact), ...hits.filter((t) => !isExact(t))]
}
