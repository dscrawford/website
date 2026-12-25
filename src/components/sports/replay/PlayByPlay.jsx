import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { sportConfig } from './surfaces.js'
import { fromFeed, reel } from './fromFeed.js'
import { frameAt, handoffFrame, handoffDuration, playDuration, playStop, SCORE_AT } from './frame.js'
import { usePause, PAUSE_RANGE } from './pauseSetting.js'
import { drawReplay } from './drawReplay.js'
import { teamKits, kitSprite } from './kit.js'
import { replayReducer, initialReplay, SPEEDS } from './replayState.js'
import './PlayByPlay.css'

// Canvas pixels per surface pixel: the pixel art scales up cleanly and the
// headshots get enough pixels to stay sharp when the canvas is stretched
const RES = 3

function useImage(src) {
  const [loaded, setLoaded] = useState(null)
  useEffect(() => {
    if (!src || typeof Image === 'undefined') return undefined
    let live = true
    const img = new Image()
    img.onload = () => live && setLoaded({ src, img })
    img.src = src
    return () => {
      live = false
    }
  }, [src])
  return src && loaded?.src === src ? loaded.img : null
}

// SVG rather than ⏮/⏸ glyphs: those render as tofu where no font has them
const ICONS = {
  prev: 'M6 5h2v14H6zM20 5v14L9 12z',
  next: 'M16 5h2v14h-2zM4 5v14l11-7z',
  play: 'M7 4v16l13-8z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
}

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} fill="currentColor" />
    </svg>
  )
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

// Polls rebuild every play; an unchanged one keeps its identity so the
// replay doesn't restart it (a live game refetches every 5s)
function useSame(value) {
  const key = JSON.stringify(value ?? null)
  return useMemo(() => JSON.parse(key), [key])
}

