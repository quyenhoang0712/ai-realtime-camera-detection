export type TransitionPhase =
  | 'idle'
  | 'connecting'
  | 'overload'
  | 'glitch'
  | 'collapse'
  | 'reveal'
  | 'completed'
  | 'failed'
  | 'cancelled'

export type RoomRevealPhase = 'hidden' | 'behind-voxels' | 'revealing' | 'active'

// Target desktop/mobile timeline in milliseconds (~4.8s total).
export const TRANSITION_TIMELINE_MS = {
  connectingEnd: 400,
  overloadEnd: 1700,
  glitchEnd: 2300,
  collapseEnd: 4000,
  revealEnd: 4800,
  sceneTimeout: 12000,
  reducedMotionReveal: 280,
} as const

export function isTransitionRunning(phase: TransitionPhase): boolean {
  return (
    phase === 'connecting' ||
    phase === 'overload' ||
    phase === 'glitch' ||
    phase === 'collapse' ||
    phase === 'reveal'
  )
}

export function isTerminalVisiblePhase(phase: TransitionPhase): boolean {
  return (
    phase === 'idle' ||
    phase === 'connecting' ||
    phase === 'overload' ||
    phase === 'glitch' ||
    phase === 'failed' ||
    phase === 'cancelled'
  )
}

export function isSceneMountedPhase(phase: TransitionPhase): boolean {
  return (
    phase === 'connecting' ||
    phase === 'overload' ||
    phase === 'glitch' ||
    phase === 'collapse' ||
    phase === 'reveal' ||
    phase === 'completed'
  )
}

export function phaseAtElapsedMs(elapsedMs: number): TransitionPhase {
  if (elapsedMs < TRANSITION_TIMELINE_MS.connectingEnd) return 'connecting'
  if (elapsedMs < TRANSITION_TIMELINE_MS.overloadEnd) return 'overload'
  if (elapsedMs < TRANSITION_TIMELINE_MS.glitchEnd) return 'glitch'
  if (elapsedMs < TRANSITION_TIMELINE_MS.collapseEnd) return 'collapse'
  if (elapsedMs < TRANSITION_TIMELINE_MS.revealEnd) return 'reveal'
  return 'completed'
}
