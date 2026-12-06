import { usePublicControls, toolAvailable } from '../../../config/publicControls'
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
import { Effects } from '../../../camera/vision/effects'
import { HandCounts, type Hand } from '../../../camera/vision/hands'
import { defaults, type Settings } from '../../../camera/vision/gestures'
import { startTracking } from '../../../camera/vision/session'
import atlasUrl from '../../../camera/vision/particles.png'
import { createCanvasSlots, resolveCanvasTarget, setCanvasSlot } from './canvasRouter'
import type { WorkspaceId } from './interactions'
import { localDaypart, type Daypart, type LightingMode } from '../../../scene/lighting'
import { PIP_LIGHTING_EVENT } from '../../../pip/PipContext'

export type MonitorTab = 'camera' | 'pipeline' | 'tracking' | 'system'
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

export interface PipelineStage {
  id: string
  label: string
  detail: string
  state: 'idle' | 'active' | 'paused' | 'error'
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

export function translateEffectName(name: string, t: Dictionary): string {
  if (name === 'Heart') return t.camera.effects.heart
  if (name === 'Two-hand heart') return t.camera.effects.heartPair
  if (name === 'Energy Cube') return t.camera.effects.cube
  if (name === 'Energy Portal') return t.camera.effects.portal
  return name
}

export interface VisionContextValue {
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
  pipelineStages: PipelineStage[]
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
  const [settings, setSettings] = useState<Settings>(defaults)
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
  const effectsRef = useRef(new Effects())
  const renderFpsRef = useRef(0)
  const atlasRef = useRef<HTMLImageElement | null>(null)

  useLayoutEffect(() => {
    expandedRef.current = expanded
    activeTabRef.current = activeTab
  }, [expanded, activeTab])

  useEffect(() => { settingsRef.current = settings }, [settings])
  useEffect(() => { facingRef.current = webcam.facing }, [webcam.facing])
  useEffect(() => {
    const img = new Image()
    img.src = atlasUrl
    atlasRef.current = img
    return () => {
      atlasRef.current = null
    }
  }, [])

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
    if (!stream || !videoPlaying || !video || !settings.tracking) {
      effectsRef.current = new Effects()
      setTelemetry(prev => ({
        ...INITIAL_TELEMETRY,
        renderFps: stream ? prev.renderFps : 0,
      }))
      return
    }

    const counts = new HandCounts()
    const effects = new Effects()
    effectsRef.current = effects
    let lastReport = 0
    let latestBackend = 'worker · wasm/cpu'

    setTelemetry(prev => ({ ...prev, modelStatus: 'loading', backend: latestBackend }))

    const stop = startTracking(
      video,
      sample => {
        const hands = counts.read(sample.hands, sample.aspect)
        const now = performance.now() / 1000
        effects.sample(hands, sample.aspect, settingsRef.current, now)
        latestBackend = sample.backend
        if (now - lastReport >= 0.18) {
          lastReport = now
          const known = hands.flatMap(h => (h.count === null ? [] : [h.count]))
          const total = known.reduce((a, b) => a + b, 0)
          const totalFingers = hands.length
            ? known.length === hands.length ? String(total) : known.length ? `${total}+` : '?'
            : ''
          const activeEffect = effects.active(now)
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
            gesture: activeEffect,
            activeEffect,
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
    )

    return () => {
      stop()
    }
  }, [stream, videoPlaying, settings.tracking, trackingAttempt])

