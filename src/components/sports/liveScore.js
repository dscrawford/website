// A live game's box score is polled every 5s against the scoreboard's 45s,
// so its score and clock win unless the scoreboard copy is newer
export function withLiveScore(game, boardAt, boxScore) {
  const live = boxScore?.live
  if (!game || !live || boxScore.gameId !== game.id) return game
  if (Date.parse(boardAt) > Date.parse(boxScore.fetchedAt)) return game
  return {
    ...game,
    status: live.status,
    homeTeam: { ...game.homeTeam, score: live.homeScore },
    awayTeam: { ...game.awayTeam, score: live.awayScore },
  }
}
