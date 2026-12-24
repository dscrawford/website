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
      replay: expect.objectContaining({ kind: 'other', side: 'home' }),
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

describe('transformPlays: replay fields', () => {
  const boxscore = {
    players: [
      {
        statistics: [
          {
            athletes: [
              { athlete: { id: '4251', displayName: 'Paul George', jersey: '13', headshot: { href: 'https://a.espncdn.com/i/headshots/nba/players/full/4251.png' } } },
              { athlete: { id: '77', displayName: 'Amon-Ra St. Brown', headshot: { href: 'https://a.espncdn.com/77.png' } } },
              { athlete: { id: '78', displayName: 'Jared Goff' } },
              { athlete: { id: '79', displayName: 'Kyle Hamilton', jersey: '14', headshot: { href: 'https://a.espncdn.com/79.png' } } },
            ],
          },
        ],
      },
    ],
  }

  it("attaches the shooter's name and headshot as the face for the replay", () => {
    const shot = bbPlay('9', 1, 'Paul George makes 17-foot jumper', {
      type: { text: 'Pullup Jump Shot' },
      shootingPlay: true,
      scoringPlay: true,
      coordinate: { x: 30, y: 15 },
      participants: [{ athlete: { id: '4251' } }],
    })
    const out = transformPlays({ header, boxscore, plays: [shot] }, 'basketball')
    const { replay } = out.groups[0].plays[0]
    expect(replay).toMatchObject({ kind: 'jumper', side: 'away', spot: { x: 30, y: 15 }, made: true })
    expect(replay.player).toEqual({ name: 'Paul George', headshot: 'https://a.espncdn.com/i/headshots/nba/players/full/4251.png', jersey: '13' })
    expect(replay).not.toHaveProperty('athleteId')
    expect(Object.isFrozen(replay.player)).toBe(true)
  })

  it('resolves the assister with the roster, like the scorer', () => {
    const assisted = (id) =>
      bbPlay('9', 1, 'Paul George makes 17-foot jumper (Jared Goff assists)', {
        type: { text: 'Pullup Jump Shot' },
        shootingPlay: true,
        scoringPlay: true,
        participants: [{ athlete: { id: '4251' } }, { athlete: { id } }],
      })
    const replay = (id) => transformPlays({ header, boxscore, plays: [assisted(id)] }, 'basketball').groups[0].plays[0].replay
    expect(replay('78')).toMatchObject({ assisted: true, player: { name: 'Paul George', jersey: '13' }, assister: { name: 'Jared Goff', jersey: null } })
    expect(replay('78')).not.toHaveProperty('assistId')
    expect(replay('999').assister).toBeNull()
  })

  it('finds the football scorer in the play text, never on a safety', () => {
    const play = (id, typeId, text, extra = {}) => ({
      id,
      text,
      type: { id: typeId },
      period: { number: 1 },
      clock: { displayValue: '5:00' },
      start: { team: { id: '2' }, yardsToEndzone: 12, down: 2, distance: 5 },
      end: { team: { id: '2' }, yardsToEndzone: 0 },
      ...extra,
    })
    const drives = {
      previous: [
        {
          id: 'd1',
          team: { abbreviation: 'BOS' },
          plays: [
            play('1', '67', 'J.Goff pass short right to A.St. Brown for 12 yards, TOUCHDOWN', { scoringPlay: true, awayScore: 7 }),
            play('2', '20', 'J.Goff sacked in end zone, SAFETY', { scoringPlay: true, homeScore: 2 }),
            play('3', '5', 'J.Goff up the middle for 3 yards'),
          ],
        },
      ],
    }
    const plays = transformPlays({ header, boxscore, drives }, 'football').groups[0].plays
    expect(plays[0].replay).toMatchObject({ kind: 'touchdown', via: 'pass', side: 'away', start: 12, end: -5, player: { name: 'Amon-Ra St. Brown' } })
    expect(plays[1].replay.player).toBeNull()
    expect(plays[2].replay).toMatchObject({ kind: 'run', player: null })
  })

  it('puts the interceptor, not the passer, on a pick and on a pick six', () => {
    const pick = (id, scoringPlay) => ({
      id,
      text: 'J.Goff pass short right intended for A.St. Brown INTERCEPTED by K.Hamilton at BLT 30. K.Hamilton to BLT 45 for 15 yards',
      // ESPN types a pick six 36, "Interception Return Touchdown", with no participants
      type: { id: scoringPlay ? '36' : '26' },
      participants: [],
      scoringPlay,
      start: { team: { id: '2' }, yardsToEndzone: 40, down: 2, distance: 5 },
      end: { team: { id: '1' }, yardsToEndzone: 55 },
    })
    const drives = { previous: [{ id: 'd1', team: { abbreviation: 'DET' }, plays: [pick('1', false), pick('2', true)] }] }
    const [plain, six] = transformPlays({ header, boxscore, drives }, 'football').groups[0].plays
    expect(plain.replay).toMatchObject({ kind: 'interception', player: { name: 'Kyle Hamilton', jersey: '14' } })
    expect(six.replay).toMatchObject({ kind: 'interception', end: 105, player: { name: 'Kyle Hamilton' } })
    expect(six.scoring).toBe(true)
  })

  it('leaves replay null for sports without one', () => {
    const out = transformPlays({ header, plays: [bbPlay('1', 1, 'Faceoff won')] }, 'hockey')
    expect(out.groups[0].plays[0].replay).toBeNull()
  })
})

describe('transformPlays: team colors', () => {
  const shot = bbPlay('1', 1, 'Jumper')

  it('sends both teams’ uniform colors with the plays', () => {
    const colored = structuredClone(header)
    colored.competitions[0].competitors[0].team.color = '0076b6'
    colored.competitions[0].competitors[0].team.alternateColor = 'bbbbbb'
    const out = transformPlays({ header: colored, plays: [shot] }, 'basketball')
    expect(out.colors).toEqual({ home: { color: '#0076b6', alternate: '#bbbbbb' }, away: null })
    expect(Object.isFrozen(out.colors.home)).toBe(true)
  })

  it('leaves colors out when the feed has none', () => {
    expect(transformPlays({ header, plays: [shot] }, 'basketball')).not.toHaveProperty('colors')
  })
})
