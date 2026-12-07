import { memo, useMemo, useState } from 'react'
import './PlayByPlay.css'

const FILTERS = [
  { key: 'scoring', label: 'Scoring' },
  { key: 'all', label: 'All plays' },
]

function visibleGroups(groups, filter, live) {
  const out = []
  for (const group of groups) {
    const plays = filter === 'scoring' ? group.plays.filter((p) => p.scoring) : group.plays
    if (plays.length) out.push({ ...group, plays: live ? [...plays].reverse() : plays })
  }
  return live ? out.reverse() : out
}

function Play({ play }) {
  return (
    <li className={play.scoring ? 'pbp-play pbp-scoring' : 'pbp-play'}>
      <span className="pbp-clock">{play.clock ?? ''}</span>
      <span className="pbp-team">{play.team ?? ''}</span>
      <span className="pbp-text">{play.text}</span>
      {play.scoring && play.awayScore != null && play.homeScore != null && (
        <span className="pbp-score">{`${play.awayScore}-${play.homeScore}`}</span>
      )}
    </li>
  )
}

function PlayByPlay({ plays, live = false }) {
  const [filter, setFilter] = useState('scoring')
  const groups = useMemo(
    () => (plays?.groups ? visibleGroups(plays.groups, filter, live) : []),
    [plays, filter, live]
  )
  if (!plays?.groups?.length) return null

  return (
    <section className="pbp" aria-labelledby="pbp-title">
      <div className="pbp-header">
        <h3 id="pbp-title" className="pbp-title">PLAY-BY-PLAY</h3>
        <div className="pbp-filters">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className="pbp-filter"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {groups.length === 0 ? (
        <p className="pbp-empty">No scoring plays yet.</p>
      ) : (
        <div className="pbp-scroll">
          {groups.map((group, i) => (
            <div key={`${group.title}-${i}`} className="pbp-group">
              <h4 className="pbp-group-title">{group.title}</h4>
              {group.subtitle && <p className="pbp-group-subtitle">{group.subtitle}</p>}
              <ul className="pbp-list">
                {group.plays.map((play, j) => (
                  <Play key={play.id ?? j} play={play} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

export default memo(PlayByPlay)
