import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { I18nProvider, useI18n } from './i18n'
import type { RoomId } from './rooms/registry'
import { VisionRoom } from './rooms/node_01/vision/VisionRoom'
import { TerminalLanding } from './terminal/TerminalLanding'
import {
  ACCESS_GRANTED_HOLD_MS,
  FADE_DURATION_MS,
  isEnteringFlow,
  SCENE_TIMEOUT_MS,
  type FlowState,
} from './terminal/flow'

function SoftlabShell() {
  const { t } = useI18n()
  const [flow, setFlow] = useState<FlowState>('TERMINAL')
  const [activeRoom, setActiveRoom] = useState<RoomId | null>(null)
  const [visitedRooms, setVisitedRooms] = useState<Set<RoomId>>(() => new Set())
  const [hasBooted, setHasBooted] = useState(false)
  const [sceneReady, setSceneReady] = useState(false)
  const [sceneError, setSceneError] = useState<string | null>(null)
  const [loadStep, setLoadStep] = useState(0)
  const [warningMask, setWarningMask] = useState(0)
  const [recoveryStep, setRecoveryStep] = useState(0)
  const [timelineDone, setTimelineDone] = useState(false)
  const [fadingOut, setFadingOut] = useState(false)   
  const [loadAttempt, setLoadAttempt] = useState(0)

  const prefersReduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  )
  const quickReturn = Boolean(activeRoom && visitedRooms.has(activeRoom))

  // Keep latest room id in ref so fade timeout never restarts on unrelated renders.
  const activeRoomRef = useRef<RoomId | null>(activeRoom)
  activeRoomRef.current = activeRoom

  const handleBootComplete = useCallback(() => {
    setHasBooted(true)
  }, [])

  const openRoomSelector = useCallback(() => {
    setFlow(prev => (prev === 'TERMINAL' ? 'ROOM_SELECTION' : prev))
  }, [])

  const closeRoomSelector = useCallback(() => {
    setFlow(prev => (prev === 'ROOM_SELECTION' ? 'TERMINAL' : prev))
  }, [])

  const resetEntryState = useCallback(() => {
    setLoadStep(0)
    setWarningMask(0)
    setRecoveryStep(0)
    setTimelineDone(false)
    setFadingOut(false)
    setSceneReady(false)
    setSceneError(null)
  }, [])

  const startRoomEntry = useCallback((roomId: RoomId) => {
    setHasBooted(true)
    setActiveRoom(roomId)
    resetEntryState()
    const isRepeat = visitedRooms.has(roomId)
    if (isRepeat || prefersReduced) {
      setLoadStep(4)
      setRecoveryStep(4)
      setTimelineDone(true)
      setFlow('RECOVERY')
    } else {
      setFlow('LOADING')
    }
    // Preload the 3D scene chunk concurrently while the terminal sequence plays.
    void import('./scene/RoomScene').catch(err => {
      setSceneError(err instanceof Error ? err.message : t.terminal.loadErrorHint)
    })
  }, [visitedRooms, prefersReduced, resetEntryState, t.terminal.loadErrorHint])

  const skipLoadingSequence = useCallback(() => {
    setLoadStep(4)
    setWarningMask(0)
    setRecoveryStep(4)
    setTimelineDone(true)
    setFlow(prev => (
      prev === 'LOADING' || prev === 'SIMULATED_WARNINGS' || prev === 'RECOVERY'
        ? 'RECOVERY'
        : prev
    ))
  }, [])

  const handleSceneReady = useCallback(() => {
    setSceneReady(true)
  }, [])

  const handleSceneError = useCallback((msg: string) => {
    setWarningMask(0)
    setSceneError(msg)
    setFlow('LOAD_ERROR')
  }, [])

  const handleCancelEnter = useCallback(() => {
    setActiveRoom(null)
    resetEntryState()
    setFlow('TERMINAL')
  }, [resetEntryState])

  const handleRetryEnter = useCallback(() => {
    if (!activeRoomRef.current) return
    resetEntryState()
    setLoadAttempt(n => n + 1)
    if (quickReturn || prefersReduced) {
      setLoadStep(4)
      setRecoveryStep(4)
      setTimelineDone(true)
      setFlow('RECOVERY')
    } else {
      setFlow('LOADING')
    }
    void import('./scene/RoomScene').catch(err => {
      setSceneError(err instanceof Error ? err.message : t.terminal.loadErrorHint)
    })
  }, [resetEntryState, quickReturn, prefersReduced, t.terminal.loadErrorHint])

  const handleExitToTerminal = useCallback(() => {
    setActiveRoom(null)
    resetEntryState()
    setFlow('TERMINAL')
  }, [resetEntryState])

  // Timeline driver: LOADING -> SIMULATED_WARNINGS -> RECOVERY (unaffected by lang changes).
  useEffect(() => {
    if (!activeRoom) return
    if (flow !== 'LOADING' && flow !== 'SIMULATED_WARNINGS' && flow !== 'RECOVERY') return
    if (timelineDone || quickReturn || prefersReduced) return

    // Only run the full sequence once per entry attempt; keyed by activeRoom + loadAttempt.
    const timers: number[] = [
      window.setTimeout(() => setLoadStep(1), 60),
      window.setTimeout(() => setLoadStep(2), 360),
      window.setTimeout(() => setLoadStep(3), 680),
      window.setTimeout(() => setLoadStep(4), 1000),
      window.setTimeout(() => {
        setFlow('SIMULATED_WARNINGS')
        setWarningMask(1)
      }, 1160),
      window.setTimeout(() => setWarningMask(3), 1520),
      window.setTimeout(() => setWarningMask(7), 1880),
      window.setTimeout(() => {
        setFlow('RECOVERY')
        setRecoveryStep(1)
      }, 2320),
      window.setTimeout(() => setRecoveryStep(2), 2660),
      window.setTimeout(() => setRecoveryStep(3), 2960),
      window.setTimeout(() => {
        setWarningMask(0)
        setRecoveryStep(4)
        setTimelineDone(true)
      }, 3280),
    ]
    return () => timers.forEach(id => window.clearTimeout(id))
    // Intentionally excludes `flow` so stepping LOADING -> SIMULATED_WARNINGS -> RECOVERY doesn't clear timers;
    // includes `timelineDone` so skipping immediately cancels all remaining staggered timers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoom, loadAttempt, timelineDone, quickReturn, prefersReduced])

  // Watch for real scene errors during entry.
  useEffect(() => {
    if (sceneError && isEnteringFlow(flow) && flow !== 'LOAD_ERROR') {
      setWarningMask(0)
      setFlow('LOAD_ERROR')
    }
  }, [sceneError, flow])

  // Timeout guard: never let the user get stuck if 3D scene fails to become ready.
  useEffect(() => {
    if (!timelineDone || sceneReady || sceneError) return
    if (flow !== 'RECOVERY') return
    const timer = window.setTimeout(() => {
      setWarningMask(0)
      setSceneError(t.terminal.loadErrorHint)
      setFlow('LOAD_ERROR')
    }, SCENE_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [timelineDone, sceneReady, sceneError, flow, t.terminal.loadErrorHint])

  // Gate: transition RECOVERY -> ACCESS_GRANTED once BOTH timelineDone and sceneReady are true.
  useEffect(() => {
    if (flow === 'RECOVERY' && timelineDone && sceneReady && !sceneError) {
      setWarningMask(0)
      setFlow('ACCESS_GRANTED')
    }
  }, [flow, timelineDone, sceneReady, sceneError])

  // Dedicated transition timer: ACCESS_GRANTED -> fade out terminal -> ROOM_ACTIVE.
  // Never cancels itself on state updates because `flow` stays 'ACCESS_GRANTED' untilROOM_ACTIVE!
  useEffect(() => {
    if (flow !== 'ACCESS_GRANTED') return
    const holdDelay = quickReturn || prefersReduced ? 80 : ACCESS_GRANTED_HOLD_MS
    const fadeDelay = quickReturn || prefersReduced ? 120 : FADE_DURATION_MS

    let fadeTimer = 0
    const holdTimer = window.setTimeout(() => {
      setFadingOut(true)
      fadeTimer = window.setTimeout(() => {
        const room = activeRoomRef.current
        if (room) {
          setVisitedRooms(prev => new Set(prev).add(room))
        }
        setFlow('ROOM_ACTIVE')
        setFadingOut(false)
      }, fadeDelay)
    }, holdDelay)

    return () => {
      window.clearTimeout(holdTimer)
      window.clearTimeout(fadeTimer)
    }
  }, [flow, quickReturn, prefersReduced])

  const showRoomLayer = activeRoom === 'node_01' && (isEnteringFlow(flow) || flow === 'ROOM_ACTIVE')
  const roomVisible = flow === 'ROOM_ACTIVE' || fadingOut

  return (
    <div className="app-stage">
      {showRoomLayer && (
        <VisionRoom
          key={`${activeRoom}-${loadAttempt}`}
          visible={roomVisible}
          onSceneReady={handleSceneReady}
          onSceneError={handleSceneError}
          onExitToTerminal={handleExitToTerminal}
        />
      )}

      {flow !== 'ROOM_ACTIVE' && (
        <TerminalLanding
          flow={flow}
          alreadyBooted={hasBooted}
          quickReturn={quickReturn}
          loadStep={loadStep}
          warningMask={warningMask}
          recoveryStep={recoveryStep}
          sceneReady={sceneReady}
          sceneError={sceneError}
          fadingOut={fadingOut}
          onBootComplete={handleBootComplete}
          onOpenSelector={openRoomSelector}
          onCloseSelector={closeRoomSelector}
          onSelectRoom={startRoomEntry}
          onSkipLoading={skipLoadingSequence}
          onCancelEnter={handleCancelEnter}
          onRetryEnter={handleRetryEnter}
        />
      )}
    </div>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <SoftlabShell />
    </I18nProvider>
  )
}
