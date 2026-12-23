import { describe, it, expect } from 'vitest'
import { teamSides, teamColors, roster, footballScorer, footballInterceptor, footballReplay, basketballReplay, baseballReplay, replayFields } from './replay-fields.js'

// Shapes follow real ESPN summary payloads (NFL, NBA, college, MLB)
const HEADER = {
  competitions: [
    {
      competitors: [
        { id: '1', homeAway: 'home', team: { id: '1', abbreviation: 'ATL' } },
        { id: '8', homeAway: 'away', team: { id: '8', abbreviation: 'DET' } },
      ],
    },
  ],
}
const SIDES = teamSides(HEADER)

const athleteEntry = (id, displayName, href = `https://a.espncdn.com/i/headshots/nfl/players/full/${id}.png`) => ({
  athlete: { id, displayName, headshot: { href } },
})
const BOX = {
  players: [
    { statistics: [{ athletes: [athleteEntry('3046779', 'Jared Goff'), athleteEntry('4241389', 'Amon-Ra St. Brown'), athleteEntry('1', 'Jake Bates')] }] },
    { statistics: [{ athletes: [athleteEntry('4040', 'Kyle Hamilton')] }] },
    { statistics: [{ athletes: [athleteEntry('9', 'Evil Hacker', 'https://evil.example/x.png'), athleteEntry('3046779', 'Duplicate')] }] },
  ],
}

describe('teamSides', () => {
  it('maps team ids to home/away and ignores junk', () => {
    expect([...SIDES]).toEqual([
      ['1', 'home'],
      ['8', 'away'],
    ])
    expect(teamSides(null).size).toBe(0)
    expect(teamSides({ competitions: [{ competitors: [{ id: '3', homeAway: 'neutral' }] }] }).size).toBe(0)
  })
})

describe('teamColors', () => {
  const header = (home, away) => ({
    competitions: [{ competitors: [
      { homeAway: 'home', team: { id: '1', ...home } },
      { homeAway: 'away', team: { id: '2', ...away } },
    ] }],
  })

  it('reads each side\'s ESPN color and alternate as #hex', () => {
    expect(teamColors(header({ color: '5D76A9', alternateColor: '12173f' }, { color: 'e31837' }))).toEqual({
      home: { color: '#5d76a9', alternate: '#12173f' },
      away: { color: '#e31837', alternate: null },
    })
  })

  it('drops anything that is not a six-digit hex color', () => {
    const out = teamColors(header({ color: 'red; background:url(x)', alternateColor: '#abc' }, { color: 'fff' }))
    expect(out).toBeNull()
    expect(teamColors(null)).toBeNull()
  })
})

describe('roster', () => {
  it('keeps jersey numbers of up to three digits', () => {
    const box = (jersey) => ({ players: [{ statistics: [{ athletes: [{ athlete: { id: '1', displayName: 'A B', jersey } }] }] }] })
    expect(roster(box('35')).get('1').jersey).toBe('35')
    expect(roster(box('00')).get('1').jersey).toBe('00')
    expect(roster(box(7)).get('1').jersey).toBe('7')
    for (const bad of ['1234', '9a', '', '<b>', null]) expect(roster(box(bad)).get('1').jersey).toBeNull()
  })

  it('keeps the first entry per athlete and only ESPN-hosted headshots', () => {
    const players = roster(BOX)
    expect(players.get('3046779')).toEqual({ name: 'Jared Goff', headshot: 'https://a.espncdn.com/i/headshots/nfl/players/full/3046779.png', jersey: null })
    expect(players.get('9')).toEqual({ name: 'Evil Hacker', headshot: null, jersey: null })
    expect(roster(undefined).size).toBe(0)
    expect(roster({ players: [{ statistics: [{ athletes: [{ athlete: { id: 'x1', displayName: 'Bad Id' } }] }] }] }).size).toBe(0)
  })

  it('caps the roster size', () => {
    const many = Array.from({ length: 500 }, (_, i) => athleteEntry(String(i + 1), `P ${i}`))
    expect(roster({ players: [{ statistics: [{ athletes: many }] }] }).size).toBe(120)
  })
})

