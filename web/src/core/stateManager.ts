import type { CoreState, Unsubscribe } from './types'

export const INITIAL_CORE_STATE: CoreState = Object.freeze({
  systemReady: false,
  activeRoom: null,
  cameraLive: false,
  cameraFacing: 'user',
  ghostState: 'IDLE',
  ghostActive: false,
  ghostBackgroundReady: false,
  lastCommand: null,
  lastPipAction: null,
})

export class CoreStateManager {
  private state: CoreState = INITIAL_CORE_STATE
  private listeners = new Set<(state: CoreState) => void>()

  getState(): CoreState {
    return this.state
  }

  patch(partial: Partial<CoreState>): CoreState {
    let changed = false
    for (const key of Object.keys(partial) as (keyof CoreState)[]) {
      if (partial[key] !== undefined && this.state[key] !== partial[key]) {
        changed = true
        break
      }
    }
    if (!changed) return this.state
    this.state = Object.freeze({ ...this.state, ...partial })
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(this.state)
      } catch {
        // Isolate subscriber errors
      }
    }
    return this.state
  }

  subscribe(listener: (state: CoreState) => void): Unsubscribe {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  reset(): void {
    this.state = INITIAL_CORE_STATE
    this.listeners.clear()
  }
}
