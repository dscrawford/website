// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react'
import PlayByPlay from '../PlayByPlay.jsx'
import { SPORTS } from '../surfaces.js'
import { PAUSE_KEY } from '../pauseSetting.js'

const GAME = { id: '9', homeTeam: { abbreviation: 'KC', logo: null }, awayTeam: { abbreviation: 'BUF', logo: null } }

const fb = (id, clock, team, text, replay, extra = {}) => ({ id, clock, team, text, awayScore: 0, homeScore: 0, scoring: false, replay, ...extra })

const FEED = {
  groups: [
    {
      title: 'KC · Punt',
      subtitle: '1 play, 0 yards',
      plays: [fb('1', 'Q1 15:00', 'KC', 'KC K kicks off', { kind: 'kickoff', side: 'home', start: 35, end: 75 })],
    },
    {
      title: 'BUF · Touchdown',
      subtitle: '3 plays, 80 yards',
      plays: [
        fb('2', 'Q1 14:55', 'BUF', 'BUF RB runs for 5 yards', { kind: 'run', side: 'away', start: 75, end: 70, down: 1, distance: 10 }),
        fb('3', 'Q2 3:10', 'BUF', 'BUF QB pass for a TOUCHDOWN', { kind: 'touchdown', via: 'pass', side: 'away', start: 20, end: -5, player: { name: 'J. Cook', headshot: 'https://a.espncdn.com/cook.png' } }, { scoring: true, awayScore: 7 }),
      ],
    },
    {
      title: 'KC · Field Goal',
      subtitle: null,
      plays: [fb('4', 'Q2 0:02', 'KC', 'KC K 40 yd field goal is GOOD', { kind: 'field-goal', side: 'home', start: 70, end: 110, made: true }, { scoring: true, awayScore: 7, homeScore: 3 })],
    },
  ],
}

function renderPbp(props = {}) {
  return render(<PlayByPlay feed={FEED} sport="football" game={GAME} {...props} />)
}

const current = () => screen.getByRole('list', { name: 'Plays' }).querySelector('[aria-current="true"]')