describe('footballScorer', () => {
  const players = roster(BOX)
  it('credits the receiver on a passing score and the first name otherwise', () => {
    expect(footballScorer('J.Goff pass short right to A.St. Brown for 12 yds, TOUCHDOWN', 'pass', players).name).toBe('Amon-Ra St. Brown')
    expect(footballScorer('J.Goff 1 yard run, TOUCHDOWN', 'run', players).name).toBe('Jared Goff')
    expect(footballScorer('J.Bates 45 yard field goal is GOOD', null, players).name).toBe('Jake Bates')
    expect(footballScorer('Nobody we know', null, players)).toBeNull()
    expect(footballScorer(null, null, players)).toBeNull()
  })
})

describe('footballInterceptor', () => {
  const players = roster(BOX)
  const PICK = 'J.Goff pass short right intended for A.St. Brown INTERCEPTED by K.Hamilton at BLT 30. K.Hamilton to BLT 45 for 15 yards'

  it('credits the defender named after INTERCEPTED by, not the passer or receiver', () => {
    expect(footballInterceptor(PICK, players).name).toBe('Kyle Hamilton')
    expect(footballInterceptor('Goff pass deep left intercepted by Kyle Hamilton at the 30', players).name).toBe('Kyle Hamilton')
  })

  it('falls back to an interceptor in the participants, only if they are on the roster', () => {
    const typed = [{ athlete: { id: '3046779' }, type: 'passer' }, { athlete: { id: '4040' }, type: 'interceptor' }]
    expect(footballInterceptor('J.Goff pass INTERCEPTED', players, typed).name).toBe('Kyle Hamilton')
    expect(footballInterceptor('INTERCEPTED by Nobody Known', players, [{ athlete: { id: '555' }, type: 'interceptor' }])).toBeNull()
    expect(footballInterceptor('J.Goff pass INTERCEPTED', players, [{ athlete: { id: '<x>' }, type: 'interceptor' }, null])).toBeNull()
    expect(footballInterceptor('J.Goff pass INTERCEPTED', players, 'nope')).toBeNull()
    expect(footballInterceptor(null, players)).toBeNull()
  })
})

