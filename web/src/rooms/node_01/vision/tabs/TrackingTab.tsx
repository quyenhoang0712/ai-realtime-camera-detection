import { switches } from '../../../../camera/vision/gestures'
import { translateEffectName, useVision } from '../VisionContext'

export function TrackingTab() {
  const { lang, t, webcam, settings, toggleSetting, telemetry } = useVision()
  const active = webcam.state.status === 'live' && settings.tracking && telemetry.modelStatus === 'ready'
  const leftHands = telemetry.hands.filter(h => h.label === 'Left')
  const rightHands = telemetry.hands.filter(h => h.label === 'Right')
  const avgConfidence = telemetry.hands.length
    ? Math.round((telemetry.hands.reduce((sum, h) => sum + h.confidence, 0) / telemetry.hands.length) * 100)
    : null
  const effectLabel = translateEffectName(telemetry.activeEffect, t)

  const formatHands = (list: typeof leftHands) => {
    if (!active) return '—'
    if (!list.length) return t.tracking.notDetected
    const unit = lang === 'vi' ? t.camera.fingerPlural : t.camera.fingerPlural
    return list.map(h => `${h.fingers ?? '?'} ${h.fingers === 1 ? t.camera.fingerSingular : unit} (${Math.round(h.confidence * 100)}%)`).join(' / ')
  }

  return (
    <div className="os-panel os-scroll" onPointerDown={e => e.stopPropagation()}>
      <div className="os-grid">
        <div className="os-stat">
          <span className="os-stat-k">{t.tracking.handsDetected}</span>
          <strong className="os-stat-v">{active ? telemetry.hands.length : '—'}</strong>
        </div>
        <div className="os-stat">
          <span className="os-stat-k">{t.tracking.totalLandmarks}</span>
          <strong className="os-stat-v">{active ? `${telemetry.totalLandmarks} (${t.tracking.perHandSuffix})` : '—'}</strong>
        </div>
        <div className="os-stat">
          <span className="os-stat-k">{t.tracking.totalFingers}</span>
          <strong className="os-stat-v">{active ? (telemetry.totalFingers || '0') : '—'}</strong>
        </div>
        <div className="os-stat">
          <span className="os-stat-k">{t.tracking.trackingFps}</span>
          <strong className="os-stat-v">{active && telemetry.inferenceFps > 0 ? `${telemetry.inferenceFps} fps` : '—'}</strong>
        </div>
        <div className="os-stat">
          <span className="os-stat-k">{t.tracking.leftHand}</span>
          <strong className="os-stat-v">{formatHands(leftHands)}</strong>
        </div>
        <div className="os-stat">
          <span className="os-stat-k">{t.tracking.rightHand}</span>
          <strong className="os-stat-v">{formatHands(rightHands)}</strong>
        </div>
        <div className="os-stat">
          <span className="os-stat-k">{t.tracking.confidence}</span>
          <strong className="os-stat-v">{avgConfidence !== null ? `${avgConfidence}%` : '—'}</strong>
        </div>
        <div className="os-stat">
          <span className="os-stat-k">{t.tracking.gestureAr}</span>
          <strong className="os-stat-v">
            {active ? (effectLabel || (telemetry.hands.length ? t.camera.handDetected : t.tracking.none)) : '—'}
          </strong>
        </div>
      </div>

      <div className="os-switches" role="group" aria-label="Tracking and AR toggles">
        {switches.map(item => (
          <button
            key={item.id}
            type="button"
            className="os-toggle"
            aria-pressed={settings[item.id]}
            onClick={() => toggleSetting(item.id)}
          >
            <span>{t.camera.switches[item.id]}</span>
            <kbd>{item.key}</kbd>
          </button>
        ))}
      </div>
    </div>
  )
}
