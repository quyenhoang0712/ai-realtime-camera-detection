import { Suspense, lazy } from 'react'
import { useVision } from './VisionContext'

const DevTerminalModal = lazy(() => import('./workspaces/DevTerminalModal'))
const CVLibraryModal = lazy(() => import('./workspaces/CVLibraryModal'))
const PorscheGalleryModal = lazy(() => import('./workspaces/PorscheGalleryModal'))
const VehicleVisionModal = lazy(() => import('./workspaces/VehicleVisionModal'))
const JerseyFrameModal = lazy(() => import('./workspaces/JerseyFrameModal'))
const MusicPlayerModal = lazy(() => import('./workspaces/MusicPlayerModal'))
const ClockModal = lazy(() => import('./workspaces/ClockModal'))
const LightingModal = lazy(() => import('./workspaces/LightingModal'))
const CoffeeBreakModal = lazy(() => import('./workspaces/CoffeeBreakModal'))
const ChangelogModal = lazy(() => import('./workspaces/ChangelogModal'))
const HiddenArchiveModal = lazy(() => import('./workspaces/HiddenArchiveModal'))

export function WorkspaceHost({ onExitRoom }: { onExitRoom: () => void }) {
  const { activeWorkspace } = useVision()
  if (!activeWorkspace || activeWorkspace === 'vision_workspace') return null

  return (
    <Suspense fallback={null}>
      {activeWorkspace === 'dev_terminal' && <DevTerminalModal onExitRoom={onExitRoom} />}
      {activeWorkspace === 'cv_library' && <CVLibraryModal />}
      {activeWorkspace === 'porsche_gallery' && <PorscheGalleryModal />}
      {activeWorkspace === 'vehicle_vision' && <VehicleVisionModal />}
      {activeWorkspace === 'jersey_display' && <JerseyFrameModal />}
      {activeWorkspace === 'music_player' && <MusicPlayerModal />}
      {activeWorkspace === 'clock_panel' && <ClockModal />}
      {activeWorkspace === 'lighting_panel' && <LightingModal />}
      {activeWorkspace === 'coffee_break' && <CoffeeBreakModal />}
      {activeWorkspace === 'changelog' && <ChangelogModal />}
      {activeWorkspace === 'hidden_archive' && <HiddenArchiveModal />}
    </Suspense>
  )
}