describe('footballReplay', () => {
  const spot = (team, ytg, extra = {}) => ({ team: { id: team }, yardsToEndzone: ytg, ...extra })

  it('places plays on absolute yard lines from yardsToEndzone and possession', () => {
    // DET (away) 1st & 10 at its own 27 → 73; gains a yard back to 26
    const r = footballReplay({ type: { id: '24' }, start: spot('8', 73, { down: 1, distance: 10 }), end: spot('8', 74) }, SIDES)
    expect(r).toMatchObject({ kind: 'pass', side: 'away', start: 73, end: 74, down: 1, distance: 10, via: null })
    // ATL (home) at its own 18 → 18
    expect(footballReplay({ type: { id: '5' }, start: spot('1', 82), end: spot('1', 75) }, SIDES)).toMatchObject({ side: 'home', start: 18, end: 25 })
  })

  it('ends kickoffs with the receiving team and scores in the end zone', () => {
    expect(footballReplay({ type: { id: '53' }, start: spot('1', 65), end: spot('8', 73) }, SIDES)).toMatchObject({ kind: 'kickoff', start: 35, end: 73 })
    expect(footballReplay({ type: { id: '67' }, start: spot('8', 38), end: { yardLine: 0, yardsToEndzone: 0 } }, SIDES)).toMatchObject({ kind: 'touchdown', via: 'pass', end: -5 })
    expect(footballReplay({ type: { id: '68' }, start: spot('1', 3) }, SIDES)).toMatchObject({ via: 'run', end: 105 })
    expect(footballReplay({ type: { id: '59' }, start: spot('1', 20) }, SIDES)).toMatchObject({ kind: 'field-goal', made: true, end: 110 })
    expect(footballReplay({ type: { id: '60' }, start: spot('8', 30) }, SIDES)).toMatchObject({ made: false, end: -10 })
    expect(footballReplay({ type: { id: '70' } }, SIDES).kind).toBe('coin-toss')
  })

  it("takes type 36 as a pick six, returned into the defense's end zone", () => {
    // ATL (home) picked off at its own 30; DET (away) runs it back past yard 0
    const homePick = footballReplay({ type: { id: '36', text: 'Interception Return Touchdown' }, start: spot('1', 70), end: spot('8', 0) }, SIDES)
    expect(homePick).toMatchObject({ kind: 'interception', side: 'home', start: 30, end: -5, via: null })
    // DET (away) picked off at ATL's 40; ATL returns it past yard 100
    expect(footballReplay({ type: { id: '36' }, start: spot('8', 40), end: { yardsToEndzone: 0 } }, SIDES)).toMatchObject({ kind: 'interception', side: 'away', end: 105 })
    // a plain pick keeps the spot the return ended
    expect(footballReplay({ type: { id: '26' }, start: spot('1', 70), end: spot('8', 55) }, SIDES)).toMatchObject({ kind: 'interception', end: 55 })
  })

  it('rejects out-of-range numbers and unknown types', () => {
    const r = footballReplay({ type: { id: '999' }, start: spot('1', 500, { down: 9, distance: 10 }), end: spot('77', 10) }, SIDES)
    expect(r).toMatchObject({ kind: 'other', start: null, end: null, down: null, distance: null })
    expect(footballReplay(null, SIDES)).toMatchObject({ kind: 'other', side: null })
  })
})

describe('basketballReplay', () => {
  const shot = (type, extra = {}) => ({ type: { text: type }, team: { id: '8' }, shootingPlay: true, coordinate: { x: 25, y: 20 }, participants: [{ athlete: { id: '4251' } }], ...extra })

  it('classifies NBA and college shot types', () => {
    expect(basketballReplay(shot('Pullup Jump Shot'), SIDES).kind).toBe('jumper')
    expect(basketballReplay(shot('JumpShot', { pointsAttempted: 3 }), SIDES).kind).toBe('three')
    expect(basketballReplay(shot('Jump Shot', { text: 'X makes 26-foot three point jumper' }), SIDES).kind).toBe('three')
    expect(basketballReplay(shot('Running Dunk Shot'), SIDES).kind).toBe('dunk')
    expect(basketballReplay(shot('LayUpShot'), SIDES).kind).toBe('layup')
    expect(basketballReplay(shot('Free Throw - 1 of 2'), SIDES).kind).toBe('free-throw')
    expect(basketballReplay(shot('MadeFreeThrow'), SIDES).kind).toBe('free-throw')
  })

  it('keeps valid court feet, the shooter and make/block flags', () => {
    const r = basketballReplay(shot('Jump Shot', { scoringPlay: true }), SIDES)
    expect(r).toEqual({ kind: 'jumper', side: 'away', spot: { x: 25, y: 20 }, made: true, blocked: false, assisted: false, offensive: false, athleteId: '4251', assistId: null })
    // ESPN parks free throws at a sentinel coordinate
    expect(basketballReplay(shot('Free Throw - 1 of 1', { coordinate: { x: -214748340, y: -214748365 } }), SIDES).spot).toBeNull()
    expect(basketballReplay(shot('Jump Shot', { text: 'Tugler blocks Smith jumper' }), SIDES).blocked).toBe(true)
  })

  it('flags a made shot that someone assisted', () => {
    const made = (text) => basketballReplay(shot('Layup Shot', { scoringPlay: true, text }), SIDES).assisted
    expect(made('Jalen Brunson makes driving layup (Josh Hart assists)')).toBe(true)
    expect(made('Jalen Brunson makes driving layup')).toBe(false)
    // a miss has no assist, whatever the text says
    expect(basketballReplay(shot('Layup Shot', { text: 'X misses layup (Y assists)' }), SIDES).assisted).toBe(false)
  })

  it('takes the assister from the second participant of an assisted make', () => {
    const two = [{ athlete: { id: '3934672' } }, { athlete: { id: '4395725' } }]
    const made = (extra) =>
      basketballReplay(shot('Layup Shot', { scoringPlay: true, text: 'Jalen Brunson makes driving layup (Josh Hart assists)', participants: two, ...extra }), SIDES)
    expect(made()).toMatchObject({ athleteId: '3934672', assistId: '4395725' })
    // on a miss the second participant is the blocker, not a passer
    expect(made({ scoringPlay: false, text: 'Tugler blocks Brunson layup' }).assistId).toBeNull()
    expect(made({ text: 'Jalen Brunson makes driving layup' }).assistId).toBeNull()
    for (const bad of ['<b>', '12345678901234', 9, null]) {
      expect(made({ participants: [two[0], { athlete: { id: bad } }] }).assistId).toBeNull()
    }
    expect(made({ participants: [two[0]] }).assistId).toBeNull()
  })

  it('names the non-shot plays', () => {
    const play = (type) => basketballReplay({ type: { text: type }, team: { id: '1' } }, SIDES)
    expect(play('Offensive Rebound')).toMatchObject({ kind: 'rebound', offensive: true, made: null })
    expect(play('Defensive Rebound').offensive).toBe(false)
    expect(play('Bad Pass\nTurnover').kind).toBe('turnover')
    expect(play('Steal').kind).toBe('turnover')
    expect(play('Shooting Foul').kind).toBe('foul')
    expect(play('End Period').kind).toBe('end-period')
    expect(play('OfficialTVTimeOut').kind).toBe('timeout')
    expect(play('Substitution').kind).toBe('substitution')
    expect(play('Jumpball').kind).toBe('other')
  })
})