describe('PlayByPlay', () => {
  let frames
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    // Manual animation clock: tests step frames themselves
    frames = new Map()
    let id = 0
    vi.stubGlobal('requestAnimationFrame', (cb) => {
      frames.set(++id, cb)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (i) => frames.delete(i))
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const tick = (now) =>
    act(() => {
      const due = [...frames.values()]
      frames.clear()
      due.forEach((cb) => cb(now))
    })

  it('backs the canvas with 3x the surface pixels so photos stay sharp', () => {
    const { container } = renderPbp()
    const canvas = container.querySelector('canvas')
    expect([canvas.width, canvas.height]).toEqual([960 * 3, 407 * 3])
  })

  it('lists every play under its drive, opening on the last one', () => {
    renderPbp()
    const list = screen.getByRole('list', { name: 'Plays' })
    expect(within(list).getAllByRole('button')).toHaveLength(4)
    expect(list.textContent).toContain('BUF · Touchdown · 3 plays, 80 yards')
    expect(list.textContent).toContain('KC · Field Goal')
    expect(current().textContent).toContain('field goal')
    expect(screen.getByTestId('pbp-score').textContent).toBe('BUF 7 – KC 3')
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Replay: KC K 40 yd field goal is GOOD')
  })

  it('jumps to a play from the list and shows its score and clock', () => {
    renderPbp()
    fireEvent.click(screen.getByRole('button', { name: /runs for 5 yards/ }))
    expect(current().textContent).toContain('runs for 5 yards')
    expect(screen.getByTestId('pbp-score').textContent).toBe('BUF 0 – KC 0')
    expect(document.querySelector('.pbp-hud-clock').textContent).toBe('Q1 14:55')
  })

  it('steps with previous/next, disabling them at the ends', () => {
    renderPbp()
    expect(screen.getByRole('button', { name: 'Next play' }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Previous play' }))
    expect(current().textContent).toContain('TOUCHDOWN')
    fireEvent.change(screen.getByRole('slider', { name: 'Replay position' }), { target: { value: '0' } })
    expect(current().textContent).toContain('kicks off')
    expect(screen.getByRole('button', { name: 'Previous play' }).disabled).toBe(true)
  })

  it('plays through the game on the animation clock and stops at the end', () => {
    renderPbp()
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    expect(screen.getByRole('button', { name: 'Pause replay' })).toBeTruthy()
    expect(current().textContent).toContain('kicks off')
    tick(0)
    tick(1000)
    expect(current().textContent).toContain('kicks off')
    tick(2400) // the run over from the last play, then the kickoff
    expect(current().textContent).toContain('runs for 5 yards')
    // faster speed shortens each play
    fireEvent.click(screen.getByRole('button', { name: '4×' }))
    expect(screen.getByRole('button', { name: '4×' }).getAttribute('aria-pressed')).toBe('true')
    tick(5000)
    tick(5600)
    expect(current().textContent).toContain('TOUCHDOWN')
    // 0.8s of touchdown at 4x, then at least 1.8s on the score
    tick(6000)
    tick(9000)
    expect(current().textContent).toContain('field goal')
    tick(10000)
    tick(13000)
    expect(current().textContent).toContain('field goal')
    expect(screen.getByRole('button', { name: 'Play replay' })).toBeTruthy()
  })

  it('holds on a score long enough to read it, even at 4x', () => {
    renderPbp()
    fireEvent.click(screen.getByRole('button', { name: /runs for 5 yards/ }))
    fireEvent.click(screen.getByRole('button', { name: '4×' }))
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    tick(0)
    tick(600)
    expect(current().textContent).toContain('TOUCHDOWN')
    tick(1000)
    tick(1800) // 180ms handoff and the 800ms play; the hold keeps it up
    tick(3500)
    expect(current().textContent).toContain('TOUCHDOWN')
    tick(3800)
    expect(current().textContent).toContain('field goal')
  })

  it("keeps the score hidden until the play scores, then flags it", () => {
    renderPbp()
    fireEvent.click(screen.getByRole('button', { name: /runs for 5 yards/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    tick(0)
    tick(2100) // onto the touchdown
    tick(2200)
    const score = screen.getByTestId('pbp-score')
    tick(2600)
    expect(score.textContent).toBe('BUF 0 – KC 0')
    expect(score.className).not.toContain('pbp-hud-score--scored')
    tick(2200 + 715 + 3200 * 0.7) // after the run back to the snap
    expect(score.textContent).toBe('BUF 7 – KC 0')
    expect(score.className).toContain('pbp-hud-score--scored')
    // paused shows the outcome straight away
    fireEvent.click(screen.getByRole('button', { name: 'Next play' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pause replay' }))
    expect(score.textContent).toBe('BUF 7 – KC 3')
  })

  it('lets the user skip a hold or pause during it', () => {
    renderPbp()
    fireEvent.click(screen.getByRole('button', { name: /TOUCHDOWN/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    tick(0)
    tick(4000) // in the hold
    fireEvent.click(screen.getByRole('button', { name: 'Pause replay' }))
    tick(99999)
    expect(current().textContent).toContain('TOUCHDOWN')
    fireEvent.click(screen.getByRole('button', { name: 'Next play' }))
    expect(current().textContent).toContain('field goal')
  })

  it('holds on scores under reduced motion too', () => {
    window.matchMedia = () => ({ matches: true })
    renderPbp()
    fireEvent.click(screen.getByRole('button', { name: /TOUCHDOWN/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    tick(0)
    expect(screen.getByTestId('pbp-score').textContent).toBe('BUF 7 – KC 0')
    tick(3300)
    expect(current().textContent).toContain('TOUCHDOWN')
    tick(5700)
    expect(current().textContent).toContain('field goal')
    delete window.matchMedia
  })

  it('pauses on demand', () => {
    renderPbp()
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pause replay' }))
    tick(0)
    tick(99999)
    expect(current().textContent).toContain('kicks off')
  })

  it('jumps straight to outcomes when the user prefers reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    window.matchMedia = globalThis.matchMedia
    renderPbp()
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    tick(0)
    tick(2000)
    expect(current().textContent).toContain('runs for 5 yards')
    delete window.matchMedia
  })

  it('filters to scoring plays and back', () => {
    renderPbp()
    expect(screen.getByRole('button', { name: 'All plays' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Scoring' }))
    const items = within(screen.getByRole('list', { name: 'Plays' })).getAllByRole('button')
    expect(items).toHaveLength(2)
    expect(items[0].textContent).toContain('BUF 7 – KC 0')
    fireEvent.click(screen.getByRole('button', { name: 'All plays' }))
    expect(within(screen.getByRole('list', { name: 'Plays' })).getAllByRole('button')).toHaveLength(4)
  })

  it('follows new plays from a live game while parked on the latest', () => {
    const { rerender } = renderPbp()
    const more = { groups: [...FEED.groups, { title: 'BUF · Punt', plays: [fb('5', 'Q2 0:00', 'BUF', 'BUF P punts 40 yards', { kind: 'punt', side: 'away', start: 70, end: 30 })] }] }
    rerender(<PlayByPlay feed={more} sport="football" game={GAME} />)
    expect(current().textContent).toContain('punts 40 yards')
  })

  it('keeps animating the current play through live polls that bring the same plays', () => {
    const { rerender } = renderPbp()
    fireEvent.click(screen.getByRole('button', { name: /TOUCHDOWN/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    // a live game page refetches every few seconds: fresh objects, same content
    for (let now = 0; now <= 12000; now += 250) {
      if (now % 1000 === 0) rerender(<PlayByPlay feed={structuredClone(FEED)} sport="football" game={GAME} />)
      tick(now)
    }
    expect(current().textContent).toContain('field goal')
  })

  it('restarts the current play when a poll changes it', () => {
    const { rerender } = renderPbp()
    fireEvent.click(screen.getByRole('button', { name: /TOUCHDOWN/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
    tick(0)
    tick(4000)
    const reviewed = structuredClone(FEED)
    reviewed.groups[1].plays[1].replay.start = 30
    rerender(<PlayByPlay feed={reviewed} sport="football" game={GAME} />)
    tick(5000)
    tick(9000) // would have finished without the restart
    expect(current().textContent).toContain('TOUCHDOWN')
  })

  it('keeps the current play scrolled into view inside the list', () => {
    renderPbp()
    const list = screen.getByRole('list', { name: 'Plays' })
    Object.defineProperty(list, 'clientHeight', { value: 50, configurable: true })
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get() { return this.tagName === 'BUTTON' ? 400 : 0 } })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 20 })
    fireEvent.click(screen.getByRole('button', { name: 'Previous play' }))
    expect(list.scrollTop).toBe(400 - 25 + 10)
    delete HTMLElement.prototype.offsetTop
    delete HTMLElement.prototype.offsetHeight
  })

  it('renders nothing for other sports and says when plays are loading or missing', () => {
    const { container, unmount } = renderPbp({ sport: 'hockey' })
    expect(container.innerHTML).toBe('')
    unmount()
    const again = renderPbp({ feed: null, loading: true })
    expect(screen.getByText('Loading play-by-play...')).toBeTruthy()
    again.unmount()
    renderPbp({ feed: null })
    expect(screen.getByText('Play-by-play not available yet.')).toBeTruthy()
  })

  it('loads team logos and art for the canvas', () => {
    const made = []
    vi.stubGlobal(
      'Image',
      class {
        set src(v) {
          made.push(v)
          this.complete = true
          this.naturalWidth = 1
          this.onload?.()
        }
      }
    )
    renderPbp({ game: { ...GAME, homeTeam: { abbreviation: 'KC', logo: 'https://a.espncdn.com/kc.png' } } })
    expect(made).toEqual(expect.arrayContaining([SPORTS.football.surface.src, SPORTS.football.sprite.src, 'https://a.espncdn.com/kc.png']))
    fireEvent.click(screen.getByRole('button', { name: /TOUCHDOWN/ }))
    expect(made).toContain('https://a.espncdn.com/cook.png')
  })

  describe('with substitutions and other stoppages', () => {
    const NBA = { id: '7', homeTeam: { abbreviation: 'DET', logo: null }, awayTeam: { abbreviation: 'BOS', logo: null } }
    const bk = (id, text, kind, extra = {}) => ({ id, clock: '11:00', team: 'BOS', text, awayScore: 0, homeScore: 0, scoring: false, replay: { kind, side: 'away', spot: { x: 25, y: 10 }, made: null }, ...extra })
    const SUBS = {
      groups: [
        {
          title: '1st Quarter',
          plays: [
            bk('1', 'Derrick White defensive rebound', 'rebound'),
            bk('2', 'Sam Hauser enters the game for Jaylen Brown', 'substitution'),
            bk('3', 'Ausar Thompson enters the game for Ron Holland', 'substitution'),
            bk('4', 'Jayson Tatum makes 26-foot three point jumper', 'three', { scoring: true, awayScore: 3 }),
            bk('5', 'Payton Pritchard enters the game for Jayson Tatum', 'substitution', { awayScore: 3 }),
          ],
        },
      ],
    }
    const renderSubs = () => render(<PlayByPlay feed={SUBS} sport="basketball" game={NBA} />)
    const slider = () => screen.getByRole('slider', { name: 'Replay position' })

    it('still lists substitutions but leaves them out of the replay', () => {
      renderSubs()
      expect(within(screen.getByRole('list', { name: 'Plays' })).getAllByRole('button')).toHaveLength(5)
      expect(slider().max).toBe('1')
      expect(current().textContent).toContain('three point jumper')
      expect(screen.getByRole('button', { name: 'Next play' }).disabled).toBe(true)
      fireEvent.click(screen.getByRole('button', { name: 'Previous play' }))
      expect(current().textContent).toContain('defensive rebound')
      expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Replay: Derrick White defensive rebound')
    })

    it('plays straight from one real play to the next', () => {
      renderSubs()
      fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
      expect(current().textContent).toContain('defensive rebound')
      tick(0)
      tick(5000)
      expect(current().textContent).toContain('three point jumper')
    })

    it('marks where the ball and the actor are on every painted frame, for tests to read', () => {
      const { container } = renderSubs()
      const canvas = container.querySelector('canvas')
      // paused on the three: its outcome, the miss lying off the rim
      const [x, y, lift] = canvas.dataset.ball.split(',').map(Number)
      expect(x).toBeLessThan(0.2)
      expect(y).toBeGreaterThan(0)
      expect(lift).toBeCloseTo(0, 2)
      expect(canvas.dataset.pose).toBe('shoot')
      fireEvent.click(screen.getByRole('button', { name: 'Previous play' }))
      fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
      tick(0)
      const seen = new Set()
      for (let ms = 0; ms < 2600; ms += 50) {
        tick(ms)
        expect(canvas.dataset.ball).toMatch(/^[\d.]+,[\d.]+,-?[\d.]+$/)
        seen.add(canvas.dataset.pose)
      }
      // the rebounder runs in and leaps for it
      expect(seen).toContain('run')
      expect(seen).toContain('rebound')
    })

    it('goes on to the rebound as soon as a miss is on the floor, not after a pause', () => {
      vi.stubGlobal('matchMedia', () => ({ matches: true })) // no handoff run-over to time around
      const shot = bk('1', 'Jayson Tatum misses 26-foot three point jumper', 'three')
      shot.replay.made = false
      render(<PlayByPlay feed={{ groups: [{ title: '1st Quarter', plays: [shot, bk('2', 'Derrick White defensive rebound', 'rebound')] }] }} sport="basketball" game={NBA} />)
      fireEvent.click(screen.getByRole('button', { name: /misses 26-foot/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
      tick(0)
      tick(1300)
      expect(current().textContent).toContain('misses')
      tick(1400) // the full play would run 1700ms
      expect(current().textContent).toContain('defensive rebound')
    })

    describe('pausing after scores and fouls', () => {
      const made = bk('1', 'Jayson Tatum makes 26-foot three point jumper', 'three', { scoring: true, awayScore: 3 })
      made.replay.made = true
      const foul = bk('1', 'Jalen Duren shooting foul', 'foul')
      const renderPair = (first) =>
        render(<PlayByPlay feed={{ groups: [{ title: '1st Quarter', plays: [first, bk('2', 'Derrick White defensive rebound', 'rebound')] }] }} sport="basketball" game={NBA} />)
      const play = (name) => {
        fireEvent.click(screen.getByRole('button', { name }))
        fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
        tick(0)
      }
      const pauseSlider = () => screen.getByRole('slider', { name: 'Pause after scores and fouls' })

      beforeEach(() => {
        localStorage.clear()
        vi.stubGlobal('matchMedia', () => ({ matches: true })) // no handoff run-over to time around
      })
      afterEach(() => localStorage.clear())

      it('moves on half a second after a basket drops', () => {
        renderPair(made)
        play(/makes 26-foot/)
        tick(3200 * 0.6 + 480)
        expect(current().textContent).toContain('makes 26-foot')
        tick(3200 * 0.6 + 520)
        expect(current().textContent).toContain('defensive rebound')
      })

      it('moves on half a second after the whistle on a foul', () => {
        renderPair(foul)
        play(/shooting foul/)
        tick(1000)
        expect(current().textContent).toContain('shooting foul')
        tick(1150) // the full play would run 1700ms
        expect(current().textContent).toContain('defensive rebound')
      })

      it('lets the pause be set under advanced settings, and remembers it', () => {
        renderPair(made)
        fireEvent.click(screen.getByText('Advanced settings'))
        expect(pauseSlider().value).toBe('500')
        fireEvent.change(pauseSlider(), { target: { value: '1500' } })
        expect(pauseSlider().getAttribute('aria-valuetext')).toBe('1.5 seconds')
        expect(localStorage.getItem(PAUSE_KEY)).toBe('1500')
        play(/makes 26-foot/)
        tick(3200 * 0.6 + 1400)
        expect(current().textContent).toContain('makes 26-foot')
        tick(3200 * 0.6 + 1550)
        expect(current().textContent).toContain('defensive rebound')
        cleanup()
        renderPair(made)
        expect(pauseSlider().value).toBe('1500')
      })

      it('only offers the setting for basketball', () => {
        renderPbp()
        expect(screen.queryByText('Advanced settings')).toBeNull()
      })
    })

    it('sends a click on a substitution to the next play it leads into', () => {
      renderSubs()
      fireEvent.click(screen.getByRole('button', { name: /Sam Hauser enters/ }))
      expect(current().textContent).toContain('three point jumper')
      fireEvent.click(screen.getByRole('button', { name: /Payton Pritchard enters/ }))
      expect(current().textContent).toContain('three point jumper')
      expect(screen.getByTestId('pbp-score').textContent).toBe('BOS 3 – DET 0')
    })

    it('steps over timeouts and the end of a period the same way', () => {
      const STOPS = {
        groups: [
          { title: '1st Quarter', plays: [bk('1', 'Derrick White defensive rebound', 'rebound'), bk('2', 'Official TV timeout', 'timeout'), bk('3', 'End of the 1st Quarter', 'end-period')] },
          { title: '2nd Quarter', plays: [bk('4', 'Celtics Full timeout', 'timeout'), bk('5', 'Jayson Tatum makes 26-foot three point jumper', 'three', { scoring: true, awayScore: 3 })] },
        ],
      }
      render(<PlayByPlay feed={STOPS} sport="basketball" game={NBA} />)
      expect(within(screen.getByRole('list', { name: 'Plays' })).getAllByRole('button')).toHaveLength(5)
      expect(slider().max).toBe('1')
      fireEvent.click(screen.getByRole('button', { name: /Official TV timeout/ }))
      expect(current().textContent).toContain('three point jumper')
      fireEvent.click(screen.getByRole('button', { name: 'Previous play' }))
      fireEvent.click(screen.getByRole('button', { name: 'Play replay' }))
      tick(0)
      tick(5000)
      expect(current().textContent).toContain('three point jumper')
    })
  })
})
