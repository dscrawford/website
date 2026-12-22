import { useOnlineStatus } from '../../hooks/useSportsApp.js'
import './OfflineBanner.css'

export default function OfflineBanner() {
  const online = useOnlineStatus()
  if (online) return null
  return (
    <div className="offline-banner" role="status">
      You&apos;re offline. Scores will update when you reconnect.
    </div>
  )
}
