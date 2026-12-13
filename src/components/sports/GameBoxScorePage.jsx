import { useState } from 'react'
import TopNav from '../TopNav.jsx'
import TeamRow from './TeamRow.jsx'
import StatusBadge from './StatusBadge.jsx'
import BoxScore from './BoxScore.jsx'
import SchedulePanel from './SchedulePanel.jsx'
import { formatMatchup, formatVenue } from './gameVenue.js'
import { withLiveScore } from './liveScore.js'
import useSportsData from '../../hooks/useSportsData.js'
import useBoxScore from '../../hooks/useBoxScore.js'
import { isValidDay, teamPath, LEAGUE_KEYS, leagueLabel } from './leagues.js'
import PlayByPlay from './replay/PlayByPlay.jsx'
import { sportConfig } from './replay/surfaces.js'
import './GameBoxScorePage.css'

// The URL carries only the game id; the league is resolved from the live
// scoreboard data (which also keeps the header score updating)
function findGame(leagues, gameId) {
  if (!leagues) return {}
  for (const [key, data] of Object.entries(leagues)) {
    const game = data?.games?.find((g) => g.id === gameId)
    if (game) return { leagueKey: key, label: data.label, sport: data.sport, game, boardAt: data.fetchedAt }
  }
  return {}
}

// ?date= names the day a past game was played so it can be found on that
// day's board rather than today's live one
export default function GameBoxScorePage({ navigate, gameId, search = window.location.search }) {
  const dateParam = new URLSearchParams(search).get('date')
  const date = dateParam && isValidDay(dateParam) ? dateParam : undefined
  const { leagues, loading: scoresLoading } = useSportsData(date)
  const leagueParam = new URLSearchParams(search).get('league')
  const linkedLeague = LEAGUE_KEYS.has(leagueParam) ? leagueParam : undefined
  const found = findGame(leagues, gameId)
  const { label, sport, game: boardGame, boardAt } = found
  // A linked league lets the box score load alongside the board, and on its
  // own when the game is missing from it
  const leagueKey = found.leagueKey ?? linkedLeague
  const { boxScore, loading, error, retry } = useBoxScore(leagueKey, gameId)
  const game = withLiveScore(boardGame, boardAt, boxScore)

  const hasReplay = Boolean(sportConfig(sport))
  const [tab, setTab] = useState(() => (new URLSearchParams(search).get('tab') === 'plays' ? 'plays' : 'box'))
  // ?tab=plays keeps the replay linkable
  const selectTab = (next) => {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === 'plays') url.searchParams.set('tab', 'plays')
    else url.searchParams.delete('tab')
    window.history.replaceState(window.history.state, '', url)
  }
  const showPlays = hasReplay && tab === 'plays'

  const boxOnly = !game && !scoresLoading && leagues && linkedLeague && boxScore?.teams?.length > 0
  const notFound = !scoresLoading && leagues && !game && !boxOnly && !(linkedLeague && loading)
  const backHref = date ? `/sports?date=${date}` : '/sports'

  return (
    <div className="sports-page">
      <TopNav navigate={navigate} />
      <div className="sports-content game-page">
        <a
          className="game-page-back"
          href={backHref}
          onClick={(e) => {
            e.preventDefault()
            navigate?.(backHref)
          }}
        >
          ← SCOREBOARD
        </a>

        {scoresLoading && !leagues && <p className="sports-status">Loading game...</p>}
        {notFound && (
          <p className="sports-status">Game not found. It may no longer be on the scoreboard.</p>
        )}

        {boxOnly && (
          <>
            <p className="game-page-league">{leagueLabel(linkedLeague)}</p>
            <BoxScore boxScore={boxScore} leagueKey={linkedLeague} navigate={navigate} loading={loading} error={error} onRetry={retry} />
          </>
        )}

        {game && (
          <>
            <p className="game-page-league">{label}</p>
            <div className="game-page-header">
              <div className="game-teams">
                <TeamRow team={game.awayTeam} isWinning={game.awayTeam.score > game.homeTeam.score} navigate={navigate} href={game.awayTeam.id ? teamPath(leagueKey, game.awayTeam.id) : undefined} />
                <TeamRow team={game.homeTeam} isWinning={game.homeTeam.score > game.awayTeam.score} navigate={navigate} href={game.homeTeam.id ? teamPath(leagueKey, game.homeTeam.id) : undefined} />
              </div>
              <StatusBadge status={game.status} startTime={game.startTime} />
              <p className="game-page-venue">
                <span className="game-page-matchup">{formatMatchup(game)}</span>
                {game.venue && <span className="game-page-stadium">{formatVenue(game.venue)}</span>}
              </p>
            </div>
            <SchedulePanel leagueKey={leagueKey} game={game} navigate={navigate} />
            {hasReplay && (
              <div className="game-tabs" role="tablist" aria-label="Game view">
                {[
                  ['box', 'BOX SCORE'],
                  ['plays', 'PLAY-BY-PLAY'],
                ].map(([key, text]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    id={`game-tab-${key}`}
                    aria-controls="game-tabpanel"
                    aria-selected={tab === key}
                    className="sports-nav-tab game-tab"
                    onClick={() => selectTab(key)}
                  >
                    {text}
                  </button>
                ))}
              </div>
            )}
            <div id="game-tabpanel" role={hasReplay ? 'tabpanel' : undefined} aria-labelledby={hasReplay ? `game-tab-${showPlays ? 'plays' : 'box'}` : undefined}>
              {showPlays ? (
                <PlayByPlay feed={boxScore?.plays} sport={sport} game={game} loading={loading} />
              ) : (
                <BoxScore boxScore={boxScore} sport={sport} leagueKey={leagueKey} navigate={navigate} loading={loading} error={error} onRetry={retry} />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