function ReplayCanvas({ sport, plays, state, dispatch, teams, logos, feedColors, pause }) {
  const cfg = sportConfig(sport)
  const canvasRef = useRef(null)
  const play = useSame(plays[state.index])
  const prev = useSame(plays[state.index - 1])
  const surface = useImage(cfg.surface.src)
  const sprite = useImage(cfg.sprite.src)
  const kitMask = useImage(cfg.sprite.kit)
  const hoop = useImage(cfg.hoop?.src)
  const homeLogo = useImage(logos.home)
  const awayLogo = useImage(logos.away)
  const headshot = useImage(play?.player?.headshot)
  const sameColors = useSame(feedColors)
  const pauseRef = useRef(pause)
  useLayoutEffect(() => {
    pauseRef.current = pause
  }, [pause])
  const kits = useMemo(() => teamKits(teams.home, teams.away, sameColors ?? undefined), [teams.home, teams.away, sameColors])
  const colors = useMemo(() => ({ home: kits.home.primary, away: kits.away.primary }), [kits])
  // each side's strip is repainted once, not every frame
  const kitSprites = useMemo(
    () => ({ home: kitSprite(sprite, kitMask, kits.home), away: kitSprite(sprite, kitMask, kits.away) }),
    [sprite, kitMask, kits]
  )

  const images = useMemo(
    () => ({ surface, sprite, kits: kitSprites, hoop, headshot, logos: { home: homeLogo, away: awayLogo } }),
    [surface, sprite, kitSprites, hoop, headshot, homeLogo, awayLogo]
  )

  // What a frame is drawn with, read at paint time: an image arriving
  // mid-play shows up on the next frame instead of restarting the play
  const look = useMemo(() => ({ sport, cfg, images, side: play?.side, teams, colors, kits, scale: RES }), [sport, cfg, images, play?.side, teams, colors, kits])
  const lookRef = useRef(look)
  // The last frame drawn, so the next play's players can run on from there
  const last = useRef(null)
  const paint = useRef(null)
  useLayoutEffect(() => {
    lookRef.current = look
    paint.current = (frame) => {
      const canvas = canvasRef.current
      drawReplay(canvas?.getContext?.('2d'), { ...lookRef.current, frame })
      if (frame?.players) last.current = { players: frame.players, ball: frame.ball }
      // what was just drawn, for end-to-end tests to check against the pixels
      if (canvas) {
        const { ball, actor } = frame ?? {}
        canvas.dataset.ball = ball ? [ball.x, ball.y, ball.lift ?? 0].map((v) => v.toFixed(4)).join(',') : ''
        canvas.dataset.pose = actor?.pose ?? ''
      }
    }
  }, [look])

  // Paused (or reduced-motion) plays show their outcome
  useEffect(() => {
    if (state.playing && !prefersReducedMotion()) return
    paint.current(frameAt(sport, play, 1, prev))
  }, [sport, play, prev, state.playing, look])

  // The clock replays the play from the snap
  useEffect(() => {
    if (!state.playing) return undefined
    const reduced = prefersReducedMotion()
    const from = last.current
    const lead = reduced ? 0 : handoffDuration(sport, from, play) / state.speed
    const duration = playDuration(play) / state.speed
    let landed = false
    let raf = 0
    let start = null
    const step = (now) => {
      start ??= now
      const elapsed = now - start
      if (elapsed < lead) {
        paint.current(handoffFrame(sport, from, play, elapsed / lead))
        raf = requestAnimationFrame(step)
        return
      }
      const t = (elapsed - lead) / duration
      if (!reduced) paint.current(frameAt(sport, play, Math.min(1, t), prev))
      if (play?.scoring && !landed && (reduced || t >= SCORE_AT)) {
        landed = true
        dispatch({ type: 'land' })
      }
      // after a score, hold so it can be read; read each frame so a slider change applies mid-play
      const { end, hold } = playStop(sport, play, state.speed, pauseRef.current)
      if (elapsed >= lead + duration * end + hold) dispatch({ type: 'advance' })
      else raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [sport, play, prev, state.playing, state.speed, state.seekedAt, dispatch])

  return (
    <canvas
      ref={canvasRef}
      className="pbp-canvas"
      width={cfg.surface.width * RES}
      height={cfg.surface.height * RES}
      role="img"
      aria-label={play ? `Replay: ${play.text}` : 'Replay'}
    />
  )
}

const FILTERS = [
  { key: 'all', label: 'All plays' },
  { key: 'scoring', label: 'Scoring' },
]

function PlayList({ plays, groups, current, onSelect, teams, scoringOnly }) {
  const listRef = useRef(null)

  // Keep the current play in view without scrolling the page
  useEffect(() => {
    const list = listRef.current
    const item = list?.querySelector('[aria-current="true"]')
    if (!list || !item) return
    const top = item.offsetTop - list.offsetTop
    if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top - list.clientHeight / 2 + item.offsetHeight / 2
    }
  }, [current, scoringOnly])

  const rows = []
  let lastGroup = null
  plays.forEach((play, i) => {
    if (scoringOnly && !play.scoring) return
    if (play.group !== lastGroup) {
      lastGroup = play.group
      const group = groups[play.group]
      rows.push(
        <li key={`g${play.group}`} className="pbp-period" aria-hidden="true">
          {group?.title}
          {group?.subtitle && <span className="pbp-period-sub"> · {group.subtitle}</span>}
        </li>
      )
    }
    rows.push(
      <li key={play.id}>
        <button
          type="button"
          className={`pbp-play${play.scoring ? ' pbp-play--scoring' : ''}`}
          aria-current={i === current ? 'true' : undefined}
          onClick={() => onSelect(i)}
        >
          <span className="pbp-clock">{play.clock ?? ''}</span>
          <span className="pbp-team">{play.team ?? ''}</span>
          <span className="pbp-text">{play.text}</span>
          {play.scoring && (
            <span className="pbp-score">
              {teams.away} {play.awayScore} – {teams.home} {play.homeScore}
            </span>
          )}
        </button>
      </li>
    )
  })

  return (
    <ol className="pbp-list" ref={listRef} aria-label="Plays">
      {rows}
    </ol>
  )
}

export default function PlayByPlay({ feed, sport, game, loading = false }) {
  const teams = useMemo(
    () => ({ home: game?.homeTeam?.abbreviation ?? 'HOME', away: game?.awayTeam?.abbreviation ?? 'AWAY' }),
    [game?.homeTeam?.abbreviation, game?.awayTeam?.abbreviation]
  )
  // the list shows every play; the replay runs on `plays`, stoppages left out
  const { listed, groups, plays, steps, stepOf } = useMemo(() => {
    const feedPlays = fromFeed(feed, sport, teams)
    const { steps, stepOf } = reel(feedPlays.plays)
    return { listed: feedPlays.plays, groups: feedPlays.groups, plays: steps.map((i) => feedPlays.plays[i]), steps, stepOf }
  }, [feed, sport, teams])
  const [state, dispatch] = useReducer(replayReducer, plays.length, initialReplay)
  const [filter, setFilter] = useState('all')
  const [pause, setPause] = usePause()
  const logos = { home: game?.homeTeam?.logo, away: game?.awayTeam?.logo }

  useEffect(() => {
    dispatch({ type: 'resize', count: plays.length })
  }, [plays.length])

  if (!sportConfig(sport)) return null
  if (plays.length === 0) {
    return <p className="box-status">{loading ? 'Loading play-by-play...' : 'Play-by-play not available yet.'}</p>
  }

  const index = Math.min(state.index, plays.length - 1)
  const play = plays[index]
  // While a scoring play runs, keep the old score up until it lands
  const pending = state.playing && play.scoring && !state.landed
  const shown = pending ? (plays[index - 1] ?? { awayScore: 0, homeScore: 0 }) : play
  const justScored = state.playing && play.scoring && state.landed
  return (
    <section className="pbp" aria-label="Play-by-play replay">
      <div className="pbp-stage">
        <ReplayCanvas sport={sport} plays={plays} state={state} dispatch={dispatch} teams={teams} logos={logos} feedColors={feed?.colors} pause={pause} />
      </div>

      <div className="pbp-hud">
        <span className={`pbp-hud-score${justScored ? ' pbp-hud-score--scored' : ''}`} data-testid="pbp-score">
          {teams.away} {shown.awayScore} – {teams.home} {shown.homeScore}
        </span>
        <span className="pbp-hud-clock">{play.where}</span>
      </div>

      <div className="pbp-controls">
        <button type="button" className="pbp-btn" onClick={() => dispatch({ type: 'prev' })} aria-label="Previous play" disabled={state.index === 0}>
          <Icon name="prev" />
        </button>
        <button type="button" className="pbp-btn pbp-btn--main" onClick={() => dispatch({ type: 'toggle' })} aria-label={state.playing ? 'Pause replay' : 'Play replay'}>
          <Icon name={state.playing ? 'pause' : 'play'} />
        </button>
        <button type="button" className="pbp-btn" onClick={() => dispatch({ type: 'next' })} aria-label="Next play" disabled={state.index >= plays.length - 1}>
          <Icon name="next" />
        </button>
        <input
          className="pbp-scrub"
          type="range"
          min={0}
          max={plays.length - 1}
          value={state.index}
          onChange={(e) => dispatch({ type: 'seek', index: Number(e.target.value) })}
          aria-label="Replay position"
          aria-valuetext={`Play ${state.index + 1} of ${plays.length}`}
        />
        <div className="pbp-speeds" role="group" aria-label="Replay speed">
          {SPEEDS.map((s) => (
            <button key={s} type="button" className="pbp-btn pbp-speed" aria-pressed={state.speed === s} onClick={() => dispatch({ type: 'speed', speed: s })}>
              {s}×
            </button>
          ))}
        </div>
      </div>

      {sport === 'basketball' && (
        <details className="pbp-advanced">
          <summary>Advanced settings</summary>
          <label className="pbp-setting">
            <span>Pause after scores and fouls</span>
            <input
              type="range"
              min={PAUSE_RANGE.min}
              max={PAUSE_RANGE.max}
              step={PAUSE_RANGE.step}
              value={pause}
              onChange={(e) => setPause(Number(e.target.value))}
              aria-label="Pause after scores and fouls"
              aria-valuetext={`${pause / 1000} seconds`}
            />
            <output>{(pause / 1000).toFixed(1)}s</output>
          </label>
        </details>
      )}

      <div className="pbp-filters" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" className="pbp-btn pbp-filter" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
            {f.label}
          </button>
        ))}
      </div>
      <PlayList
        plays={listed}
        groups={groups}
        current={steps[index]}
        teams={teams}
        scoringOnly={filter === 'scoring'}
        onSelect={(i) => dispatch({ type: 'seek', index: stepOf[i] })}
      />
    </section>
  )
}
