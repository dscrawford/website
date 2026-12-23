import TopNav from '../TopNav.jsx'
import StatHeader from './StatHeader.jsx'
import useApiData from '../../hooks/useApiData.js'
import { describeStat } from './statGlossary.js'
import { formatDate, gamePath } from './gameTime.js'
import { LEAGUE_KEYS, leagueLabel, playerPath, teamPath } from './leagues.js'
import './TeamPage.css'
import './TeamSchedule.css'
import './BoxScore.css'
import './PlayerPage.css'

const SPORT = Object.freeze({ nfl: 'football', ncaaf: 'football', nba: 'basketball', cbb: 'basketball', mlb: 'baseball' })
const CATEGORY_LABEL = Object.freeze({ batting: 'Batting', pitching: 'Pitching' })

function readQuery(search, leagueKey) {
  const params = new URLSearchParams(search)
  const season = params.get('season')
  const category = params.get('category')
  return {
    season: season && /^\d{4}$/.test(season) ? season : undefined,
    category: leagueKey === 'mlb' && CATEGORY_LABEL[category] ? category : undefined,
  }
}

function apiPath(leagueKey, playerId, { season, category }) {
  const params = new URLSearchParams()
  if (season) params.set('season', season)
  if (category) params.set('category', category)
  const query = params.toString()
  return `/api/scores/${leagueKey}/players/${playerId}${query ? `?${query}` : ''}`
}

function Link({ href, navigate, className, children, label }) {
  return (
    <a
      className={className}
      href={href}
      aria-label={label}
      onClick={(e) => {
        e.preventDefault()
        navigate?.(href)
      }}
    >
      {children}
    </a>
  )
}

function GameRow({ game, leagueKey, labels, navigate }) {
  const opp = game.opponent
  const oppCell = (
    <>
      {game.home ? 'vs' : '@'}{' '}
      {opp.logo && <img className="sched-logo" src={opp.logo} alt="" loading="lazy" width="16" height="16" />}
      {opp.abbreviation}
    </>
  )
  const score = game.teamScore && game.opponentScore ? `${game.teamScore}-${game.opponentScore}` : ''
  return (
    <tr>
      <td className="box-player-col player-log-date">{formatDate(game.date)}</td>
      <td className="box-player-col player-log-opp">
        {opp.id ? (
          <Link href={teamPath(leagueKey, opp.id)} navigate={navigate} className="player-log-link">
            {oppCell}
          </Link>
        ) : (
          oppCell
        )}
      </td>
      <td className="box-player-col player-log-result">
        <Link
          href={gamePath(game.id, leagueKey, game.date)}
          navigate={navigate}
          className="player-log-link"
          label={`${game.result ?? ''} ${score} box score`.trim()}
        >
          {game.result && <span className={`sched-result sched-result--${game.result.toLowerCase()}`}>{game.result}</span>} {score}
        </Link>
        {game.note && <span className="player-log-note">{game.note}</span>}
      </td>
      {labels.map((_, i) => (
        <td key={i}>{game.stats[i] ?? ''}</td>
      ))}
    </tr>
  )
}

const SUMMARY_NOTE = Object.freeze({ espn: 'Season figure from ESPN', games: 'Worked out from the games below' })

// Season totals and spread, above the games so its columns line up with theirs
function SummaryRows({ rows, labels }) {
  return (
    <tbody className="player-summary" aria-label="Season summary">
      {rows.map((row) => (
        <tr key={row.label} className={`player-summary-row player-summary-row--${row.source}`}>
          <th scope="row" colSpan={3} className="box-player-col player-summary-label" title={SUMMARY_NOTE[row.source]}>
            {row.label}
          </th>
          {labels.map((_, i) => (
            <td key={i}>{row.stats[i] || '—'}</td>
          ))}
        </tr>
      ))}
    </tbody>
  )
}

