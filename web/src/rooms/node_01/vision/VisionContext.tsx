import { usePublicControls, toolAvailable } from '../../../config/publicControls'
import { softlabCore } from '../../../core'
import { track } from '../../../analytics/events'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useI18n, type Dictionary, type Lang } from '../../../i18n'
import { useWebcam, type FacingMode, type Webcam } from '../../../camera/useWebcam'
import { opacityAt, updateOverlay, type OverlayTrack } from '../../../camera/vision/handOverlay'
import { GhostSession } from '../../../camera/vision/ghost/ghostSession'
import { GestureProtocolRuntime, type GestureSnapshot } from '../../../camera/vision/gesture'
import { skeleton } from '../../../camera/vision/draw'
import { HandCounts, type Hand } from '../../../camera/vision/hands'
import { startTracking } from '../../../camera/vision/session'
import { createCanvasSlots, resolveCanvasTarget, setCanvasSlot } from './canvasRouter'
import type { WorkspaceId } from './interactions'
import { localDaypart, type Daypart, type LightingMode } from '../../../scene/lighting'
import { PIP_LIGHTING_EVENT } from '../../../pip/PipContext'

export type MonitorTab = 'camera' | 'pipeline' | 'tracking' | 'system'
export interface Settings {
  tracking: boolean
  skeleton: boolean
}
export const DEFAULT_SETTINGS: Settings = { tracking: true, skeleton: true }
export type ModelStatus = 'idle' | 'loading' | 'ready' | 'error'
export type WebGLStatus = 'webgl2' | 'webgl' | 'unavailable'

export interface LightingState {
  lightBarOn: boolean
  deskLampOn: boolean
  brightness: number
  warmth: number
  preset: LightingMode
}

export const DEFAULT_LIGHTING: LightingState = {
  lightBarOn: true,
  deskLampOn: true,
  brightness: 1,
  warmth: 0.45,
  preset: 'auto',
}

// A minute-aligned check also picks up local clock and time-zone adjustments.
// Resume events catch up immediately after the browser or device was sleeping.
function watchLocalClock(notify: () => void) {
  let timer: number
  const refresh = () => {
    window.clearTimeout(timer)
    notify()
    timer = window.setTimeout(refresh, 60_000 - Date.now() % 60_000)
  }
  refresh()
  window.addEventListener('focus', refresh)
  window.addEventListener('pageshow', refresh)
  document.addEventListener('visibilitychange', refresh)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('focus', refresh)
    window.removeEventListener('pageshow', refresh)
    document.removeEventListener('visibilitychange', refresh)
  }
}
const manualClock = () => () => {}

export interface SceneMetrics {
  renderFps: number
  frameTimeMs: number
  drawCalls: number
  geometries: number
  textures: number
}

export const INITIAL_SCENE_METRICS: SceneMetrics = {
  renderFps: 0,
  frameTimeMs: 0,
  drawCalls: 0,
  geometries: 0,
  textures: 0,
}

export interface TrackedHandSummary {
  label: Hand['label']
  fingers: number | null
  confidence: number
  landmarks: number
}

export interface VisionTelemetry {
  modelStatus: ModelStatus
  backend: string
  inferenceFps: number
  renderFps: number
  latencyMs: number
  hands: TrackedHandSummary[]
  totalLandmarks: number
  totalFingers: string
  gesture: string
  activeEffect: string
}

export const INITIAL_TELEMETRY: VisionTelemetry = {
  modelStatus: 'idle',
  backend: 'idle',
  inferenceFps: 0,
  renderFps: 0,
  latencyMs: 0,
  hands: [],
  totalLandmarks: 0,
  totalFingers: '',
  gesture: '',
  activeEffect: '',
}

export function detectWebGL(): WebGLStatus {
  try {
    const canvas = document.createElement('canvas')
    if (canvas.getContext('webgl2')) return 'webgl2'
    if (canvas.getContext('webgl')) return 'webgl'
    return 'unavailable'
  } catch {
    return 'unavailable'
  }
}

