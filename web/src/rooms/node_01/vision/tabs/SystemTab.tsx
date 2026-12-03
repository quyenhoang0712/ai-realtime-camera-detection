import { SYSTEM_CONFIG } from '../../../../config/system'
import { getRoom } from '../../../registry'
import { useVision } from '../VisionContext'

export function SystemTab() {
  const { t, webcam, settings, telemetry, webglStatus } = useVision()
  const room = getRoom('node_01')
  const runtime = `${webglStatus} · ${typeof Worker !== 'undefined' ? t.system.worker : t.system.mainThread}`

  const rows: readonly [string, string][] = [
    [t.system.appVersion, SYSTEM_CONFIG.versionLabel],
    [t.system.activeNode, room.path],
    [t.system.runtime, runtime],
    [t.system.webgl, webglStatus],
    [t.system.cameraStatus, webcam.state.status],
    [t.system.modelStatus, settings.tracking ? telemetry.modelStatus : t.system.paused],
    [t.system.inferenceBackend, settings.tracking ? telemetry.backend : t.system.idle],
    [t.system.renderFps, telemetry.renderFps > 0 ? `${telemetry.renderFps} fps` : '—'],
    [t.system.inferenceFps, telemetry.inferenceFps > 0 ? `${telemetry.inferenceFps} fps` : '—'],
    [t.system.processingLatency, telemetry.latencyMs > 0 ? `${telemetry.latencyMs} ms` : '—'],
  ]

  return (
    <div className="os-panel os-scroll" onPointerDown={e => e.stopPropagation()}>
      <dl className="os-sys-table">
        {rows.map(([key, value]) => (
          <div key={key} className="os-sys-row">
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
