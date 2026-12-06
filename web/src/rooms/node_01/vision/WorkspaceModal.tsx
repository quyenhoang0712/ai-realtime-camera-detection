import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Copy,
  Hand,
  LockKeyhole,
  Minimize2,
  Power,
  RefreshCw,
  SwitchCamera,
  Terminal,
} from 'lucide-react'
import { switches } from '../../../camera/vision/gestures'
import { translateEffectName, useVision, type MonitorTab } from './VisionContext'
import { MjGuide } from './MjGuide'
import { PipelineTab } from './tabs/PipelineTab'
import { TrackingTab } from './tabs/TrackingTab'
import { SystemTab } from './tabs/SystemTab'

const STUDIO_TAB_IDS: readonly MonitorTab[] = ['camera', 'pipeline', 'tracking', 'system']

export function WorkspaceModal() {
  const {
    lang,
    t,
    webcam,
    settings,
    toggleSetting,
    activeTab,
    setActiveTab,
    expanded,
    setExpanded,
    telemetry,
    videoResolution,
    playBlocked,
    retryPlay,
    retryTracking,
    registerOverlayCanvas,
  } = useVision()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const previewVideoRef = useRef<HTMLVideoElement>(null)
  const overlayElRef = useRef<HTMLCanvasElement | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [controlsOpen, setControlsOpen] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth > 660,
  )
  const { state, canSwitchCamera, start, stop, switchCamera } = webcam
  const live = state.status === 'live'
  const requesting = state.status === 'requesting'
  const stream = live ? state.stream : null
  const effectLabel = translateEffectName(telemetry.activeEffect, t)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (expanded && !dialog.open) dialog.showModal()
    else if (!expanded && dialog.open) dialog.close()
  }, [expanded])

  useEffect(() => {
    const video = previewVideoRef.current
    if (!expanded || activeTab !== 'camera' || !video || !stream) return
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    void video.play().catch(() => {})
    return () => {
      video.srcObject = null
    }
  }, [expanded, activeTab, stream])

  const attachOverlayCanvas = useCallback((el: HTMLCanvasElement | null) => {
    if (el) {
      overlayElRef.current = el
      registerOverlayCanvas(el)
    } else {
      registerOverlayCanvas(null, overlayElRef.current)
      overlayElRef.current = null
    }
  }, [registerOverlayCanvas])

  useEffect(() => {
    return () => {
      registerOverlayCanvas(null, overlayElRef.current)
      overlayElRef.current = null
    }
  }, [registerOverlayCanvas])

  useEffect(() => {
    if (!expanded) return
    const keydown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.isComposing) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      const entry = switches.find(s => s.key === e.key.toUpperCase())
      if (entry) {
        e.preventDefault()
        toggleSetting(entry.id)
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [expanded, toggleSetting])

  if (!expanded) return null

  const formatHandLabel = (label: string) => {
    if (lang === 'vi') {
      if (label === 'Left') return 'Trái'
      if (label === 'Right') return 'Phải'
    }
    return label
  }

  const handStatus = !settings.tracking
    ? t.camera.handPaused
    : telemetry.modelStatus === 'loading'
      ? t.camera.loadingModel
      : telemetry.modelStatus === 'error'
        ? t.camera.trackingError
        : telemetry.hands.length
          ? telemetry.hands.map(h => `${formatHandLabel(h.label)} ${h.fingers ?? '?'}`).join(' · ')
          : t.camera.showHands

  return (
    <dialog
      ref={dialogRef}
      className="camera-dialog"
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={e => {
        e.preventDefault()
        setExpanded(false)
      }}
      onClose={() => setExpanded(false)}
      onClick={e => {
        if (e.target === dialogRef.current) setExpanded(false)
      }}
      aria-labelledby="workspace-title"
    >
      <header className="camera-head">
        <div className="camera-name">
          <span className="camera-icon"><Terminal size={18} strokeWidth={1.75} aria-hidden="true" /></span>
          <div>
            <span className="micro">&gt;_ node_01 / workspace</span>
            <h1 id="workspace-title">{t.camera.workspaceTitle}</h1>
          </div>
        </div>
        <div className="studio-head-actions">
          {live && canSwitchCamera && (
            <button type="button" className="button" onClick={() => void switchCamera()}>
              <SwitchCamera size={15} aria-hidden="true" />
              <span>{t.camera.flipCamera}</span>
            </button>
          )}
          {live && (
            <button type="button" className="button" onClick={stop}>
              <Power size={15} aria-hidden="true" />
              <span>{t.camera.stopCamera}</span>
            </button>
          )}
          <button type="button" className="button primary" onClick={() => setExpanded(false)} autoFocus>
            <Minimize2 size={15} aria-hidden="true" />
            <span>{t.camera.returnToMonitor}</span>
          </button>
          <MjGuide choices={[
            {
              label: lang === 'vi' ? 'Bật camera như thế nào?' : 'How do I turn on the camera?',
              answer: lang === 'vi'
                ? `Trong tab Camera, bấm “${t.camera.initBtn}”, rồi cho phép trang dùng camera khi trình duyệt hỏi.`
                : `In the Camera tab, select “${t.camera.initBtn}”, then allow camera access when your browser asks.`,
              onSelect: () => setActiveTab('camera'),
            },
            {
              label: lang === 'vi' ? 'Đọc tab Tracking' : 'Read the Tracking tab',
              answer: lang === 'vi'
                ? 'Khi camera và nhận diện đang chạy, Tracking hiển thị số bàn tay, số ngón tay và số điểm mốc. FPS là số khung hình được phân tích mỗi giây. Dấu — cho biết chưa có số liệu.'
                : 'With the camera and tracking running, Tracking shows hands, fingers and landmarks. FPS counts frames analyzed per second. A dash means there is no reading yet.',
              onSelect: () => setActiveTab('tracking'),
            },
            {
              label: lang === 'vi' ? 'Camera không hoạt động' : 'Camera not working',
              answer: state.status === 'error' ? t.camera.errors[state.errorKey] : lang === 'vi'
                ? 'Kiểm tra quyền camera của trang và đóng ứng dụng khác đang dùng webcam. Nếu đang mở trang trong một ứng dụng, hãy mở lại bằng Safari hoặc Chrome.'
                : 'Check camera permission for this site and close other apps using the webcam. If you opened the page inside another app, open it in Safari or Chrome.',
              onSelect: () => setActiveTab('camera'),
            },
          ]} />
        </div>
      </header>

      <div className="studio-tablist" role="tablist" aria-label="Vision Studio views">
        {STUDIO_TAB_IDS.map(tabId => (
          <button
            key={tabId}
            type="button"
            role="tab"
            aria-selected={activeTab === tabId}
            className="studio-tab"
            onClick={() => setActiveTab(tabId)}
          >
            {t.monitor.tabs[tabId]}
          </button>
        ))}
      </div>

      {activeTab === 'camera' ? (
        <>
          {live ? (
            <div
              className="video-surface live"
              style={
                videoResolution.width && videoResolution.height
                  ? { aspectRatio: `${videoResolution.width} / ${videoResolution.height}` }
                  : undefined
              }
            >
              <div className={`camera-image ${state.facing === 'user' ? 'mirrored' : ''}`}>
                <video ref={previewVideoRef} autoPlay muted playsInline aria-label="Live webcam feed" />
                {settings.tracking && <canvas ref={attachOverlayCanvas} className="hand-layer" aria-hidden="true" />}
              </div>
              <span className="live-badge"><i aria-hidden="true" />{t.camera.live.toUpperCase()}</span>
              {settings.tracking && effectLabel && (
                <span className="effect-badge">{effectLabel}</span>
              )}
              {playBlocked && (
                <button type="button" className="button primary play" onClick={retryPlay}>
                  {t.camera.playStream}
                </button>
              )}
            </div>
          ) : (
            <div className="video-surface">
              <div className="camera-feedback" role="status">
                <span className="feedback-icon">
                  {requesting ? <Camera className="spin" aria-hidden="true" /> : <CameraOff aria-hidden="true" />}
                </span>
                <h2>{requesting ? t.camera.awaitingTitle : t.camera.standbyTitle}</h2>
                <p>
                  {requesting
                    ? t.camera.awaitingHint
                    : state.status === 'error'
                      ? t.camera.errors[state.errorKey]
                      : t.camera.standbyHint}
                </p>
                {!requesting && (
                  <div className="feedback-actions">
                    <button type="button" className="button primary" onClick={() => void start()}>
                      {state.status === 'error'
                        ? <><RefreshCw size={15} aria-hidden="true" />{t.camera.retry}</>
                        : <><Camera size={15} aria-hidden="true" />{t.camera.initBtn}</>}
                    </button>
                    {state.status === 'error' && state.kind === 'inapp' && (
                      <button
                        type="button"
                        className="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(window.location.href).catch(() => {})
                          setCopiedLink(true)
                          window.setTimeout(() => setCopiedLink(false), 2200)
                        }}
                      >
                        {copiedLink ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                        <span>
                          {copiedLink
                            ? (lang === 'vi' ? 'Đã sao chép link' : 'Link copied')
                            : (lang === 'vi' ? 'Sao chép link (Safari/Chrome)' : 'Copy link for Safari / Chrome')}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="vision-info">
            <Hand size={16} aria-hidden="true" />
            <span className="hand-status">{live ? handStatus : t.camera.cameraStandby}</span>
            {live && settings.tracking && telemetry.modelStatus === 'error' && (
              <button type="button" className="button" onClick={retryTracking}>{t.camera.retryModel}</button>
            )}
            {live && settings.tracking && telemetry.totalFingers && (
              <span className="total-count">
                {t.camera.totalLabel} {telemetry.totalFingers} {telemetry.totalFingers === '1' ? t.camera.fingerSingular : t.camera.fingerPlural}
              </span>
            )}
            {live && telemetry.inferenceFps > 0 && (
              <small aria-label="Inference frame rate">{telemetry.inferenceFps} inf FPS</small>
            )}
          </div>

          <details
            className="vision-controls"
            open={controlsOpen}
            onToggle={e => setControlsOpen(e.currentTarget.open)}
          >
            <summary>{t.camera.gesturesTitle}<ChevronDown size={15} aria-hidden="true" /></summary>
            <div className="vision-switches">
              {switches.map(item => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={settings[item.id]}
                  aria-keyshortcuts={item.key}
                  onClick={() => toggleSetting(item.id)}
                >
                  <kbd>{item.key}</kbd>{t.camera.switches[item.id]}
                </button>
              ))}
            </div>
            <ul className="gesture-guide">
              {t.camera.gestureGuides.map(item => (
                <li key={item.name}><strong>{item.name}</strong> {item.desc}</li>
              ))}
            </ul>
          </details>
        </>
      ) : (
        <div className="studio-tab-body">
          {activeTab === 'pipeline' && <PipelineTab />}
          {activeTab === 'tracking' && <TrackingTab />}
          {activeTab === 'system' && <SystemTab />}
        </div>
      )}

      <p className="privacy">
        <LockKeyhole size={14} aria-hidden="true" />
        {t.camera.privacyNotice}
      </p>
    </dialog>
  )
}