describe('baseballReplay', () => {
  const pa = (text, extra = {}) => ({ text, team: { id: '8' }, participants: [{ type: 'pitcher', athlete: { id: '1' } }, { type: 'batter', athlete: { id: '40810' } }], ...extra })

  it('reads the result, the direction and the batter', () => {
    expect(baseballReplay(pa('Aranda singled to right.', { onFirst: { athlete: { id: '40810' } } }), SIDES)).toEqual({
      kind: 'single',
      side: 'away',
      field: 'right',
      fly: false,
      onBase: [true, false, false],
      athleteId: '40810',
    })
    expect(baseballReplay(pa('Caminero homered to left center (402 feet).'), SIDES)).toMatchObject({ kind: 'home-run', field: 'left center', fly: true })
    expect(baseballReplay(pa('Smith doubled down the left field line.'), SIDES)).toMatchObject({ kind: 'double', field: 'left' })
    expect(baseballReplay(pa('Langeliers grounded out to third.'), SIDES)).toMatchObject({ kind: 'out', field: 'third', fly: false })
    expect(baseballReplay(pa('Caminero flied out to center.'), SIDES)).toMatchObject({ kind: 'out', fly: true })
    expect(baseballReplay(pa('Bolte struck out looking.'), SIDES)).toMatchObject({ kind: 'strikeout', field: null })
    expect(baseballReplay(pa('Jones walked.'), SIDES).kind).toBe('walk')
    expect(baseballReplay(pa('Aranda to second on wild pitch by Perkins.'), SIDES).kind).toBe('other')
    expect(baseballReplay(pa('x', { participants: null }), SIDES).athleteId).toBeNull()
  })
})

describe('replayFields', () => {
  it('dispatches by sport', () => {
    expect(replayFields('football', { type: { id: '5' } }, SIDES).kind).toBe('run')
    expect(replayFields('hockey', {}, SIDES)).toBeNull()
  })
})
