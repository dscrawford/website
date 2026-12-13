import TeamRow from './TeamRow.jsx'
import StatusBadge from './StatusBadge.jsx'
import BroadcastBadge from './BroadcastBadge.jsx'
import { teamPath } from './leagues.js'
import './GameCard.css'
import { memo } from 'react'

// `date` is the board's day when it is not today: the game page looks the
// game up on that day's board, so the link has to say which day
function GameCard({ game, navigate, leagueKey, date }) {
  if (!game) return null

  const { id, homeTeam, awayTeam, status, broadcasts, startTime } = game
  const isLiveOrFinal = status.state === 'in' || status.state === 'post'
  const homeWinning = isLiveOrFinal && homeTeam.score > awayTeam.score
  const awayWinning = isLiveOrFinal && awayTeam.score > homeTeam.score
  const boxHref = date && leagueKey ? `/sports/${id}?league=${leagueKey}&date=${date}` : `/sports/${id}`

  return (
    <div className="game-card">
      <div className="game-teams">
        <TeamRow team={awayTeam} isWinning={awayWinning} navigate={navigate} href={leagueKey && awayTeam.id ? teamPath(leagueKey, awayTeam.id) : undefined} />
        <TeamRow team={homeTeam} isWinning={homeWinning} navigate={navigate} href={leagueKey && homeTeam.id ? teamPath(leagueKey, homeTeam.id) : undefined} />
      </div>
      <div className="game-footer">
        <StatusBadge status={status} startTime={startTime} />
        <BroadcastBadge networks={broadcasts} />
      </div>
      {id && (
        <a
          className="box-score-link"
          href={boxHref}
          onClick={(e) => {
            e.preventDefault()
            navigate?.(boxHref)
          }}
        >
          BOX SCORE →
        </a>
      )}
    </div>
  )
}

export default memo(GameCard)
