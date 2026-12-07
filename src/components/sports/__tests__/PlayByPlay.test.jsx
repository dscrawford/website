// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import PlayByPlay from '../PlayByPlay.jsx'

const play = (id, text, extra = {}) => ({
  id,
  text,
  clock: '11:11',
  team: 'BOS',
  awayScore: 0,
  homeScore: 0,
  scoring: false,
  ...extra,
})

const PLAYS = {
  groups: [
    {
      title: '1st Quarter',
      subtitle: null,
      team: null,
      plays: [
        play('1', 'White defensive rebound'),
        play('2', 'Cunningham makes layup', { team: 'DET', scoring: true, homeScore: 2 }),
      ],
    },
    {
      title: '2nd Quarter',
      subtitle: null,
      team: null,
      plays: [play('3', 'Brown bad pass'), play('4', 'Tatum makes 3pt', { scoring: true, awayScore: 3, homeScore: 2 })],
    },
  ],
}

const texts = () => screen.getAllByRole('listitem').map((li) => li.querySelector('.pbp-text').textContent)

describe('PlayByPlay', () => {
  afterEach(cleanup)

  it('renders nothing without plays', () => {
    const { container } = render(<PlayByPlay plays={null} />)
    expect(container.innerHTML).toBe('')
  })

  it('opens on scoring plays, with team, clock and score', () => {
    render(<PlayByPlay plays={PLAYS} />)
    expect(screen.getByRole('button', { name: 'Scoring' }).getAttribute('aria-pressed')).toBe('true')
    expect(texts()).toEqual(['Cunningham makes layup', 'Tatum makes 3pt'])
    const row = screen.getAllByRole('listitem')[1]
    expect(within(row).getByText('BOS')).toBeTruthy()
    expect(within(row).getByText('3-2')).toBeTruthy()
    expect(within(row).getByText('11:11')).toBeTruthy()
  })

  it('toggles to all plays and back', () => {
    render(<PlayByPlay plays={PLAYS} />)
    fireEvent.click(screen.getByRole('button', { name: 'All plays' }))
    expect(screen.getByRole('button', { name: 'All plays' }).getAttribute('aria-pressed')).toBe('true')
    expect(texts()).toHaveLength(4)
    expect(screen.getByRole('heading', { name: '1st Quarter' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Scoring' }))
    expect(texts()).toHaveLength(2)
  })

  it('shows the newest plays first while the game is live', () => {
    render(<PlayByPlay plays={PLAYS} live />)
    expect(texts()).toEqual(['Tatum makes 3pt', 'Cunningham makes layup'])
    const headings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)
    expect(headings).toEqual(['2nd Quarter', '1st Quarter'])
  })

  it('says so when nothing has scored yet', () => {
    render(<PlayByPlay plays={{ groups: [{ title: 'Q1', plays: [play('1', 'Jump ball')] }] }} />)
    expect(screen.getByText('No scoring plays yet.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'All plays' }))
    expect(texts()).toEqual(['Jump ball'])
  })

  it('shows a drive summary under its title', () => {
    render(
      <PlayByPlay
        plays={{
          groups: [
            { title: 'BOS · Touchdown', subtitle: '6 plays, 75 yards', team: 'BOS', plays: [play('1', 'Pass, TOUCHDOWN', { scoring: true, clock: 'Q2 1:02' })] },
          ],
        }}
      />
    )
    expect(screen.getByRole('heading', { name: 'BOS · Touchdown' })).toBeTruthy()
    expect(screen.getByText('6 plays, 75 yards')).toBeTruthy()
    expect(screen.getByText('Q2 1:02')).toBeTruthy()
  })
})
