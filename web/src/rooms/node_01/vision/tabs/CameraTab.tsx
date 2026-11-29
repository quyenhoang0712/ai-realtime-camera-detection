import { useCallback, useEffect, useRef } from 'react'
import { Camera, CameraOff, Maximize2, Power, RefreshCw, SwitchCamera } from 'lucide-react'
import { translateEffectName, useVision } from '../VisionContext'

export function CameraTab() {
  const {
    t,
    webcam,
    facing,
    telemetry,
    expanded,
    setExpanded,
    playBlocked,
    retryPlay,
    registerCompositeCanvas,
  } = useVision()
  const canvasElRef = useRef<HTMLCanvasElement | null>(null)
  const { state, canSwitchCamera, start, stop, switchCamera } = webcam
  const requesting = state.status === 'requesting'
  const effectLabel = translateEffectName(telemetry.activeEffect, t)

  const attachCompositeCanvas = useCallback(
    (el: HTMLCanvasElement | null) => {
      if (el) {
        canvasElRef.current = el
        registerCompositeCanvas(el)
      } else {
        registerCompositeCanvas(null, canvasElRef.current)
        canvasElRef.current = null
      }
    },
    [registerCompositeCanvas],
  )

  useEffect(() => {
    return () => {
      registerCompositeCanvas(null, canvasElRef.current)
      canvasElRef.current = null
    }
  }, [registerCompositeCanvas])

  const stopProp = (e: { stopPropagation: () => void }) => e.stopPropagation()

  if (state.status === 'standby') {
    return (
      <div className="os-panel os-standby" onPointerDown={stopProp}>
        <p className="os-status-line">{t.camera.standbyTitle}</p>
        <p className="os-hint">{t.camera.standbyHint}</p>
        <div className="os-actions">
          <button type="button" className="os-btn os-btn-primary" onClick={() => void start()}>
            <Camera size={12} aria-hidden="true" />
            <span>{t.camera.initBtn}</span>
          </button>
          <button type="button" className="os-btn" onClick={() => setExpanded(true)}>
            <Maximize2 size={11} aria-hidden="true" />
            <span>{t.camera.openStudio}</span>
          </button>
        </div>
      </div>
    )
  }

  if (requesting) {
    return (
      <div className="os-panel os-standby" onPointerDown={stopProp}>
        <p className="os-status-line">{t.camera.awaitingTitle}</p>
        <p className="os-hint">{t.camera.awaitingHint}</p>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="os-panel os-standby" onPointerDown={stopProp}>
        <p className="os-status-line os-error">
          <CameraOff size={12} aria-hidden="true" /> {t.camera.errorPrefix}: {state.kind}
        </p>
        <p className="os-hint">{t.camera.errors[state.errorKey]}</p>
        <div className="os-actions">
          <button type="button" className="os-btn os-btn-primary" onClick={() => void start()}>
            <RefreshCw size={11} aria-hidden="true" />
            <span>{t.camera.retry}</span>
          </button>
          <button type="button" className="os-btn" onClick={() => setExpanded(true)}>
            <Maximize2 size={11} aria-hidden="true" />
            <span>{t.camera.studio}</span>
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="os-panel os-camera-live" onPointerDown={stopProp}>
      <div className="os-feed-frame">
        {!expanded ? (
          <canvas ref={attachCompositeCanvas} className="os-feed-canvas" aria-label="Live webcam preview on 3D monitor" />
        ) : (
          <div className="os-feed-mirrored-note">{t.camera.mirroredInStudio}</div>
        )}
        <span className="os-pill os-pill-live">
          <i aria-hidden="true" />
          {t.camera.live} {telemetry.renderFps > 0 ? `· ${telemetry.renderFps} fps` : ''}
        </span>
        {effectLabel && <span className="os-pill os-pill-effect">{effectLabel}</span>}
        {playBlocked && (
          <button type="button" className="os-btn os-btn-primary os-play-btn" onClick={retryPlay}>
            {t.camera.playStream}
          </button>
        )}
      </div>
      <div className="os-toolbar">
        <span className="os-meta">
          {t.pipeline.camLabel}: {facing === 'user' ? t.camera.front : t.camera.rear}
          {telemetry.inferenceFps > 0 ? ` · ${t.pipeline.infLabel} ${telemetry.inferenceFps} fps` : ''}
        </span>
        <div className="os-toolbar-btns">
          {canSwitchCamera && (
            <button type="button" className="os-btn" onClick={() => void switchCamera()} title={t.camera.flipCamera}>
              <SwitchCamera size={11} aria-hidden="true" />
              <span>{t.camera.flip}</span>
            </button>
          )}
          <button type="button" className="os-btn" onClick={() => setExpanded(true)}>
            <Maximize2 size={11} aria-hidden="true" />
            <span>{t.camera.expand}</span>
          </button>
          <button type="button" className="os-btn os-btn-danger" onClick={stop}>
            <Power size={11} aria-hidden="true" />
            <span>{t.camera.stop}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
