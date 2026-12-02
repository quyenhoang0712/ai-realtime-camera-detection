import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, Copy, Focus, Maximize, Maximize2, Minimize, Minimize2, Minus, Monitor, Plus, RotateCcw } from 'lucide-react'
import { LightingSelect } from './LightingSelect'
import { useI18n } from '../../../i18n'
import type { RoomCommand, View } from '../../../scene/RoomScene'
import type { RoomRevealPhase } from '../../../transition/types'
import { getRoom } from '../../registry'
import { INTERACTIVE_REGISTRY, type InteractiveId } from './interactions'
import { detectWebGL, useVision, VisionProvider } from './VisionContext'
import { WorkspaceModal } from './WorkspaceModal'
import { WorkspaceHost } from './WorkspaceHost'
import { MobileInteractionDock } from './MobileInteractionDock'

const RoomScene = lazy(() => import('../../../scene/RoomScene'))

class SceneBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; onFailure: (error: Error) => void },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: Error) { this.props.onFailure(error) }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

interface VisionRoomShellProps {
  visible: boolean
  revealPhase: RoomRevealPhase
  view: View
  setView: (view: View) => void
  onSceneReady: () => void
  onSceneError: (msg: string) => void
  onExitToTerminal: () => void
}

function VisionRoomShell({
  visible,
  revealPhase,
  view,
  setView,
  onSceneReady,
  onSceneError,
  onExitToTerminal,
}: VisionRoomShellProps) {
  const { lang, setLang, t } = useI18n()
  const vision = useVision()
  const room = getRoom('node_01')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(() => detectWebGL() === 'unavailable')
  const [percent, setPercent] = useState(100)
  const [full, setFull] = useState(false)
  const [fullError, setFullError] = useState('')
  const [copiedFallbackUrl, setCopiedFallbackUrl] = useState(false)
  const [monitorHovered, setMonitorHovered] = useState(false)
  const [markerHovered, setMarkerHovered] = useState(false)
  const [hoveredObject, setHoveredObject] = useState<InteractiveId | null>(null)
  const command = useRef<((command: RoomCommand) => void) | null>(null)
  const markerRef = useRef<HTMLDivElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const notifiedReady = useRef(false)

  const markReady = useCallback(() => {
    setReady(true)
    if (!notifiedReady.current) {
      notifiedReady.current = true
      onSceneReady()
    }
  }, [onSceneReady])

  useEffect(() => {
    if (failed && !notifiedReady.current) {
      notifiedReady.current = true
      onSceneReady()
    }
  }, [failed, onSceneReady])

  const focusMonitor = useCallback(() => {
    setView(failed ? 'room' : 'focusing')
  }, [failed, setView])

  const unfocusMonitor = useCallback(() => {
    setView(failed ? 'room' : 'returning')
  }, [failed, setView])

  const arrive = useCallback((next: 'focused' | 'room') => {
    setView(next)
  }, [setView])

  useEffect(() => {
    const change = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])

  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !vision.expanded && !vision.activeWorkspace && (view === 'focusing' || view === 'focused')) {
        unfocusMonitor()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [vision.expanded, vision.activeWorkspace, view, unfocusMonitor])

  const handleExit = () => {
    vision.webcam.stop()
    vision.setExpanded(false)
    vision.closeWorkspace()
    onExitToTerminal()
  }

  const handleSelectInteractive = useCallback((id: InteractiveId) => {
    const entry = INTERACTIVE_REGISTRY[id]
    if (!entry) return
    setHoveredObject(null)
    vision.openWorkspace(entry.workspace)
  }, [vision])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setFullError(t.room.fullscreenUnavailable)
    }
  }

  const exploring = view === 'room'
  const isFocused = view === 'focused' || view === 'focusing'
  const touchCapable = typeof window !== 'undefined' && window.matchMedia('(hover: none), (pointer: coarse)').matches
  const canFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled)
  const showHotspot = ready && exploring && !failed && !vision.expanded && !vision.activeWorkspace
  const showEnterComputer = showHotspot && !touchCapable && (monitorHovered || markerHovered)
  const hoveredMeta = hoveredObject && showHotspot && !touchCapable ? INTERACTIVE_REGISTRY[hoveredObject] : null

  const fallbackUI = (
    <div className="unavailable">
      <p>&gt; {t.room.webglUnavailable}</p>
      {vision.webcam.inAppBrowser && (
        <p className="ws-muted" style={{ margin: 0, textAlign: 'center', maxWidth: '38ch' }}>
          {lang === 'vi'
            ? 'Nếu trình duyệt trong ứng dụng giới hạn WebGL/camera, hãy mở liên kết bằng Safari hoặc Chrome.'
            : 'If this in-app browser restricts WebGL or camera, open this link in Safari or Chrome.'}
        </p>
      )}
      <div className="feedback-actions">
        <button type="button" className="button primary" onClick={() => vision.setExpanded(true)}>
          <Maximize2 size={15} aria-hidden="true" />
          <span>{t.room.openWorkspace}</span>
        </button>
        {vision.webcam.inAppBrowser && (
          <button
            type="button"
            className="button"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href).catch(() => {})
              setCopiedFallbackUrl(true)
              window.setTimeout(() => setCopiedFallbackUrl(false), 2200)
            }}
          >
            {copiedFallbackUrl ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            <span>{copiedFallbackUrl ? (lang === 'vi' ? 'Đã sao chép' : 'Copied') : (lang === 'vi' ? 'Sao chép link' : 'Copy link')}</span>
          </button>
        )}
      </div>
    </div>
  )

  const revealClass =
    revealPhase === 'active'
      ? 'is-visible'
      : revealPhase === 'revealing'
        ? 'is-revealing'
        : revealPhase === 'behind-voxels'
          ? 'is-behind-voxels'
          : 'is-preloading'

  return (
    <main
      className={`lab view-${view} ${revealClass}`}
      data-daypart={vision.daypart}
      aria-hidden={revealPhase !== 'active'}
    >
      <div className="space-backdrop" aria-hidden="true" />

      <header className="topbar">
        <div className="brand-stack">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">&gt;_</span>
            <h1 className="brand-title">softlab</h1>
          </div>
          <p className="room-meta">
            <span className="room-node">{room.path}</span>
            <span className="room-sep" aria-hidden="true">·</span>
            <span>{t.room.description}</span>
          </p>
        </div>

        <LightingSelect />
        <div className="top-actions">
          <div className="lang-switch" role="group" aria-label="Language">
            <button type="button" className="lang-btn" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
              en
            </button>
            <button type="button" className="lang-btn" aria-pressed={lang === 'vi'} onClick={() => setLang('vi')}>
              vi
            </button>
          </div>
          <button type="button" className="surface-btn text-btn" onClick={handleExit}>
            <ArrowLeft size={14} aria-hidden="true" />
            <span>{t.room.terminalBtn}</span>
          </button>
          {canFullscreen && (
            <button
              type="button"
              className="surface-btn icon-button"
              onClick={() => void toggleFullscreen()}
              title={full ? t.room.exitFullscreen : t.room.fullscreen}
              aria-label={full ? t.room.exitFullscreen : t.room.fullscreen}
            >
              {full ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
            </button>
          )}
        </div>
      </header>

      {fullError && (
        <button type="button" className="notice" onClick={() => setFullError('')}>
          {fullError} ×
        </button>
      )}

      <section className="stage" aria-label="softlab node_01 vision room">
        <div className="scene-viewport">
          {failed ? fallbackUI : (
            <SceneBoundary
              onFailure={err => {
                setFailed(true)
                onSceneError(err.message || t.terminal.loadErrorHint)
              }}
              fallback={fallbackUI}
            >
              <Suspense fallback={null}>
                <RoomScene
                  visible={visible || revealPhase !== 'hidden'}
                  paused={vision.expanded || Boolean(vision.activeWorkspace)}
                  revealPhase={revealPhase}
                  view={view}
                  vision={vision}
                  commandRef={command}
                  markerRef={markerRef}
                  tooltipRef={tooltipRef}
                  onMonitorHover={setMonitorHovered}
                  onHoverInteractive={setHoveredObject}
                  onSelectInteractive={handleSelectInteractive}
                  onFocusMonitor={focusMonitor}
                  onZoom={setPercent}
                  onReady={markReady}
                  onArrive={arrive}
                />
              </Suspense>
            </SceneBoundary>
          )}
          {!ready && !failed && visible && (
            <div className="loading" role="status">
              <span className="prompt-sigil" aria-hidden="true">&gt;_</span>
              <span>{t.room.loadingRoom} {room.path}</span>
              <span className="blink-cursor" aria-hidden="true">_</span>
            </div>
          )}
          <div
            ref={markerRef}
            className={`marker ${showEnterComputer ? 'visible' : ''} ${monitorHovered || markerHovered ? 'is-hovered' : ''}`}
            aria-hidden={!showEnterComputer}
          >
            <span className="marker-pin" aria-hidden="true" />
            <span className="leader" aria-hidden="true" />
            <button
              type="button"
              className="open-label"
              onMouseEnter={() => setMarkerHovered(true)}
              onMouseLeave={() => setMarkerHovered(false)}
              onClick={() => {
                setMarkerHovered(false)
                setMonitorHovered(false)
                vision.setExpanded(true)
              }}
              tabIndex={showEnterComputer ? 0 : -1}
            >
              <Monitor size={13} aria-hidden="true" />
              <span>Enter Computer</span>
            </button>
          </div>
          <div
            ref={tooltipRef}
            className={`object-tooltip ${hoveredMeta ? 'visible' : ''}`}
            aria-hidden={!hoveredMeta}
          >
            {hoveredMeta && (
              <>
                <span className="object-tooltip-title">{hoveredMeta.name[lang]}</span>
                <span className="object-tooltip-action">{hoveredMeta.tooltip[lang]}</span>
              </>
            )}
          </div>
        </div>
      </section>

      <MobileInteractionDock
        ready={ready}
        failed={failed}
        isFocused={isFocused}
        onOpenStudio={() => vision.setExpanded(true)}
        onToggleMonitorFocus={isFocused ? unfocusMonitor : focusMonitor}
        onSelectObject={handleSelectInteractive}
      />

      <footer className="control-bar">
        <div className="room-quick-actions">
          {!failed && (
            <button
              type="button"
              className="surface-btn text-btn cam-view-toggle"
              disabled={!ready}
              onClick={isFocused ? unfocusMonitor : focusMonitor}
            >
              {isFocused ? <Minimize2 size={14} aria-hidden="true" /> : <Focus size={14} aria-hidden="true" />}
              <span>{isFocused ? t.room.returnToRoom : t.room.focusMonitor}</span>
            </button>
          )}
          <button
            type="button"
            className="surface-btn text-btn desktop-only-studio"
            onClick={() => vision.setExpanded(true)}
          >
            <Maximize2 size={14} aria-hidden="true" />
            <span>{t.room.openStudio}</span>
          </button>
        </div>

        <span className="credit-mark room-credit">crafted by casablanca.</span>

        <div className="tools" role="group" aria-label={lang === 'vi' ? 'Điều khiển góc nhìn 3D' : '3D Camera controls'}>
          <div className="zoom-control" role="group" aria-label="Camera zoom">
            <button
              type="button"
              className="tool"
              aria-label={t.room.zoomOut}
              title={t.room.zoomOut}
              disabled={!ready || !exploring || failed || percent <= 70}
              onClick={() => command.current?.('farther')}
            >
              <Minus size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="tool"
              aria-label={t.room.zoomIn}
              title={t.room.zoomIn}
              disabled={!ready || !exploring || failed || percent >= 185}
              onClick={() => command.current?.('closer')}
            >
              <Plus size={15} aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            className="surface-btn icon-button"
            title={t.room.resetCamera}
            aria-label={t.room.resetCamera}
            disabled={!ready || !exploring || failed}
            onClick={() => command.current?.('reset')}
          >
            <RotateCcw size={15} aria-hidden="true" />
          </button>
        </div>
      </footer>

      <WorkspaceModal />
      <WorkspaceHost />
    </main>
  )
}

interface VisionRoomProps {
  visible: boolean
  revealPhase?: RoomRevealPhase
  onSceneReady: () => void
  onSceneError: (msg: string) => void
  onExitToTerminal: () => void
}

export function VisionRoom({
  visible,
  revealPhase = 'active',
  onSceneReady,
  onSceneError,
  onExitToTerminal,
}: VisionRoomProps) {
  const [view, setView] = useState<View>('room')
  const focusMonitor = useCallback(() => setView('focusing'), [])
  const unfocusMonitor = useCallback(() => setView('returning'), [])

  return (
    <VisionProvider
      focused={view === 'focused' || view === 'focusing'}
      focusMonitor={focusMonitor}
      unfocusMonitor={unfocusMonitor}
    >
      <VisionRoomShell
        visible={visible}
        revealPhase={revealPhase}
        view={view}
        setView={setView}
        onSceneReady={onSceneReady}
        onSceneError={onSceneError}
        onExitToTerminal={onExitToTerminal}
      />
    </VisionProvider>
  )
}
