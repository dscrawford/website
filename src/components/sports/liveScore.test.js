import { describe, it, expect } from 'vitest'
import { withLiveScore } from './liveScore.js'

const GAME = {
  id: '401',
  status: { state: 'in', period: 5, clock: '0:00', detail: 'Top 5th', completed: false },
  homeTeam: { name: 'Cubs', score: 3 },
  awayTeam: { name: 'Reds', score: 2 },
}
const LIVE = { status: { state: 'in', period: 6, clock: '0:00', detail: 'Bot 6th', completed: false }, homeScore: 5, awayScore: 2 }
const box = (fetchedAt, live = LIVE, gameId = '401') => ({ gameId, fetchedAt, teams: [], live })

describe('withLiveScore', () => {
  it("lays the box score's newer score and clock over the scoreboard game", () => {
    const out = withLiveScore(GAME, '2026-12-06T20:00:00Z', box('2026-12-06T20:00:30Z'))
    expect(out.status.detail).toBe('Bot 6th')
    expect(out.homeTeam).toEqual({ name: 'Cubs', score: 5 })
    expect(out.awayTeam).toEqual({ name: 'Reds', score: 2 })
  })

  it('keeps the scoreboard game when it is the newer copy', () => {
    expect(withLiveScore(GAME, '2026-12-06T20:01:00Z', box('2026-12-06T20:00:30Z'))).toBe(GAME)
  })

  it('prefers the box score when either timestamp is unknown', () => {
    expect(withLiveScore(GAME, undefined, box('2026-12-06T20:00:30Z')).homeTeam.score).toBe(5)
  })

  it('leaves the game alone without a live block, a game, or a matching box', () => {
    expect(withLiveScore(GAME, undefined, null)).toBe(GAME)
    expect(withLiveScore(GAME, undefined, box('x', null))).toBe(GAME)
    expect(withLiveScore(GAME, undefined, box('x', LIVE, '999'))).toBe(GAME)
    expect(withLiveScore(undefined, undefined, box('x'))).toBeUndefined()
  })
})