function GameLog({ data, leagueKey, navigate }) {
  const sport = SPORT[leagueKey]
  const group = data.category ?? undefined
  return data.sections.map((section) => (
    <section key={section.name} className="player-log" aria-label={section.name}>
      <h2 className="player-log-title">{section.name}</h2>
      <div className="box-group">
        <table className="box-table player-log-table">
          <thead>
            <tr>
              <th className="box-player-col">DATE</th>
              <th className="box-player-col">OPP</th>
              <th className="box-player-col">RESULT</th>
              {data.labels.map((label, i) => (
                <StatHeader key={i} label={label} info={describeStat({ sport, group, label, fallbackName: data.descriptions?.[i] })} />
              ))}
            </tr>
          </thead>
          {section.summary?.length > 0 && <SummaryRows rows={section.summary} labels={data.labels} />}
          <tbody>
            {section.games.map((game) => (
              <GameRow key={game.id} game={game} leagueKey={leagueKey} labels={data.labels} navigate={navigate} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  ))
}

// One player's season: every game they played with their box score line,
// newest first. ?season=YYYY picks a past season, ?category= an MLB role.
export default function PlayerPage({ navigate, leagueKey, playerId, search = window.location.search }) {
  const known = LEAGUE_KEYS.has(leagueKey)
  const query = readQuery(search, leagueKey)
  const { data, loading, error, retry } = useApiData(known ? apiPath(leagueKey, playerId, query) : null)
  const athlete = data?.athlete
  const seasons = data?.seasons ?? []
  const current = seasons[0]?.value

  const go = (next) => {
    const merged = { ...query, ...next }
    navigate?.(playerPath(leagueKey, playerId, { ...merged, season: merged.season === current ? undefined : merged.season }))
  }

  let body
  if (loading) body = <p className="sched-status">Loading games…</p>
  else if (error)
    body = (
      <p className="sched-status">
        Unable to load games.{' '}
        <button type="button" className="box-retry" onClick={retry}>
          Retry
        </button>
      </p>
    )
  else if (!data?.sections?.length) body = <p className="sched-status">No games this season.</p>
  else body = <GameLog data={data} leagueKey={leagueKey} navigate={navigate} />

  return (
    <div className="sports-page">
      <TopNav navigate={navigate} />
      <div className="sports-content team-page player-page">
        <Link href="/sports" navigate={navigate} className="game-page-back">
          ← SCOREBOARD
        </Link>

        {!known && <p className="sports-status">Unknown league.</p>}

        {known && (
          <>
            <p className="game-page-league">{leagueLabel(leagueKey)}</p>
            <header className="team-head player-head">
              <div className="player-id">
                {athlete?.headshot && <img className="player-headshot" src={athlete.headshot} alt="" width="64" height="64" />}
                <div>
                  <h1 className="team-title">
                    {athlete?.name ?? (loading ? 'Loading…' : 'Player')}
                    {athlete?.jersey && <span className="team-abbr">#{athlete.jersey}</span>}
                    {athlete?.position && <span className="team-abbr">{athlete.position}</span>}
                  </h1>
                  {athlete?.team && (
                    <Link href={teamPath(leagueKey, athlete.team.id)} navigate={navigate} className="player-team">
                      {athlete.team.logo && <img className="sched-logo" src={athlete.team.logo} alt="" width="16" height="16" />}
                      {athlete.team.name}
                    </Link>
                  )}
                </div>
              </div>
              <div className="team-tools">
                {data?.categories?.length > 1 && (
                  <div className="player-categories" role="group" aria-label="Stat category">
                    {data.categories.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className="player-category"
                        aria-pressed={c === data.category}
                        onClick={() => go({ category: c })}
                      >
                        {CATEGORY_LABEL[c]}
                      </button>
                    ))}
                  </div>
                )}
                {seasons.length > 0 && (
                  <label className="team-season">
                    <span className="team-season-label">Season</span>
                    <select
                      className="team-season-select"
                      aria-label="Season"
                      value={data.season ?? current}
                      onChange={(e) => go({ season: e.target.value })}
                    >
                      {seasons.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </header>
            {body}
          </>
        )}
      </div>
    </div>
  )
}
