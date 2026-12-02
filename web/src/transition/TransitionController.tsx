import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { getRoom, type RoomId } from '../rooms/registry'
import { softlabSound } from '../terminal/sound'
import { TerminalWindow } from '../terminal/TerminalWindow'
import { computeAdaptiveQuality, type QualityProfile } from './AdaptiveQuality'
import {
  computeAcceleratedFloodVisibleCount,
  computeFloodLineCount,
  generateConnectionLogs,
  generateFatalGlitchLogs,
  generateOverloadLogs,
  type FloodLogEntry,
} from './ErrorFlood'
import { captureTerminalWindow, type CapturedTerminal } from './TerminalCapture'
import {
  isSceneMountedPhase,
  isTerminalVisiblePhase,
  isTransitionRunning,
  phaseAtElapsedMs,
  TRANSITION_TIMELINE_MS,
  type RoomRevealPhase,
  type TransitionPhase,
} from './types'

const VoxelDestruction = lazy(() => import('./VoxelDestruction'))

interface TransitionControllerProps {
  onRenderRoom: (params: {
    roomId: RoomId
    loadAttempt: number
    revealPhase: RoomRevealPhase
    onSceneReady: () => void
    onSceneError: (msg: string) => void
    onExitToTerminal: () => void
  }) => React.ReactNode
}