export interface VisionContextValue {
  escapeGhost: () => boolean
  ghostNotice: ReturnType<GhostSession['notice']>
  getGestureSnapshot: () => GestureSnapshot
  lang: Lang
  t: Dictionary
  webcam: Webcam
  settings: Settings
  toggleSetting: (id: keyof Settings) => void
  activeTab: MonitorTab
  setActiveTab: (tab: MonitorTab) => void
  expanded: boolean
  setExpanded: (open: boolean) => void
  focused: boolean
  focusMonitor: () => void
  unfocusMonitor: () => void
  telemetry: VisionTelemetry
  webglStatus: WebGLStatus
  playBlocked: boolean
  retryPlay: () => void
  retryTracking: () => void
  registerCompositeCanvas: (canvas: HTMLCanvasElement | null, expectedExisting?: HTMLCanvasElement | null) => void
  registerOverlayCanvas: (canvas: HTMLCanvasElement | null, expectedExisting?: HTMLCanvasElement | null) => void
  facing: FacingMode
  activeWorkspace: WorkspaceId | null
  openWorkspace: (workspace: WorkspaceId) => void
  closeWorkspace: () => void
  clock24h: boolean
  setClock24h: (use24h: boolean) => void
  lighting: LightingState
  daypart: Daypart
  setLighting: (patch: Partial<LightingState>) => void
  applyLightingPreset: (preset: LightingMode) => void
  decorativePaused: boolean
  setDecorativePaused: (paused: boolean) => void
  sceneMetrics: SceneMetrics
  setSceneMetrics: (metrics: SceneMetrics) => void
  cameraFps: number | null
  videoResolution: { width: number; height: number }
  captureSharedFrame: (mirror?: boolean) => HTMLCanvasElement | null
}

const VisionContext = createContext<VisionContextValue | null>(null)

export function VisionBridge({ value, children }: { value: VisionContextValue; children: ReactNode }) {
  return <VisionContext.Provider value={value}>{children}</VisionContext.Provider>
}

export function useVision() {
  const ctx = useContext(VisionContext)
  if (!ctx) throw new Error('useVision must be used inside VisionProvider')
  return ctx
}

interface VisionProviderProps {
  children: ReactNode
  focused: boolean
  focusMonitor: () => void
  unfocusMonitor: () => void
}

