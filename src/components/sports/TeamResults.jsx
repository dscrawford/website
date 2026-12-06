import { useState } from 'react'
import { LEAGUES, teamPath, seasonForDate } from './leagues.js'
import './TeamResults.css'

export const TEAMS_PER_PAGE = 10

const SHORT = Object.fromEntries(LEAGUES.map((l) => [l.key, l.short]))

// Team search hits, a page at a time. `date` is the board's day, so a
// team opens the season that day was part of; the live board opens the
// current one. Give it a `key` per query so a new search starts at page 1.
export default function TeamResults({ teams, query, loading, error, navigate, date }) {
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(teams.length / TEAMS_PER_PAGE))
  const current = Math.min(page, pages - 1)
  const start = current * TEAMS_PER_PAGE
  const shown = teams.slice(start, start + TEAMS_PER_PAGE)

  let body
  if (teams.length > 0) {
    body = (
      <ul className="team-results-list">
        {shown.map((team) => {
          const season = date ? seasonForDate(team.league, date) : undefined
          const href = `${teamPath(team.league, team.id)}${season ? `?season=${season}` : ''}`
          return (
            <li key={`${team.league}/${team.id}`} className="team-result">
              {team.logo ? (
                <img className="team-result-logo" src={team.logo} alt="" loading="lazy" width="24" height="24" />
              ) : (
                <span className="team-result-logo" aria-hidden="true" />
              )}
              <a
                className="team-result-name"
                href={href}
                onClick={(e) => {
                  e.preventDefault()
                  navigate?.(href)
                }}
              >
                {team.name}
              </a>
              <span className="team-result-abbr">{team.abbreviation}</span>
              <span className="team-result-league">{SHORT[team.league] ?? team.league.toUpperCase()}</span>
            </li>
          )
        })}
      </ul>
    )
  } else if (loading) {
    body = <p className="league-empty">Loading teams…</p>
  } else if (error) {
    body = <p className="league-empty">Unable to load teams.</p>
  } else {
    body = <p className="league-empty">No teams match &quot;{query}&quot;.</p>
  }

  return (
    <section className="league-section team-results" aria-labelledby="team-results-title">
      <div className="league-head">
        <h2 className="league-title" id="team-results-title">TEAMS</h2>
      </div>
      {body}
      {pages > 1 && (
        <nav className="team-results-pager" aria-label="Team results pages">
          <button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>
            ‹ Prev
          </button>
          <span className="team-results-range">
            Teams {start + 1}–{start + shown.length} of {teams.length}
          </span>
          <button type="button" disabled={current === pages - 1} onClick={() => setPage(current + 1)}>
            Next ›
          </button>
        </nav>
      )}
    </section>
  )
}
