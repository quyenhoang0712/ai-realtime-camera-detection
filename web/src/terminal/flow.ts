export type FlowState =
  | 'TERMINAL'
  | 'ROOM_SELECTION'
  | 'LOADING'
  | 'SIMULATED_WARNINGS'
  | 'RECOVERY'
  | 'ACCESS_GRANTED'
  | 'ROOM_ACTIVE'
  | 'LOAD_ERROR'

export const SCENE_TIMEOUT_MS = 10000
export const ACCESS_GRANTED_HOLD_MS = 420
export const FADE_DURATION_MS = 360

export function isEnteringFlow(state: FlowState): boolean {
  return (
    state === 'LOADING' ||
    state === 'SIMULATED_WARNINGS' ||
    state === 'RECOVERY' ||
    state === 'ACCESS_GRANTED' ||
    state === 'LOAD_ERROR'
  )
}

export function computeLoadingProgress(
  state: FlowState,
  loadStep: number,
  recoveryStep: number,
  sceneReady: boolean,
): number {
  if (state === 'LOAD_ERROR') return Math.max(20, loadStep * 16)
  if (state === 'ACCESS_GRANTED' || state === 'ROOM_ACTIVE') return 100
  if (state === 'RECOVERY') {
    if (recoveryStep >= 4) return sceneReady ? 100 : 96
    if (recoveryStep === 3) return 92
    if (recoveryStep === 2) return 84
    return 74
  }
  if (state === 'SIMULATED_WARNINGS') return 64
  return Math.min(64, loadStep * 16)
}