export function VisionProvider({ children, focused, focusMonitor, unfocusMonitor }: VisionProviderProps) {
  const { lang, t } = useI18n()
  const { controls } = usePublicControls()
  const studioEnabled = toolAvailable(controls, 'vision_workspace')
  const webcam = useWebcam(studioEnabled)
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [activeTab, setActiveTab] = useState<MonitorTab>('camera')
  const [studioOpen, setStudioOpen] = useState(false)
  const [requestedWorkspace, setActiveWorkspace] = useState<WorkspaceId | null>(null)
  const expanded = studioOpen && studioEnabled
  const activeWorkspace = requestedWorkspace && toolAvailable(controls, requestedWorkspace) ? requestedWorkspace : null
  const setExpanded = useCallback((open: boolean) => setStudioOpen(open && studioEnabled), [studioEnabled])
  useEffect(() => {
    if (!studioEnabled) setStudioOpen(false)
    if (requestedWorkspace && !activeWorkspace) setActiveWorkspace(null)
  }, [studioEnabled, requestedWorkspace, activeWorkspace])
  const displayedTool = expanded ? 'vision_workspace' : activeWorkspace
  useEffect(() => {
    if (!displayedTool) return
    const start=performance.now()
    let cancelled = false
    let opened = false
    queueMicrotask(() => {
      if (cancelled) return
      opened = true
      track('tool_opened', displayedTool)
      if (displayedTool === 'vehicle_vision') track('vehicle_viewer_opened', displayedTool)
    })
    return () => {
      cancelled = true
      if (opened) track('tool_closed', displayedTool, performance.now() - start)
    }
  },[displayedTool])
  const [clock24h, setClock24h] = useState(true)
  const [lighting, setLightingState] = useState<LightingState>(DEFAULT_LIGHTING)
  const daypart = useSyncExternalStore(
    lighting.preset === 'auto' ? watchLocalClock : manualClock,
    () => lighting.preset === 'auto' ? localDaypart(new Date()) : lighting.preset,
  )
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(PIP_LIGHTING_EVENT, { detail: daypart }))
  }, [daypart])
  const [decorativePaused, setDecorativePaused] = useState(false)
  const [sceneMetrics, setSceneMetrics] = useState<SceneMetrics>(INITIAL_SCENE_METRICS)
  const ghost = useRef<GhostSession | null>(null)
  const gestureRuntimeRef = useRef<GestureProtocolRuntime | null>(null)
  if (!gestureRuntimeRef.current) {
    gestureRuntimeRef.current = new GestureProtocolRuntime({
      core: softlabCore,
      isGhostEligible: () => Boolean(ghost.current?.isBackgroundReady(performance.now())),
    })
  }
  const getGestureSnapshot = useCallback(
    () => gestureRuntimeRef.current!.getSnapshot(performance.now()),
    [],
  )
  const [ghostNotice, setGhostNotice] = useState<ReturnType<GhostSession['notice']>>('')
  const lastNotice = useRef(ghostNotice)
  const escapeGhost = useCallback(() => ghost.current?.escape() ?? false, [])
  const [cameraFps, setCameraFps] = useState<number | null>(null)
  const [videoResolution, setVideoResolution] = useState<{ width: number; height: number }>({ width: 0, height: 0 })
  const [telemetry, setTelemetry] = useState<VisionTelemetry>(INITIAL_TELEMETRY)
  const [videoPlaying, setVideoPlaying] = useState(false)
  const [playBlocked, setPlayBlocked] = useState(false)
  const [trackingAttempt, setTrackingAttempt] = useState(0)
  const webglStatus = useMemo(detectWebGL, [])

  const sharedVideoRef = useRef<HTMLVideoElement>(null)
  const canvasSlotsRef = useRef(createCanvasSlots<HTMLCanvasElement>())
  const lastDrawnCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const expandedRef = useRef(expanded)
  const activeTabRef = useRef(activeTab)
  const settingsRef = useRef(settings)
  const facingRef = useRef(webcam.facing)
  const latestHands = useRef<OverlayTrack[]>([])
  const overlayAspect = useRef(0)
  const renderFpsRef = useRef(0)

  useLayoutEffect(() => {
    expandedRef.current = expanded
    activeTabRef.current = activeTab
  }, [expanded, activeTab])

  useEffect(() => {
    settingsRef.current = settings
    if (!settings.tracking) {
      latestHands.current = []
      setTelemetry(prev => ({ ...prev, hands: [], totalLandmarks: 0, totalFingers: '', inferenceFps: 0, latencyMs: 0 }))
    }
  }, [settings])
  useEffect(() => { facingRef.current = webcam.facing }, [webcam.facing])
  const toggleSetting = useCallback((id: keyof Settings) => {
    track('effect_selected',id)
    setSettings(prev => ({ ...prev, [id]: !prev[id] }))
  }, [])

  const registerCompositeCanvas = useCallback(
    (canvas: HTMLCanvasElement | null, expectedExisting?: HTMLCanvasElement | null) => {
      setCanvasSlot(canvasSlotsRef.current, 'composite', canvas, expectedExisting)
      if (canvas === null && expectedExisting && lastDrawnCanvasRef.current === expectedExisting) {
        const ctx = expectedExisting.getContext('2d')
        ctx?.setTransform(1, 0, 0, 1, 0, 0)
        ctx?.clearRect(0, 0, expectedExisting.width, expectedExisting.height)
        lastDrawnCanvasRef.current = null
      }
    },
    [],
  )

  const registerOverlayCanvas = useCallback(
    (canvas: HTMLCanvasElement | null, expectedExisting?: HTMLCanvasElement | null) => {
      setCanvasSlot(canvasSlotsRef.current, 'overlay', canvas, expectedExisting)
      if (canvas === null && expectedExisting && lastDrawnCanvasRef.current === expectedExisting) {
        const ctx = expectedExisting.getContext('2d')
        ctx?.setTransform(1, 0, 0, 1, 0, 0)
        ctx?.clearRect(0, 0, expectedExisting.width, expectedExisting.height)
        lastDrawnCanvasRef.current = null
      }
    },
    [],
  )

  const retryTracking = useCallback(() => {
    setTrackingAttempt(n => n + 1)
  }, [])

  const openWorkspace = useCallback((workspace: WorkspaceId) => {
    if (!toolAvailable(controls, workspace)) return
    if (workspace === 'vision_workspace') {
      setActiveWorkspace(null)
      setExpanded(true)
      return
    }
    setExpanded(false)
    setActiveWorkspace(workspace)
  }, [controls, setExpanded])

  const closeWorkspace = useCallback(() => {
    setActiveWorkspace(null)
  }, [])

  const setLighting = useCallback((patch: Partial<LightingState>) => {
    if ('deskLampOn' in patch) track('lighting_changed','lamp')
    if ('lightBarOn' in patch) track('lighting_changed','bar')
    setLightingState(prev => ({ ...prev, ...patch }))
  }, [])

  const applyLightingPreset = useCallback((preset: LightingMode) => {
    track('lighting_changed',preset)
    setLightingState(prev => ({ ...prev, preset }))
  }, [])

  const captureSharedFrame = useCallback((mirror = false) => {
    const video = sharedVideoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return null
    const snap = document.createElement('canvas')
    snap.width = video.videoWidth
    snap.height = video.videoHeight
    const ctx = snap.getContext('2d')
    if (!ctx) return null
    if (mirror) {
      ctx.translate(snap.width, 0)
      ctx.scale(-1, 1)
    }
    ctx.drawImage(video, 0, 0, snap.width, snap.height)
    return snap
  }, [])

  const stream = webcam.state.status === 'live' ? webcam.state.stream : null

  useEffect(() => {
    if (!stream || !videoPlaying) return
    const v = sharedVideoRef.current
    softlabCore.events.emit(
      'camera.started',
      'vision',
      { facing: webcam.facing, width: v?.videoWidth || 0, height: v?.videoHeight || 0 },
      { dedupeKey: `camera.started:${webcam.facing}` },
    )
    return () => {
      softlabCore.events.emit('camera.stopped', 'vision', { reason: 'user' }, { dedupeKey: 'camera.stopped' })
    }
  }, [stream, videoPlaying, webcam.facing])

  useEffect(() => {
    if (!stream || !videoPlaying || !expanded || !settings.tracking) return
    const session = new GhostSession()
    ghost.current = session
    return () => {
      ghost.current = null
      session.dispose()
      gestureRuntimeRef.current?.reset()
      lastNotice.current = ''
      setGhostNotice('')
    }
  }, [stream, videoPlaying, expanded, settings.tracking])

  useEffect(() => {
    const video = sharedVideoRef.current
    if (!video || !stream) {
      setVideoPlaying(false)
      setPlayBlocked(false)
      return
    }
    let active = true
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    void video.play().catch(() => {
      if (active) setPlayBlocked(true)
    })
    const syncResolution = () => {
      if (video.videoWidth && video.videoHeight) {
        setVideoResolution({ width: video.videoWidth, height: video.videoHeight })
      }
    }
    window.addEventListener('orientationchange', syncResolution)
    window.addEventListener('resize', syncResolution)
    return () => {
      active = false
      window.removeEventListener('orientationchange', syncResolution)
      window.removeEventListener('resize', syncResolution)
      video.srcObject = null
      setVideoResolution({ width: 0, height: 0 })
      setVideoPlaying(false)
      setPlayBlocked(false)
    }
  }, [stream])

  const retryPlay = useCallback(() => {
    const video = sharedVideoRef.current
    if (!video) return
    void video.play()
      .then(() => setPlayBlocked(false))
      .catch(() => setPlayBlocked(true))
  }, [])

  useEffect(() => {
    const video = sharedVideoRef.current
    if (!stream || !videoPlaying || !video) {
      latestHands.current = []
      setTelemetry(prev => ({
        ...INITIAL_TELEMETRY,
        renderFps: stream ? prev.renderFps : 0,
      }))
      return
    }

    const counts = new HandCounts()
    let lastReport = 0
    let latestBackend = 'worker · wasm/cpu'

    setTelemetry(prev => ({ ...prev, modelStatus: 'loading', backend: latestBackend }))

    const stop = startTracking(
      video,
      sample => {
        if (!settingsRef.current.tracking) return
        const hands = counts.read(sample.hands, sample.aspect)
        const now = performance.now() / 1000
        ghost.current?.observe(hands, now * 1000)
        gestureRuntimeRef.current?.observe(hands, sample.aspect, now * 1000)
        if (overlayAspect.current !== sample.aspect) latestHands.current = []
        overlayAspect.current = sample.aspect
        latestHands.current = updateOverlay(latestHands.current, hands, now * 1000)
        latestBackend = sample.backend
        if (now - lastReport >= 0.18) {
          lastReport = now
          const known = hands.flatMap(h => (h.count === null ? [] : [h.count]))
          const total = known.reduce((a, b) => a + b, 0)
          const totalFingers = hands.length
            ? known.length === hands.length ? String(total) : known.length ? `${total}+` : '?'
            : ''
          setTelemetry({
            modelStatus: 'ready',
            backend: latestBackend,
            inferenceFps: sample.fps,
            renderFps: renderFpsRef.current,
            latencyMs: sample.latencyMs,
            hands: hands.map(h => ({
              label: h.label,
              fingers: h.count,
              confidence: h.score,
              landmarks: h.p.length,
            })),
            totalLandmarks: hands.reduce((sum, h) => sum + h.p.length, 0),
            totalFingers,
            gesture: '',
            activeEffect: '',
          })
        }
      },
      (state, backend) => {
        if (backend) latestBackend = backend
        setTelemetry(prev => ({
          ...prev,
          modelStatus: state,
          backend: latestBackend,
          ...(state === 'error' ? { inferenceFps: 0, latencyMs: 0, hands: [], totalLandmarks: 0, totalFingers: '', gesture: '', activeEffect: '' } : {}),
        }))
      },
      () => !settingsRef.current.tracking,
    )

    return () => {
      stop()
      latestHands.current = []
    }
  }, [stream, videoPlaying, trackingAttempt])

  useEffect(() => {
    const video = sharedVideoRef.current
    if (!stream || !videoPlaying || !video) {
      renderFpsRef.current = 0
      return
    }

    const clearCanvasEl = (el: HTMLCanvasElement | null) => {
      if (!el) return
      const c = el.getContext('2d')
      c?.setTransform(1, 0, 0, 1, 0, 0)
      c?.clearRect(0, 0, el.width, el.height)
    }

    let raf = 0
    let lastDraw = 0
    let lastFpsCheck = 0
    let frameCounter = 0
    let fpsStart = performance.now()
    // The shared source feeds a canvas. Browsers can mark source-element paints
    // as dropped even while fresh camera frames are being composited here.
    let cameraFrames = 0
    let frameCallback = 0
    const watchFrames = (_now: number, frame: VideoFrameCallbackMetadata) => {
      cameraFrames = frame.presentedFrames
      frameCallback = video.requestVideoFrameCallback(watchFrames)
    }
    if (typeof video.requestVideoFrameCallback === 'function') {
      frameCallback = video.requestVideoFrameCallback(watchFrames)
    }
    const sourceFrames = () => frameCallback ? cameraFrames : video.getVideoPlaybackQuality?.().totalVideoFrames
    let presented = sourceFrames()

    const draw = (ms: number) => {
      raf = requestAnimationFrame(draw)
      if (document.hidden || !video.videoHeight || ms - lastDraw < 30) return
      lastDraw = ms
      if (ms - fpsStart >= 1000) {
        const frames = sourceFrames()
        if (frames !== undefined && presented !== undefined) {
          setCameraFps(Math.round(1000 * Math.max(0, frames - presented) / (ms - fpsStart)))
        }
        presented = frames
        fpsStart = ms
      }
      frameCounter++
      if (!lastFpsCheck) lastFpsCheck = ms
      if (ms - lastFpsCheck >= 500) {
        const measured = Math.round((frameCounter * 1000) / (ms - lastFpsCheck))
        renderFpsRef.current = measured
        frameCounter = 0
        lastFpsCheck = ms
        if (!settingsRef.current.tracking) {
          setTelemetry(prev => ({ ...prev, renderFps: measured }))
        }
      }

      const { canvas: target, mode } = resolveCanvasTarget(canvasSlotsRef.current, {
        expanded: expandedRef.current,
        activeTab: activeTabRef.current,
      })
      if (lastDrawnCanvasRef.current && lastDrawnCanvasRef.current !== target) {
        clearCanvasEl(lastDrawnCanvasRef.current)
      }
      lastDrawnCanvasRef.current = target
      if (!target) return
      const ctx = target.getContext('2d')
      if (!ctx) return

      const maxEdge = mode === 'composite' ? 640 : 1920
      const dpr = window.devicePixelRatio || 1
      const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight),
        target.clientWidth * dpr / video.videoWidth, target.clientHeight * dpr / video.videoHeight)
      if (scale <= 0) return
      const width = Math.max(1, Math.round(video.videoWidth * scale))
      const height = Math.max(1, Math.round(video.videoHeight * scale))
      if (target.width !== width || target.height !== height) {
        target.width = width
        target.height = height
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, width, height)

      if (facingRef.current === 'user') {
        ctx.setTransform(-height, 0, 0, height, width, 0)
      } else {
        ctx.setTransform(height, 0, 0, height, 0, 0)
      }

      // One transform and one backing canvas keep the image and joints aligned.
      ctx.drawImage(video, 0, 0, video.videoWidth / video.videoHeight, 1)
      const session = expandedRef.current ? ghost.current : null
      if (session) {
        session.render(ctx, video, ms)
        const notice = session.notice(ms)
        if (lastNotice.current !== notice) {
          lastNotice.current = notice
          setGhostNotice(notice)
        }
      }
      if (settingsRef.current.tracking && (settingsRef.current.skeleton || session?.engine.state !== undefined && session.engine.state !== 'IDLE') && Math.abs(video.videoWidth / video.videoHeight - overlayAspect.current) < .01) {
        for (const track of latestHands.current) {
          ctx.globalAlpha = opacityAt(track, ms)
          if (ctx.globalAlpha > 0) skeleton(ctx, track.hand, session?.cue(track.hand, ms))
        }
        ctx.globalAlpha = 1
      }
    }

    raf = requestAnimationFrame(draw)
    return () => {
      if (frameCallback) video.cancelVideoFrameCallback(frameCallback)
      setCameraFps(null)
      cancelAnimationFrame(raf)
      renderFpsRef.current = 0
      clearCanvasEl(canvasSlotsRef.current.composite)
      clearCanvasEl(canvasSlotsRef.current.overlay)
      lastDrawnCanvasRef.current = null
    }
  }, [stream, videoPlaying])

  const value = useMemo<VisionContextValue>(() => ({
    lang,
    t,
    webcam,
    settings,
    toggleSetting,
    activeTab,
    setActiveTab,
    expanded,
    setExpanded,
    focused,
    focusMonitor,
    unfocusMonitor,
    telemetry,
    webglStatus,
    playBlocked,
    retryPlay,
    retryTracking,
    registerCompositeCanvas,
    registerOverlayCanvas,
    facing: webcam.facing,
    activeWorkspace,
    openWorkspace,
    closeWorkspace,
    clock24h,
    setClock24h,
    lighting,
    daypart,
    setLighting,
    applyLightingPreset,
    decorativePaused,
    setDecorativePaused,
    sceneMetrics,
    setSceneMetrics,
    escapeGhost, ghostNotice, getGestureSnapshot,
    cameraFps,
    videoResolution,
    captureSharedFrame,
  }), [
    lang,
    t,
    webcam,
    settings,
    toggleSetting,
    activeTab,
    expanded,
    setExpanded,
    focused,
    focusMonitor,
    unfocusMonitor,
    telemetry,
    webglStatus,
    playBlocked,
    retryPlay,
    retryTracking,
    registerCompositeCanvas,
    registerOverlayCanvas,
    activeWorkspace,
    openWorkspace,
    closeWorkspace,
    clock24h,
    lighting,
    daypart,
    setLighting,
    applyLightingPreset,
    decorativePaused,
    sceneMetrics,
    escapeGhost, ghostNotice, getGestureSnapshot,
    cameraFps,
    videoResolution,
    captureSharedFrame,
  ])

  return (
    <VisionContext.Provider value={value}>
      {stream && (
        <video
          ref={sharedVideoRef}
          className="shared-video-source"
          autoPlay
          muted
          playsInline
          aria-hidden="true"
          onLoadedMetadata={e => {
            const v = e.currentTarget
            if (v.videoWidth && v.videoHeight) setVideoResolution({ width: v.videoWidth, height: v.videoHeight })
          }}
          onResize={e => {
            const v = e.currentTarget
            if (v.videoWidth && v.videoHeight) setVideoResolution({ width: v.videoWidth, height: v.videoHeight })
          }}
          onPlaying={e => {
            const v = e.currentTarget
            if (v.videoWidth && v.videoHeight) setVideoResolution({ width: v.videoWidth, height: v.videoHeight })
            setPlayBlocked(false)
            setVideoPlaying(true)
          }}
        />
      )}
      {children}
    </VisionContext.Provider>
  )
}