  useEffect(() => {
    const video = sharedVideoRef.current
    if (!stream || !videoPlaying || !video) {
      renderFpsRef.current = 0
      return
    }

    const atlas = atlasRef.current ?? (() => {
      const img = new Image()
      img.src = atlasUrl
      atlasRef.current = img
      return img
    })()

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

    const draw = (ms: number) => {
      raf = requestAnimationFrame(draw)
      if (document.hidden || !video.videoHeight || ms - lastDraw < 30) return
      lastDraw = ms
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

      const maxEdge = mode === 'composite' ? 640 : 960
      const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight))
      const width = Math.max(1, Math.round(video.videoWidth * scale))
      const height = Math.max(1, Math.round(video.videoHeight * scale))
      if (target.width !== width || target.height !== height) {
        target.width = width
        target.height = height
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, width, height)

      const mirroredComposite = mode === 'composite' && facingRef.current === 'user'
      if (mirroredComposite) {
        ctx.setTransform(-height, 0, 0, height, width, 0)
      } else {
        ctx.setTransform(height, 0, 0, height, 0, 0)
      }

      if (mode === 'composite') {
        ctx.drawImage(video, 0, 0, video.videoWidth / video.videoHeight, 1)
      }

      if (settingsRef.current.tracking) {
        effectsRef.current.draw(ctx, video, atlas, settingsRef.current, performance.now() / 1000, false)
      }
    }

    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      renderFpsRef.current = 0
      clearCanvasEl(canvasSlotsRef.current.composite)
      clearCanvasEl(canvasSlotsRef.current.overlay)
      lastDrawnCanvasRef.current = null
    }
  }, [stream, videoPlaying])

  const pipelineStages: PipelineStage[] = useMemo(() => {
    const camLive = webcam.state.status === 'live' && videoPlaying
    const trackingOn = camLive && settings.tracking
    const modelReady = trackingOn && telemetry.modelStatus === 'ready'
    const hasHands = modelReady && telemetry.hands.length > 0
    const translatedEffect = translateEffectName(telemetry.activeEffect, t)
    const hasGesture = modelReady && Boolean(translatedEffect)
    const arEnabled = settings.skeleton || settings.heart || settings.cube || settings.portal
    const arRendering = modelReady && arEnabled && (hasGesture || (settings.skeleton && hasHands))

    const modelState: PipelineStage['state'] = !trackingOn
      ? (camLive ? 'paused' : 'idle')
      : telemetry.modelStatus === 'error' ? 'error'
        : telemetry.modelStatus === 'ready' ? 'active' : 'paused'

    return [
      {
        id: 'input',
        label: t.pipeline.stages.input,
        detail: camLive
          ? (webcam.facing === 'user' ? t.pipeline.states.frontStream : t.pipeline.states.rearStream)
          : webcam.state.status,
        state: camLive ? 'active' : webcam.state.status === 'error' ? 'error' : 'idle',
      },
      {
        id: 'preprocess',
        label: t.pipeline.stages.preprocess,
        detail: trackingOn ? t.pipeline.states.preprocessActive : t.pipeline.states.idle,
        state: trackingOn ? 'active' : camLive ? 'paused' : 'idle',
      },
      {
        id: 'inference',
        label: t.pipeline.stages.inference,
        detail: trackingOn ? `${telemetry.modelStatus} · ${telemetry.backend}` : t.pipeline.states.idle,
        state: modelState,
      },
      {
        id: 'landmarks',
        label: t.pipeline.stages.landmarks,
        detail: hasHands
          ? t.pipeline.states.handsCount(telemetry.hands.length, telemetry.totalLandmarks)
          : modelReady ? t.pipeline.states.zeroHands : t.pipeline.states.idle,
        state: hasHands ? 'active' : modelReady ? 'paused' : 'idle',
      },
      {
        id: 'gesture',
        label: t.pipeline.stages.gesture,
        detail: hasGesture ? translatedEffect : modelReady ? t.pipeline.states.scanning : t.pipeline.states.idle,
        state: hasGesture ? 'active' : modelReady ? 'paused' : 'idle',
      },
      {
        id: 'ar',
        label: t.pipeline.stages.ar,
        detail: arRendering
          ? (translatedEffect || t.pipeline.states.skeletonOnly)
          : arEnabled ? t.pipeline.states.standby : t.pipeline.states.muted,
        state: arRendering ? 'active' : modelReady && arEnabled ? 'paused' : 'idle',
      },
      {
        id: 'output',
        label: t.pipeline.stages.output,
        detail: camLive
          ? `${telemetry.renderFps || '—'} fps · ${expanded ? t.pipeline.states.studioOut : t.pipeline.states.monitorOut}`
          : t.pipeline.states.standby,
        state: camLive ? 'active' : 'idle',
      },
    ]
  }, [webcam.state.status, webcam.facing, videoPlaying, settings, telemetry, expanded, t])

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
    pipelineStages,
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
    pipelineStages,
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
