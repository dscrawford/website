import { describe, it, expect } from 'vitest'
import { fromFeed, reel } from '../fromFeed.js'
import { hoopFor } from '../surfaces.js'

const TEAMS = { home: 'ATL', away: 'DET' }
const play = (id, text, replay, extra = {}) => ({ id, text, clock: 'Q1 15:00', team: 'DET', awayScore: 0, homeScore: 0, scoring: false, replay, ...extra })

describe('fromFeed', () => {
  it('returns nothing for a missing feed', () => {
    expect(fromFeed(null, 'football', TEAMS)).toEqual({ groups: [], plays: [] })
    expect(fromFeed({ groups: 'nope' }, 'football', TEAMS).plays).toEqual([])
  })

  it('flattens groups, keeping their titles and unique ids', () => {
    const feed = {
      groups: [
        { title: 'DET · Punt', subtitle: '3 plays, 5 yards', plays: [play('1', 'a', { kind: 'run', side: 'away', start: 73, end: 70 }), play('1', 'b', null)] },
        { title: 'ATL · Touchdown', plays: [play('2', 'c', { kind: 'pass', side: 'home', start: 20, end: 35 })] },
      ],
    }
    const { groups, plays } = fromFeed(feed, 'football', TEAMS)
    expect(groups).toEqual([
      { title: 'DET · Punt', subtitle: '3 plays, 5 yards' },
      { title: 'ATL · Touchdown', subtitle: null },
    ])
    expect(plays.map((p) => p.group)).toEqual([0, 0, 1])
    expect(new Set(plays.map((p) => p.id)).size).toBe(3)
    expect(plays[0].where).toBe('Q1 15:00')
    // an unclassified play stands where the last one ended
    expect(plays[1]).toMatchObject({ kind: 'other', side: 'away', start: 70, end: 70 })
    for (const p of plays) {
      expect(p.lane).toBeGreaterThanOrEqual(0.38)
      expect(p.lane).toBeLessThanOrEqual(0.62)
    }
  })

  it('keeps a football drive on one row so each play picks up where the last ended', () => {
    const drive = (title, ids) => ({ title, plays: ids.map((id) => play(id, id, { kind: 'run', side: 'away', start: 70, end: 66 })) })
    const feed = { groups: [drive('DET · Punt', ['1', '2', '3']), drive('ATL · Touchdown', ['4', '5'])] }
    const plays = fromFeed(feed, 'football', TEAMS).plays
    expect(new Set(plays.slice(0, 3).map((p) => p.lane)).size).toBe(1)
    expect(new Set(plays.slice(3).map((p) => p.lane)).size).toBe(1)
    const hoops = fromFeed({ groups: [{ title: '1st', plays: [play('1', 'a', null), play('2', 'b', null)] }] }, 'basketball', TEAMS).plays
    expect(hoops[0].lane).not.toBe(hoops[1].lane)
  })

  it("keeps a live drive on its row when ESPN adds the drive's result", () => {
    const drive = (title) => ({ title, team: 'DET', plays: [play('1', 'a', { kind: 'run', side: 'away', start: 70, end: 66 })] })
    const during = fromFeed({ groups: [drive('DET')] }, 'football', TEAMS).plays[0]
    const after = fromFeed({ groups: [drive('DET · Touchdown')] }, 'football', TEAMS).plays[0]
    expect(after.lane).toBe(during.lane)
  })

  it('credits points to whichever side the score moved for', () => {
    const feed = {
      groups: [
        {
          title: 'Drive',
          plays: [
            play('1', 'TD', { kind: 'touchdown', side: 'away', start: 20, end: -5, player: { name: 'A' } }, { scoring: true, awayScore: 7 }),
            // a pick-six: the offense threw it, the defense scored
            play('2', 'Pick six', { kind: 'interception', side: 'away', start: 50, end: 105 }, { scoring: true, awayScore: 7, homeScore: 6 }),
            play('3', 'Run', { kind: 'run', side: 'home', start: 30, end: 33 }, { awayScore: null, homeScore: null }),
          ],
        },
      ],
    }
    const [td, pick, run] = fromFeed(feed, 'football', TEAMS).plays
    expect(td).toMatchObject({ scorer: 'away', scoring: { points: 7 }, player: { name: 'A' } })
    expect(pick).toMatchObject({ side: 'away', scorer: 'home', scoring: { points: 6 }, end: 105, homeScore: 6, awayScore: 7 })
    // missing scores carry the last known ones
    expect(run).toMatchObject({ homeScore: 6, awayScore: 7, scoring: null })
  })

  it('keeps a field goal on its line of scrimmage', () => {
    const fg = fromFeed({ groups: [{ title: 'D', plays: [play('1', 'FG', { kind: 'field-goal', side: 'home', start: 75, end: 110, made: true })] }] }, 'football', TEAMS)
    expect(fg.plays[0]).toMatchObject({ start: 75, made: true })
  })

  it('places basketball shots from court feet at the attacking rim', () => {
    const feed = {
      groups: [
        {
          title: '1st Quarter',
          plays: [
            play('1', 'rim', { kind: 'layup', side: 'home', spot: { x: 25, y: 5.25 }, made: true, assisted: true, assister: { name: 'Josh Hart', jersey: '3', headshot: null } }, { clock: '11:00' }),
            play('2', 'corner', { kind: 'three', side: 'away', spot: { x: 0, y: 5 }, made: false }),
            play('3', 'ft', { kind: 'free-throw', side: 'home', spot: { x: 25, y: 0 }, made: true }),
            play('4', 'board', { kind: 'rebound', side: 'home', spot: null }),
            play('5', 'oboard', { kind: 'rebound', side: 'home', offensive: true, spot: null }),
            play('6', 'foul', { kind: 'foul', side: 'away', spot: null }),
          ],
        },
      ],
    }
    const [rim, corner, ft, board, oboard, foul] = fromFeed(feed, 'basketball', TEAMS).plays
    expect(rim.where).toBe('1st Quarter · 11:00')
    expect(rim.assisted).toBe(true)
    expect(corner.assisted).toBe(false)
    expect(rim.assister).toEqual({ name: 'Josh Hart', jersey: '3', headshot: null })
    expect(corner.assister).toBeNull()
    expect(oboard.offensive).toBe(true)
    expect(board.offensive).toBe(false)
    expect(rim.spot.x).toBeCloseTo(hoopFor('home').x)
    expect(rim.spot.y).toBeCloseTo(0.5)
    expect(corner.spot.x).toBeCloseTo(hoopFor('away').x)
    expect(corner.spot.y).toBeCloseTo(0.95)
    // free throws ignore ESPN's coordinate and stand at the line
    expect(ft.spot.x).toBeCloseTo(hoopFor('home').x - 0.1375)
    // a defensive board is at the rim the home team defends
    expect(board.spot.x).toBeLessThan(0.5)
    expect(oboard.spot.x).toBeGreaterThan(0.5)
    expect(foul.spot.x).toBeGreaterThan(0.5)
  })

  it('tells a rebound it follows a miss, skipping substitutions in between', () => {
    const shot = (id, kind, extra = {}) => play(id, kind, { kind, side: 'home', spot: null, made: false, ...extra })
    const board = (id) => play(id, 'board', { kind: 'rebound', side: 'away', spot: null })
    const sub = (id) => play(id, 'sub', { kind: 'substitution', side: 'away' })
    const feed = {
      groups: [
        { title: 'Q1', plays: [board('0'), shot('1', 'jumper'), board('2'), shot('3', 'layup', { blocked: true }), sub('4'), board('5')] },
        { title: 'Q2', plays: [shot('6', 'free-throw'), board('7'), shot('8', 'three', { made: true }), board('9'), shot('10', 'dunk'), play('11', 'foul', { kind: 'foul', side: 'away' }), board('12')] },
      ],
    }
    const { plays } = fromFeed(feed, 'basketball', TEAMS)
    // the feed can start mid-game; a make, or anything else in between, leaves no loose ball
    expect(plays.filter((p) => p.kind === 'rebound').map((p) => p.afterMiss)).toEqual([null, 'rim', 'block', 'rim', null, null])
    expect(plays.find((p) => p.kind === 'jumper').afterMiss).toBeUndefined()
  })

  it('aims baseball hits by direction and carries homers past the wall', () => {
    const feed = {
      groups: [
        {
          title: 'Top 1st Inning',
          plays: [
            play('1', 'single', { kind: 'single', side: 'away', field: 'right', fly: false, onBase: [true, false, false] }, { clock: null }),
            play('2', 'hr', { kind: 'home-run', side: 'away', field: 'center', fly: true, onBase: [false, false, false] }),
            play('3', 'out', { kind: 'out', side: 'away', field: null, onBase: [false, false, false] }),
          ],
        },
      ],
    }
    const [single, hr, out] = fromFeed(feed, 'baseball', TEAMS).plays
    expect(single).toMatchObject({ where: 'Top 1st Inning', hit: { x: 0.75, y: 0.3 }, onBase: [true, false, false] })
    expect(hr.hit.y).toBeLessThan(0.1)
    expect(out.hit).toEqual({ x: 0.4, y: 0.5 })
  })

  it('falls back to the team abbreviation for the side', () => {
    const feed = { groups: [{ title: 'Q1', plays: [play('1', 'x', null, { team: 'ATL' }), play('2', 'y', null)] }] }
    expect(fromFeed(feed, 'basketball', TEAMS).plays.map((p) => p.side)).toEqual(['home', 'away'])
  })
})

describe('reel', () => {
  const kinds = (...k) => k.map((kind) => ({ kind }))

  it('steps over substitutions, sending each listed play to the nearest animated one', () => {
    const plays = kinds('substitution', 'jumper', 'substitution', 'substitution', 'rebound', 'substitution')
    expect(reel(plays)).toEqual({ steps: [1, 4], stepOf: [0, 0, 1, 1, 1, 1] })
  })

  it('steps over every stoppage: timeouts, period ends and the coin toss', () => {
    const plays = kinds('coin-toss', 'kickoff', 'timeout', 'run', 'end-period', 'timeout', 'pass', 'end-period')
    expect(reel(plays)).toEqual({ steps: [1, 3, 6], stepOf: [0, 0, 1, 1, 2, 2, 2, 2] })
  })

  it('keeps every play when there is nothing to skip, or only stoppages', () => {
    expect(reel(kinds('run', 'other'))).toEqual({ steps: [0, 1], stepOf: [0, 1] })
    expect(reel(kinds('substitution', 'timeout'))).toEqual({ steps: [0, 1], stepOf: [0, 1] })
    expect(reel([])).toEqual({ steps: [], stepOf: [] })
  })
})
