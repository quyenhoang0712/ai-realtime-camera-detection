import { CoreCommandRegistry } from './commandRegistry'
import { CoreCommandRouter } from './commandRouter'
import { CoreEventBus } from './eventBus'
import { CoreEventLogger } from './eventLogger'
import { CoreLifecycleManager } from './lifecycle'
import { CoreModuleRegistry } from './moduleRegistry'
import { CorePermissionManager } from './permissions'
import { CoreStateManager } from './stateManager'
import type { CoreEvent, ReadOnlyCoreEvents } from './types'

export * from './types'
export { CoreEventBus } from './eventBus'
export { CoreEventLogger } from './eventLogger'
export { CoreCommandRegistry } from './commandRegistry'
export { CoreCommandRouter } from './commandRouter'
export { CoreStateManager, INITIAL_CORE_STATE } from './stateManager'
export { CorePermissionManager } from './permissions'
export { CoreLifecycleManager } from './lifecycle'
export { CoreModuleRegistry } from './moduleRegistry'

export interface CoreEngine {
  readonly logger: CoreEventLogger
  readonly events: CoreEventBus
  readonly readOnlyEvents: ReadOnlyCoreEvents
  readonly state: CoreStateManager
  readonly permissions: CorePermissionManager
  readonly commands: CoreCommandRegistry
  readonly router: CoreCommandRouter
  readonly lifecycle: CoreLifecycleManager
  readonly modules: CoreModuleRegistry
  reset(): void
}

export function createCoreEngine(options?: {
  maxLogEntries?: number
  onError?: (err: unknown, event: CoreEvent) => void
}): CoreEngine {
  const logger = new CoreEventLogger(options?.maxLogEntries ?? 100)
  const events = new CoreEventBus(logger, options?.onError)
  const readOnlyEvents = events.createReadOnlyView()
  const state = new CoreStateManager()
  const permissions = new CorePermissionManager()
  const commands = new CoreCommandRegistry()
  const router = new CoreCommandRouter(commands, permissions, state)
  const lifecycle = new CoreLifecycleManager()
  const modules = new CoreModuleRegistry(lifecycle)

  // Keep CoreState synchronized with canonical lifecycle events automatically.
  const bindCoreStateSync = () => {
    events.on('system.ready', () => state.patch({ systemReady: true }))
    events.on('room.enter', e => state.patch({ activeRoom: e.payload.roomId }))
    events.on('room.exit', () =>
      state.patch({
        activeRoom: null,
        cameraLive: false,
        ghostState: 'IDLE',
        ghostActive: false,
        ghostBackgroundReady: false,
      }),
    )
    events.on('camera.started', e =>
      state.patch({ cameraLive: true, cameraFacing: e.payload.facing }),
    )
    events.on('camera.stopped', () =>
      state.patch({
        cameraLive: false,
        ghostState: 'IDLE',
        ghostActive: false,
        ghostBackgroundReady: false,
      }),
    )
    events.on('vision.ghost.activated', () =>
      state.patch({ ghostState: 'GHOST_ACTIVE', ghostActive: true }),
    )
    events.on('vision.ghost.deactivated', () =>
      state.patch({ ghostState: 'IDLE', ghostActive: false }),
    )
    events.on('terminal.command.executed', e =>
      state.patch({ lastCommand: e.payload.command }),
    )
    events.on('pip.action.selected', e =>
      state.patch({ lastPipAction: `${e.payload.goal}:${e.payload.action}` }),
    )
  }

  bindCoreStateSync()

  return {
    logger,
    events,
    readOnlyEvents,
    state,
    permissions,
    commands,
    router,
    lifecycle,
    modules,
    reset() {
      lifecycle.disposeAll()
      modules.clear()
      commands.clear()
      router.clear()
      permissions.reset()
      events.clear()
      logger.clear()
      state.reset()
      bindCoreStateSync()
    },
  }
}

export const softlabCore: CoreEngine = createCoreEngine()
