import { usePublicControls } from '../../../config/publicControls'
import { VisionBridge, type VisionContextValue } from './VisionContext'
import { HandCamera } from './tabs/CameraTab'

export function MonitorOS({ vision, onHoverChange }: {
  vision: VisionContextValue
  onHoverChange?: (hovered: boolean) => void
}) {
  const { controls } = usePublicControls()
  return <VisionBridge value={vision}>
    <div className="monitor-os hand-monitor"
      onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}
      onMouseEnter={() => onHoverChange?.(true)} onMouseLeave={() => onHoverChange?.(false)}>
      {controls.vision_workspace === false
        ? <p>{vision.lang === 'vi' ? 'Camera ngoại tuyến' : 'Camera offline'}</p>
        : !vision.expanded && <HandCamera />}
    </div>
  </VisionBridge>
}
