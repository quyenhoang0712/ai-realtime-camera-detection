export type CoreSource = 'system' | 'room' | 'vision' | 'terminal' | 'pip' | 'core'

export type CorePermission =
  | 'vision.camera'
  | 'vision.ghost'
  | 'room.navigate'
  | 'terminal.exec'
  | 'pip.read'

export type GhostLifecycleState =
  | 'IDLE'
  | 'GESTURE_DETECTED'
  | 'CHARGING'
  | 'DISSOLVING'
  | 'GHOST_ACTIVE'
  | 'RESTORING'

/**
 * Typed Core Event Contracts (Phase 05 — Core Engine V1).
 * Raw camera frames and biometric hand landmarks are strictly prohibited in event payloads.
 */
export interface CoreEventMap {
  'system.ready': {
    version: string
    mode: string
  }
  'room.enter': {
    roomId: string
    attempt: number
  }
  'room.exit': {
    roomId: string
  }
  'camera.started': {
    facing: 'user' | 'environment'
    width: number
    height: number
  }
  'camera.stopped': {
    reason: 'user' | 'exit' | 'error' | 'disabled'
  }
  'gesture.detected': {
    gesture: 'index_hold' | 'open_palm'
    handLabel: 'Left' | 'Right' | '?'
    state: GhostLifecycleState
    progress: number
  }
  'vision.ghost.activated': {
    trigger: 'gesture' | 'terminal' | 'api'
  }
  'vision.ghost.deactivated': {
    trigger: 'gesture' | 'escape' | 'terminal' | 'camera_stop' | 'mask_lost' | 'api'
  }
  'terminal.command.executed': {
    command: string
    ok: boolean
    source: 'root' | 'dev'
  }
  'pip.action.selected': {
    goal: string
    action: string
    animation: string
  }
}

export type CoreEventType = keyof CoreEventMap

export interface CoreEvent<K extends CoreEventType = CoreEventType> {
  readonly id: string
  readonly type: K
  readonly source: CoreSource
  readonly timestamp: number
  readonly payload: Readonly<CoreEventMap[K]>
}

export interface EmitOptions {
  dedupeKey?: string
  dedupeWindowMs?: number
  timestamp?: number
}

export type CoreEventHandler<K extends CoreEventType = CoreEventType> = (event: CoreEvent<K>) => void
export type CoreAnyEventHandler = (event: CoreEvent) => void
export type Unsubscribe = () => void

export interface CoreState {
  readonly systemReady: boolean
  readonly activeRoom: string | null
  readonly cameraLive: boolean
  readonly cameraFacing: 'user' | 'environment'
  readonly ghostState: GhostLifecycleState
  readonly ghostActive: boolean
  readonly ghostBackgroundReady: boolean
  readonly lastCommand: string | null
  readonly lastPipAction: string | null
}

export interface CoreCommandContext {
  source: CoreSource
  timestamp: number
  state: CoreState
}

export interface CoreCommandResult<T = unknown> {
  ok: boolean
  code: 'OK' | 'NOT_FOUND' | 'INVALID_PAYLOAD' | 'PERMISSION_DENIED' | 'DUPLICATE_IGNORED' | 'EXECUTION_ERROR'
  message: string
  data?: T
}

export interface CoreCommandDefinition<TPayload = unknown, TData = unknown> {
  id: string
  description: string
  permissions?: readonly CorePermission[]
  dedupeMs?: number
  validate?: (payload: unknown) => payload is TPayload
  execute: (payload: TPayload, ctx: CoreCommandContext) => CoreCommandResult<TData> | void
}

export interface CoreModule {
  readonly id: string
  readonly scope: string
  init: () => void | Unsubscribe
}

export interface ReadOnlyCoreEvents {
  on<K extends CoreEventType>(type: K, handler: CoreEventHandler<K>): Unsubscribe
  onAny(handler: CoreAnyEventHandler): Unsubscribe
  getRecentEvents(limit?: number): readonly CoreEvent[]
}
