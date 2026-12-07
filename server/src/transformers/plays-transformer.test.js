import { describe, it, expect } from 'vitest'
import { transformPlays } from './plays-transformer.js'

const header = {
  competitions: [
    {
      competitors: [
        { homeAway: 'home', team: { id: '8', abbreviation: 'DET' } },
        { homeAway: 'away', team: { id: '2', abbreviation: 'BOS' } },
      ],
    },
  ],
}

function bbPlay(id, period, text, extra = {}) {
  return {
    id,
    text,
    period: { number: period, displayValue: `${period === 1 ? '1st' : '2nd'} Quarter` },
    clock: { displayValue: '11:11' },
    awayScore: 0,
    homeScore: 0,
    scoringPlay: false,
    team: { id: '2' },
    ...extra,
  }
}

describe('transformPlays: basketball', () => {
  it('groups plays by period with team, clock, score and scoring flag', () => {
    const out = transformPlays(
      {
        header,
        plays: [
          bbPlay('1', 1, 'Derrick White defensive rebound'),
          bbPlay('2', 1, 'Cade Cunningham makes layup', { team: { id: '8' }, scoringPlay: true, homeScore: 2 }),
          bbPlay('3', 2, 'Jaylen Brown makes 3pt', { scoringPlay: true, awayScore: 3, homeScore: 2 }),
        ],
      },
      'basketball'
    )
    expect(out.groups.map((g) => g.title)).toEqual(['1st Quarter', '2nd Quarter'])
    expect(out.groups[0].plays[1]).toEqual({
      id: '2',
      text: 'Cade Cunningham makes layup',
      clock: '11:11',
      team: 'DET',
      awayScore: 0,
      homeScore: 2,
      scoring: true,
    })
    expect(out.groups[0].plays[0].team).toBe('BOS')
    expect(out.groups[1].plays[0].scoring).toBe(true)
  })

  it('drops plays without text and sanitizes control characters', () => {
    const out = transformPlays(
      { plays: [bbPlay('1', 1, ''), bbPlay('2', 1, 'Jump‮ball'), { junk: true }, null] },
      'basketball'
    )
    expect(out.groups[0].plays).toHaveLength(1)
    expect(out.groups[0].plays[0].text).toBe('Jump ball')
    expect(out.groups[0].plays[0].team).toBeNull()
  })

  it('caps the number of plays kept, keeping the latest', () => {
    const plays = Array.from({ length: 1200 }, (_, i) => bbPlay(String(i), 1, `play ${i}`))
    const out = transformPlays({ plays }, 'basketball')
    const kept = out.groups.flatMap((g) => g.plays)
    expect(kept.length).toBeLessThanOrEqual(800)
    expect(kept.at(-1).text).toBe('play 1199')
  })

  it('returns null when there are no plays', () => {
    expect(transformPlays({}, 'basketball')).toBeNull()
    expect(transformPlays(null, 'basketball')).toBeNull()
    expect(transformPlays({ plays: 'nope' }, 'basketball')).toBeNull()
  })
})

