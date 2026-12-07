import { LEAGUES, playerPath, seasonForDate } from './leagues.js'
import './TeamResults.css'
import './PlayerResults.css'

const SHORT = Object.fromEntries(LEAGUES.map((l) => [l.key, l.short]))

// Player search hits from usePlayerSearch; a past `date` links that day's
// season of the player's game log
export default function PlayerResults({ players, query, loading, error, navigate, date }) {
  let body
  if (players.length > 0) {
    body = (
      <ul className="team-results-list">
        {players.map((player) => {
          const season = date ? seasonForDate(player.league, date) : undefined
          const href = playerPath(player.league, player.id, { season })
          return (
            <li key={`${player.league}/${player.id}`} className="team-result">
              {player.headshot ? (
                <img className="player-result-headshot" src={player.headshot} alt="" loading="lazy" width="28" height="28" />
              ) : (
                <span className="player-result-headshot" aria-hidden="true" />
              )}
              <a
                className="team-result-name"
                href={href}
                onClick={(e) => {
                  e.preventDefault()
                  navigate?.(href)
                }}
              >
                {player.name}
              </a>
              {(player.position || player.team) && (
                <span className="team-result-abbr">
                  {[player.position, player.team?.abbreviation].filter(Boolean).join(' · ')}
                </span>
              )}
              <span className="team-result-league">{SHORT[player.league] ?? player.league.toUpperCase()}</span>
            </li>
          )
        })}
      </ul>
    )
  } else if (loading) {
    body = <p className="league-empty">Searching players…</p>
  } else if (error) {
    body = <p className="league-empty">Unable to search players.</p>
  } else {
    body = <p className="league-empty">No players match &quot;{query}&quot;.</p>
  }

  return (
    <section className="league-section team-results" aria-labelledby="player-results-title">
      <div className="league-head">
        <h2 className="league-title" id="player-results-title">PLAYERS</h2>
      </div>
      {body}
    </section>
  )
}