export function TransitionController({ onRenderRoom }: TransitionControllerProps) {
  const { lang, t } = useI18n()

  const [phase, setPhase] = useState<TransitionPhase>('idle')
  const [activeRoom, setActiveRoom] = useState<RoomId | null>(null)
  const [selectingRoom, setSelectingRoom] = useState(false)
  const [hasBooted, setHasBooted] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState(false)
  const [sceneReady, setSceneReady] = useState(false)
  const [sceneError, setSceneError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)

  const [floodLogs, setFloodLogs] = useState<FloodLogEntry[]>([])
  const [glitchProgress, setGlitchProgress] = useState(0)
  const [glitchTick, setGlitchTick] = useState(0)
  const [captureBundle, setCaptureBundle] = useState<{
    capture: CapturedTerminal
    quality: QualityProfile
  } | null>(null)
  const [voxelReady, setVoxelReady] = useState(false)

  const windowRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef(0)
  const activeRoomRef = useRef<RoomId | null>(activeRoom)
  activeRoomRef.current = activeRoom
  const phaseRef = useRef<TransitionPhase>(phase)
  phaseRef.current = phase
  const sceneReadyRef = useRef(sceneReady)
  sceneReadyRef.current = sceneReady
  const sceneErrorRef = useRef(sceneError)
  sceneErrorRef.current = sceneError

  const prefersReduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )

  const stopTimeline = useCallback(() => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
  }, [])

  const resetTransitionArtifacts = useCallback(() => {
    stopTimeline()
    setFloodLogs([])
    setGlitchProgress(0)
    setGlitchTick(0)
    setCaptureBundle(null)
    setVoxelReady(false)
    setSceneReady(false)
    setSceneError(null)
  }, [stopTimeline])

  useEffect(() => {
    return () => {
      stopTimeline()
      softlabSound.stopAll()
    }
  }, [stopTimeline])

  const handleToggleSound = useCallback(() => {
    setSoundEnabled(prev => {
      const next = !prev
      softlabSound.setEnabled(next)
      return next
    })
  }, [])

  const handleBootComplete = useCallback(() => {
    setHasBooted(true)
  }, [])

  const handleOpenSelector = useCallback(() => {
    if (phaseRef.current === 'idle') {
      setSelectingRoom(true)
    }
  }, [])

  const handleCloseSelector = useCallback(() => {
    setSelectingRoom(false)
  }, [])

  const handleSceneReady = useCallback(() => {
    setSceneReady(true)
  }, [])

  const handleSceneError = useCallback((msg: string) => {
    stopTimeline()
    softlabSound.stopAll()
    setCaptureBundle(null)
    setVoxelReady(false)
    setSceneError(msg)
    setPhase('failed')
  }, [stopTimeline])

  const startRoomEntry = useCallback(
    (roomId: RoomId) => {
      if (isTransitionRunning(phaseRef.current)) return
      setHasBooted(true)
      setSelectingRoom(false)
      setActiveRoom(roomId)
      resetTransitionArtifacts()

      void import('./VoxelDestruction').catch(() => {})
      void import('../scene/RoomScene').catch(err => {
        handleSceneError(err instanceof Error ? err.message : t.terminal.loadErrorHint)
      })

      if (prefersReduced) {
        setPhase('reveal')
        return
      }

      setPhase('connecting')
    },
    [prefersReduced, resetTransitionArtifacts, handleSceneError, t.terminal.loadErrorHint],
  )

  const handleSkipTransition = useCallback(() => {
    if (!isTransitionRunning(phaseRef.current)) return
    stopTimeline()
    softlabSound.stopAll()
    setCaptureBundle(null)
    setVoxelReady(false)
    setFloodLogs([])
    if (sceneReadyRef.current && !sceneErrorRef.current) {
      setPhase('completed')
    } else {
      setPhase('reveal')
    }
  }, [stopTimeline])

  const handleCancelEnter = useCallback(() => {
    resetTransitionArtifacts()
    softlabSound.stopAll()
    setActiveRoom(null)
    setPhase('idle')
  }, [resetTransitionArtifacts])

  const handleRetryEnter = useCallback(() => {
    const room = activeRoomRef.current
    if (!room) return
    resetTransitionArtifacts()
    setLoadAttempt(n => n + 1)
    void import('./VoxelDestruction').catch(() => {})
    void import('../scene/RoomScene').catch(err => {
      handleSceneError(err instanceof Error ? err.message : t.terminal.loadErrorHint)
    })
    setPhase(prefersReduced ? 'reveal' : 'connecting')
  }, [resetTransitionArtifacts, prefersReduced, handleSceneError, t.terminal.loadErrorHint])

  const handleExitToTerminal = useCallback(() => {
    resetTransitionArtifacts()
    softlabSound.stopAll()
    setActiveRoom(null)
    setSelectingRoom(false)
    setPhase('idle')
  }, [resetTransitionArtifacts])

  const timelineRunning = isTransitionRunning(phase)
  const timelineLang = useRef(lang)
  timelineLang.current = lang

  // Unified rAF timeline driver: connecting -> overload -> glitch -> collapse -> reveal -> completed.
  useEffect(() => {
    if (!activeRoom || !timelineRunning || phaseRef.current !== 'connecting') return
    const lang = timelineLang.current

    const room = getRoom(activeRoom)
    const connLogs = generateConnectionLogs(room, lang)

    const bodyEl = bodyRef.current
    const bodyHeight = bodyEl?.clientHeight ?? 360
    const bodyStyle = bodyEl ? window.getComputedStyle(bodyEl) : null
    const fontSizePx = bodyStyle ? parseFloat(bodyStyle.fontSize) || 14 : 14
    const lineHeightPx = bodyStyle ? parseFloat(bodyStyle.lineHeight) || fontSizePx * 1.5 : 21
    const isMobile = typeof window !== 'undefined' && (window.innerWidth <= 720 || window.matchMedia('(pointer: coarse)').matches)

    const floodCount = computeFloodLineCount({
      viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 800,
      terminalBodyHeight: bodyHeight,
      fontSizePx,
      lineHeightPx,
      isMobile,
    })
    const overloadLogs = generateOverloadLogs(floodCount, lang)
    const fatalLogs = generateFatalGlitchLogs(lang)

    softlabSound.playConnect()

    const startTime = performance.now()
    let lastShownConn = 0
    let lastShownFlood = 0
    let fatalAppended = false
    let rumblePlayed = false
    let captureDone = false
    let revealChimePlayed = false
    let lastTickStep = -1
    let lastErrorTickAudioAt = 0

    const step = (now: number) => {
      const elapsed = now - startTime
      const targetPhase = phaseAtElapsedMs(elapsed)

      if (targetPhase === 'connecting') {
        const count = elapsed < 120 ? 1 : elapsed < 250 ? 2 : 3
        if (count !== lastShownConn) {
          lastShownConn = count
          setFloodLogs(connLogs.slice(0, count))
        }
      } else if (targetPhase === 'overload') {
        if (phaseRef.current !== 'overload') {
          setPhase('overload')
        }
        const u =
          (elapsed - TRANSITION_TIMELINE_MS.connectingEnd) /
          (TRANSITION_TIMELINE_MS.overloadEnd - TRANSITION_TIMELINE_MS.connectingEnd)
        const visibleFlood = computeAcceleratedFloodVisibleCount(u, overloadLogs.length)
        if (visibleFlood !== lastShownFlood) {
          lastShownFlood = visibleFlood
          setFloodLogs([...connLogs, ...overloadLogs.slice(0, visibleFlood)])
          if (now - lastErrorTickAudioAt > Math.max(45, 115 - u * 70)) {
            lastErrorTickAudioAt = now
            softlabSound.playErrorTick(u)
          }
        }
      } else if (targetPhase === 'glitch') {
        if (phaseRef.current !== 'glitch') {
          setPhase('glitch')
        }
        if (!fatalAppended) {
          fatalAppended = true
          setFloodLogs([...connLogs, ...overloadLogs, ...fatalLogs])
        }
        if (!rumblePlayed) {
          rumblePlayed = true
          softlabSound.playGlitchRumble()
        }
        const gU = Math.min(
          1,
          Math.max(
            0,
            (elapsed - TRANSITION_TIMELINE_MS.overloadEnd) /
              (TRANSITION_TIMELINE_MS.glitchEnd - TRANSITION_TIMELINE_MS.overloadEnd),
          ),
        )
        const tickStep = Math.floor(elapsed / 42)
        if (tickStep !== lastTickStep) {
          lastTickStep = tickStep
          setGlitchProgress(gU)
          setGlitchTick(tickStep)
        }
      } else if (targetPhase === 'collapse') {
        if (!captureDone) {
          captureDone = true
          setGlitchProgress(0)
          const winEl = windowRef.current
          if (winEl) {
            const rect = winEl.getBoundingClientRect()
            const quality = computeAdaptiveQuality(rect.width, rect.height)
            const capture = captureTerminalWindow(
              winEl,
              quality.cols,
              quality.rows,
              quality.captureScale,
            )
            setCaptureBundle({ capture, quality })
          }
          setPhase('collapse')
        }
      } else if (targetPhase === 'reveal') {
        if (phaseRef.current !== 'reveal') {
          setPhase('reveal')
        }
        if (!revealChimePlayed && sceneReadyRef.current) {
          revealChimePlayed = true
          softlabSound.playRoomReveal()
        }
      } else if (targetPhase === 'completed') {
        if (sceneReadyRef.current && !sceneErrorRef.current) {
          setCaptureBundle(null)
          setVoxelReady(false)
          setFloodLogs([])
          setPhase('completed')
          rafRef.current = 0
          return
        }
        // Hold safely in reveal until sceneReady arrives (or timeout guard triggers).
        if (phaseRef.current !== 'reveal') {
          setPhase('reveal')
        }
      }

      rafRef.current = window.requestAnimationFrame(step)
    }

    rafRef.current = window.requestAnimationFrame(step)
    return () => stopTimeline()
  }, [activeRoom, loadAttempt, timelineRunning, stopTimeline])

  // Reduced-motion quick reveal completion once scene is ready.
  useEffect(() => {
    if (!prefersReduced || phase !== 'reveal' || !sceneReady || sceneError) return
    const id = window.setTimeout(() => {
      setFloodLogs([])
      setPhase('completed')
    }, TRANSITION_TIMELINE_MS.reducedMotionReveal)
    return () => window.clearTimeout(id)
  }, [prefersReduced, phase, sceneReady, sceneError])

  // Safety timeout guard if 3D scene fails to become ready in reveal.
  useEffect(() => {
    if (phase !== 'reveal' || sceneReady || sceneError) return
    const timer = window.setTimeout(() => {
      handleSceneError(t.terminal.loadErrorHint)
    }, TRANSITION_TIMELINE_MS.sceneTimeout)
    return () => window.clearTimeout(timer)
  }, [phase, sceneReady, sceneError, handleSceneError, t.terminal.loadErrorHint])

  const showRoom = activeRoom === 'node_01' && isSceneMountedPhase(phase)
  const showTerminal = phase !== 'completed' && (isTerminalVisiblePhase(phase) || phase === 'collapse' || phase === 'reveal')

  const revealPhase: RoomRevealPhase = useMemo(() => {
    if (phase === 'completed') return 'active'
    if (phase === 'reveal') return sceneReady ? 'revealing' : 'hidden'
    if (phase === 'collapse' && sceneReady && voxelReady) return 'behind-voxels'
    return 'hidden'
  }, [phase, sceneReady, voxelReady])

  const handleFirstVoxelFrame = useCallback(() => {
    setVoxelReady(true)
  }, [])

  const handleVoxelContextLost = useCallback(() => {
    // Graceful WebGL fallback: clear voxel overlay and transition straight to room reveal.
    setCaptureBundle(null)
    setVoxelReady(false)
    if (phaseRef.current === 'collapse') {
      setPhase('reveal')
    }
  }, [])

  return (
    <div className="app-stage">
      {showRoom &&
        activeRoom &&
        onRenderRoom({
          roomId: activeRoom,
          loadAttempt,
          revealPhase,
          onSceneReady: handleSceneReady,
          onSceneError: handleSceneError,
          onExitToTerminal: handleExitToTerminal,
        })}

      {showTerminal && (
        <TerminalWindow
          phase={phase}
          selectingRoom={selectingRoom}
          alreadyBooted={hasBooted}
          soundEnabled={soundEnabled}
          floodLogs={floodLogs}
          glitchProgress={glitchProgress}
          glitchTick={glitchTick}
          voxelReady={voxelReady}
          sceneError={sceneError}
          windowRef={windowRef}
          bodyRef={bodyRef}
          onBootComplete={handleBootComplete}
          onToggleSound={handleToggleSound}
          onOpenSelector={handleOpenSelector}
          onCloseSelector={handleCloseSelector}
          onSelectRoom={startRoomEntry}
          onSkipTransition={handleSkipTransition}
          onCancelEnter={handleCancelEnter}
          onRetryEnter={handleRetryEnter}
        />
      )}

      {captureBundle && (phase === 'collapse' || phase === 'reveal') && (
        <Suspense fallback={null}>
          <VoxelDestruction
            capture={captureBundle.capture}
            quality={captureBundle.quality}
            collapseDurationMs={
              TRANSITION_TIMELINE_MS.revealEnd - TRANSITION_TIMELINE_MS.glitchEnd
            }
            onFirstFrameRendered={handleFirstVoxelFrame}
            onVoxelImpact={intensity => softlabSound.playVoxelImpact(intensity)}
            onContextLost={handleVoxelContextLost}
          />
        </Suspense>
      )}
    </div>
  )
}
