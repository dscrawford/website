import useAppUpdate from '../../hooks/useAppUpdate.js'
import PullToRefresh from './PullToRefresh.jsx'
import UpdateBanner from './UpdateBanner.jsx'

export default function AppUpdater() {
  const { updateAvailable, applyUpdate } = useAppUpdate()
  return (
    <>
      <PullToRefresh onRefresh={applyUpdate} />
      <UpdateBanner visible={updateAvailable} onUpdate={applyUpdate} />
    </>
  )
}
