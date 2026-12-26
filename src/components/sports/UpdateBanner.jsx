import './UpdateBanner.css'

export default function UpdateBanner({ visible, onUpdate }) {
  if (!visible) return null
  return (
    <button type="button" className="update-banner" onClick={onUpdate}>
      Update available · Tap to reload
    </button>
  )
}