describe('transformPlays: baseball', () => {
  const inning = (type, number, displayValue) => ({ type, number, displayValue })
  const raw = {
    header,
    plays: [
      { id: 'a', type: { type: 'start-inning' }, text: 'Top of the 1st inning', period: inning('Top', 1, '1st Inning') },
      { id: 'b', type: { type: 'start-batterpitcher' }, text: 'Montas pitches to Grisham', period: inning('Top', 1, '1st Inning') },
      { id: 'c', type: { type: 'strike-looking' }, text: 'Pitch 1 : Strike 1 Looking', period: inning('Top', 1, '1st Inning') },
      { id: 'd', type: { type: 'play-result' }, text: 'Grisham grounded out to pitcher.', period: inning('Top', 1, '1st Inning'), team: { id: '2' }, awayScore: 0, homeScore: 0 },
      { id: 'e', type: { type: 'end-batterpitcher' }, text: null, period: inning('Top', 1, '1st Inning') },
      { id: 'f', type: { type: 'stolen-base' }, text: 'Lindor stole second.', period: inning('Bottom', 1, '1st Inning'), team: { id: '8' } },
      { id: 'g', type: { type: 'play-result' }, text: 'Nimmo homered to right center.', period: inning('Bottom', 1, '1st Inning'), team: { id: '8' }, scoringPlay: true, homeScore: 1, awayScore: 0 },
      { id: 'h', type: { type: 'end-inning' }, text: 'End of the 1st inning', period: inning('Bottom', 1, '1st Inning') },
    ],
  }

  it('keeps at-bat results and baserunning, not pitches, and groups by half inning', () => {
    const out = transformPlays(raw, 'baseball')
    expect(out.groups.map((g) => g.title)).toEqual(['Top 1st Inning', 'Bottom 1st Inning'])
    expect(out.groups[0].plays.map((p) => p.text)).toEqual(['Grisham grounded out to pitcher.'])
    expect(out.groups[1].plays.map((p) => p.text)).toEqual([
      'Lindor stole second.',
      'Nimmo homered to right center.',
    ])
    expect(out.groups[1].plays[1].scoring).toBe(true)
    expect(out.groups[1].plays[1].clock).toBeNull()
  })
})

describe('transformPlays: football', () => {
  const fbPlay = (id, text, extra = {}) => ({
    id,
    text,
    period: { number: 1 },
    clock: { displayValue: '10:54' },
    awayScore: 0,
    homeScore: 0,
    scoringPlay: false,
    ...extra,
  })

  it('groups plays by drive, labelled with the offense and result', () => {
    const out = transformPlays(
      {
        header,
        drives: {
          previous: [
            {
              id: 'd1',
              team: { id: '8', abbreviation: 'DET' },
              displayResult: 'Punt',
              description: '4 plays, 12 yards, 2:04',
              isScore: false,
              plays: [fbPlay('p1', 'Pass short left for 17 yards')],
            },
            {
              id: 'd2',
              team: { id: '2', abbreviation: 'BOS' },
              displayResult: 'Touchdown',
              description: '6 plays, 75 yards, 3:10',
              isScore: true,
              plays: [
                fbPlay('p2', 'Run for 5 yards', { period: { number: 2 } }),
                fbPlay('p3', 'Pass for 70 yards, TOUCHDOWN', { period: { number: 2 }, scoringPlay: true, awayScore: 7 }),
              ],
            },
          ],
          // ESPN repeats the in-progress drive here
          current: { id: 'd2', plays: [] },
        },
      },
      'football'
    )
    expect(out.groups).toHaveLength(2)
    expect(out.groups[1]).toMatchObject({
      title: 'BOS · Touchdown',
      subtitle: '6 plays, 75 yards, 3:10',
      team: 'BOS',
    })
    expect(out.groups[0].plays[0]).toMatchObject({ team: 'DET', clock: 'Q1 10:54' })
    expect(out.groups[1].plays[1]).toMatchObject({ scoring: true, awayScore: 7, clock: 'Q2 10:54' })
  })

  it('credits a return touchdown to the team scoringPlays names, not the offense', () => {
    const out = transformPlays(
      {
        drives: {
          previous: [
            {
              id: 'd1',
              team: { abbreviation: 'TEX' },
              displayResult: 'Punt',
              plays: [fbPlay('p1', 'Punt 39 yards'), fbPlay('p2', 'Punt return 56 yards, TOUCHDOWN', { scoringPlay: true })],
            },
          ],
        },
        scoringPlays: [{ id: 'p2', team: { abbreviation: 'UGA' } }],
      },
      'football'
    )
    expect(out.groups[0].plays.map((p) => p.team)).toEqual(['TEX', 'UGA'])
  })

  it('labels overtime and includes a live current drive not yet in previous', () => {
    const out = transformPlays(
      {
        drives: {
          previous: [],
          current: {
            id: 'd9',
            team: { id: '8', abbreviation: 'DET' },
            plays: [fbPlay('p9', 'Kneel', { period: { number: 5 } })],
          },
        },
      },
      'football'
    )
    expect(out.groups[0].title).toBe('DET')
    expect(out.groups[0].plays[0].clock).toBe('OT 10:54')
  })
})
