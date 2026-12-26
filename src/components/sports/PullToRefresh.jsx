import { useEffect, useRef, useState } from 'react'
import { isStandalone } from '../../hooks/useSportsApp.js'
import './PullToRefresh.css'

export const PULL_THRESHOLD = 70
const MAX_PULL = 110
// Finger travel is halved so the indicator trails the finger like native pull-to-refresh
const RESISTANCE = 0.5

// Installed apps run without browser chrome, so there's no reload button or
// native pull-to-refresh; this restores the gesture at the top of the page
export default function PullToRefresh({ onRefresh, enabled = isStandalone() }) {
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startY = useRef(null)
  const pullRef = useRef(0)

  useEffect(() => {
    if (!enabled || refreshing) return undefined
    const set = (d) => {
      pullRef.current = d
      setPull(d)
    }
    const onStart = (e) => {
      startY.current = window.scrollY <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null
    }
    const onMove = (e) => {
      if (startY.current === null) return
      set(Math.min(MAX_PULL, Math.max(0, (e.touches[0].clientY - startY.current) * RESISTANCE)))
    }
    const onEnd = () => {
      if (startY.current === null) return
      startY.current = null
      if (pullRef.current >= PULL_THRESHOLD) {
        setRefreshing(true)
        onRefresh()
      } else {
        set(0)
      }
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [enabled, refreshing, onRefresh])

  if (!enabled || (pull === 0 && !refreshing)) return null
  const armed = refreshing || pull >= PULL_THRESHOLD
  return (
    <div
      className={`pull-refresh${armed ? ' pull-refresh--armed' : ''}${refreshing ? ' pull-refresh--busy' : ''}`}
      style={{ transform: `translate(-50%, ${refreshing ? PULL_THRESHOLD : pull}px)` }}
      role="status"
      aria-label={refreshing ? 'Refreshing' : armed ? 'Release to refresh' : 'Pull to refresh'}
    >
      <span className="pull-refresh__icon" style={{ transform: `rotate(${armed ? 180 : (pull / PULL_THRESHOLD) * 180}deg)` }}>
        ↓
      </span>
    </div>
  )
}
