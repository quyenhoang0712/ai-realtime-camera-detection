export type TransitionPhase =
  | 'idle'
  | 'connecting'
  | 'wireframe'
  | 'materials'
  | 'lighting'
  | 'completed'
  | 'failed'
  | 'cancelled'

export type ReconstructionStage = 'hidden' | 'wireframe' | 'materials' | 'lighting' | 'active'

// Target timeline in milliseconds (~2.8s total once assets are ready).
export const RECONSTRUCTION_TIMELINE_MS = {
  connectingEnd: 700,
  wireframeEnd: 1450,
  materialsEnd: 2150,
  lightingEnd: 2800,
  sceneTimeout: 12000,
  animationStallTimeout: 6500,
  reducedMotionReveal: 240,
} as const

export function isTransitionRunning(phase: TransitionPhase): boolean {
  return (
    phase === 'connecting' ||
    phase === 'wireframe' ||
    phase === 'materials' ||
    phase === 'lighting'
  )
}

export function isTerminalVisiblePhase(phase: TransitionPhase): boolean {
  return (
    phase === 'idle' ||
    phase === 'connecting' ||
    phase === 'failed' ||
    phase === 'cancelled'
  )
}

export function isSceneMountedPhase(phase: TransitionPhase): boolean {
  return (
    phase === 'connecting' ||
    phase === 'wireframe' ||
    phase === 'materials' ||
    phase === 'lighting' ||
    phase === 'completed'
  )
}

export function phaseAtElapsedMs(elapsedMs: number): TransitionPhase {
  if (elapsedMs < RECONSTRUCTION_TIMELINE_MS.connectingEnd) return 'connecting'
  if (elapsedMs < RECONSTRUCTION_TIMELINE_MS.wireframeEnd) return 'wireframe'
  if (elapsedMs < RECONSTRUCTION_TIMELINE_MS.materialsEnd) return 'materials'
  if (elapsedMs < RECONSTRUCTION_TIMELINE_MS.lightingEnd) return 'lighting'
  return 'completed'
}

export function toReconstructionStage(phase: TransitionPhase): ReconstructionStage {
  switch (phase) {
    case 'wireframe':
      return 'wireframe'
    case 'materials':
      return 'materials'
    case 'lighting':
      return 'lighting'
    case 'completed':
      return 'active'
    default:
      return 'hidden'
  }
}
