import { ArrowDown } from 'lucide-react'
import { useVision } from '../VisionContext'

export function PipelineTab() {
  const { t, webcam, settings, telemetry, pipelineStages } = useVision()
  const camStatus = webcam.state.status

  return (
    <div className="os-panel os-scroll" onPointerDown={e => e.stopPropagation()}>
      <div className="os-kv-row">
        <span>{t.pipeline.modelLabel}</span>
        <span>{t.pipeline.camLabel}: {camStatus}</span>
        <span>{t.pipeline.trackLabel}: {settings.tracking ? telemetry.modelStatus : t.system.paused}</span>
        <span>{t.pipeline.infLabel}: {telemetry.inferenceFps > 0 ? `${telemetry.inferenceFps} fps` : '—'}</span>
        <span>{t.pipeline.latLabel}: {telemetry.latencyMs > 0 ? `${telemetry.latencyMs} ms` : '—'}</span>
      </div>

      <ol className="os-pipeline" aria-label="Computer vision pipeline stages">
        {pipelineStages.map((stage, index) => (
          <li key={stage.id} className="os-pipe-item">
            <div className={`os-pipe-node state-${stage.state}`}>
              <span className="os-pipe-name">
                <i className="os-pipe-dot" aria-hidden="true" />
                {stage.label}
              </span>
              <span className="os-pipe-detail">{stage.detail}</span>
            </div>
            {index < pipelineStages.length - 1 && (
              <span className="os-pipe-arrow" aria-hidden="true">
                <ArrowDown size={10} />
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}
