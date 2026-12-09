import { useCallback, useRef } from 'react'
import { ArrowLeft, Camera, CameraOff, Hand, Maximize, Minimize, Pause, Play } from 'lucide-react'
import { useVision } from '../VisionContext'
import '../studio.css'

export function HandCamera({ studio = false, native, onFullscreen, onLeave }: {
  studio?: boolean
  native?: boolean
  onFullscreen?: () => void
  onLeave?: () => void
}) {
  const { lang, t, webcam, registerCompositeCanvas, registerOverlayCanvas, telemetry, playBlocked, settings, toggleSetting, cameraFps, videoResolution, ghostNotice } = useVision()
  const register = studio ? registerOverlayCanvas : registerCompositeCanvas
  const previous = useRef<HTMLCanvasElement | null>(null)
  const attach = useCallback((canvas: HTMLCanvasElement | null) => {
    register(canvas, previous.current)
    previous.current = canvas
  }, [register])
  const { state, start, stop } = webcam
  const live = state.status === 'live'
  const message = state.status === 'error' ? t.camera.errors[state.errorKey]
    : state.status === 'requesting' ? t.camera.awaitingHint
    : live && playBlocked ? t.camera.playStream
    : live && telemetry.modelStatus === 'error' ? t.camera.trackingError : ''

  const vi = lang === 'vi'
  const cameraLabel = live ? (vi ? 'Tắt camera' : 'Stop camera') : (vi ? 'Bật camera' : 'Start camera')
  const cameraButton = <button type="button" className="hand-camera-button" disabled={state.status === 'requesting'}
    onClick={() => { if (live) stop(); else void start() }}>
    {studio && (live ? <CameraOff /> : <Camera />)}{cameraLabel}
  </button>
  return <div className="hand-camera">
    <div className="hand-viewport">
      {live && <canvas ref={attach} aria-label={lang === 'vi' ? 'Camera và khung xương bàn tay' : 'Camera and hand skeletons'} />}
      {message && <p role="status">{message}</p>}
      {studio && !message && ghostNotice && <span className="ghost-caption" role="status">
        {ghostNotice === 'active' ? 'GHOST MODE ACTIVE' : ghostNotice === 'background'
          ? (vi ? 'Bước ra khỏi khung hình để ghi nhận nền sạch.' : 'Step out of frame to capture a clean background.')
          : (vi ? 'WGP-01 · Không thể tách người trên thiết bị này.' : 'WGP-01 · Person segmentation unavailable.')}
      </span>}
    </div>
    {studio ? <>
      <header className="vision-header">
        <div className="vision-status">
          <button type="button" onClick={onLeave} aria-label={vi ? 'Về phòng lab' : 'Return to lab'} title={vi ? 'Về phòng lab' : 'Return to lab'}><ArrowLeft /></button>
          <span data-live={live}>{live ? 'CAMERA LIVE' : state.status === 'requesting' ? 'CAMERA …' : 'CAMERA OFF'}</span>
        </div>
        <div className="vision-brand"><strong>&gt;_ softlab</strong><small>VISION · GESTURE · INTERACTION</small></div>
        <div className="vision-metrics" aria-label={vi ? 'Độ phân giải và FPS camera' : 'Camera resolution and FPS'}>
          <span>{live && videoResolution.width ? videoResolution.width + ' × ' + videoResolution.height : '— × —'}</span>
          <span>{live ? cameraFps ?? '—' : '—'} FPS</span>
        </div>
      </header>
      <div className="vision-dock" role="group" aria-label={vi ? 'Điều khiển camera' : 'Camera controls'}>
        <button type="button" aria-pressed={settings.skeleton} onClick={() => toggleSetting('skeleton')}><Hand />{vi ? 'Khung xương' : 'Skeleton'}</button>
        <button type="button" aria-pressed={!settings.tracking} onClick={() => toggleSetting('tracking')}>
          {settings.tracking ? <Pause /> : <Play />}{settings.tracking ? (vi ? 'Tạm dừng' : 'Pause tracking') : (vi ? 'Tiếp tục' : 'Resume tracking')}
        </button>
        {cameraButton}
        <button type="button" aria-pressed={native} onClick={onFullscreen}>
          {native ? <Minimize /> : <Maximize />}{vi ? 'Toàn màn hình' : 'Fullscreen'}
        </button>
      </div>
    </> : cameraButton}
  </div>
}
