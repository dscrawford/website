export const SPEEDS = [1, 2, 4]

export function initialReplay(count) {
  // Paused on the final play so the page opens on how the game ended
  return { index: Math.max(0, count - 1), count, playing: false, speed: 1, seekedAt: 0, landed: false }
}

const clampIndex = (i, count) => Math.max(0, Math.min(count - 1, i))

/// `seekedAt` bumps on every jump so the clock knows to restart the play;
/// `landed` is whether the current play's score has happened on screen yet
export function replayReducer(state, action) {
  const seek = (index) => ({ ...state, index: clampIndex(index, state.count), seekedAt: state.seekedAt + 1, landed: false })
  switch (action.type) {
    case 'toggle': {
      if (state.playing) return { ...state, playing: false }
      // Play from the top once the replay has run out
      const atEnd = state.index >= state.count - 1
      return { ...seek(atEnd ? 0 : state.index), playing: state.count > 0 }
    }
    case 'pause':
      return { ...state, playing: false }
    case 'seek':
      return seek(action.index)
    case 'next':
      return seek(state.index + 1)
    case 'prev':
      return seek(state.index - 1)
    case 'land':
      return { ...state, landed: true }
    case 'advance':
      // the clock finished a play
      if (state.index >= state.count - 1) return { ...state, playing: false }
      return { ...state, index: state.index + 1, landed: false }
    case 'speed':
      return SPEEDS.includes(action.speed) ? { ...state, speed: action.speed } : state
    case 'resize': {
      // live games grow: someone parked on the latest play keeps following it
      const following = !state.playing && state.index >= state.count - 1
      const index = following ? action.count - 1 : state.index
      return { ...state, count: action.count, index: clampIndex(index, action.count) }
    }
    default:
      return state
  }
}
