import type { CoreEngine } from './index'
import type { CoreCommandResult, GhostLifecycleState, Unsubscribe } from './types'

export type GhostCommandAction = 'activate' | 'deactivate' | 'status'
export type GhostTrigger = 'gesture' | 'escape' | 'terminal' | 'camera_stop' | 'mask_lost' | 'api'

export interface GhostCommandPayload {
  action: GhostCommandAction
  trigger?: GhostTrigger
}

export interface GhostControllerPort {
  getState(): GhostLifecycleState
  isBackgroundReady(now: number): boolean
  activateProgrammatic(now: number): boolean
  deactivateProgrammatic(now: number): boolean
}

export function isGhostCommandPayload(value: unknown): value is GhostCommandPayload {
  if (!value || typeof value !== 'object') return false
  const action = (value as { action?: unknown }).action
  return action === 'activate' || action === 'deactivate' || action === 'status'
}

/**
 * Registers the WGP-01 Ghost controller into Core Engine V1:
 *   Gesture / Terminal -> Core Event Bus -> Command Router -> Ghost Controller -> State -> Event Logger.
 */
export function registerGhostCoreModule(
  core: CoreEngine,
  controller: GhostControllerPort,
  scope = 'vision:ghost',
): Unsubscribe {
  return core.modules.register({
    id: 'vision.ghost',
    scope,
    init() {
      const unregisterCmd = core.commands.register<GhostCommandPayload, { state: GhostLifecycleState; backgroundReady: boolean }>({
        id: 'vision.ghost',
        description: 'Activate, deactivate, or inspect WGP-01 Ghost Mode',
        permissions: ['vision.ghost'],
        dedupeMs: 250,
        validate: isGhostCommandPayload,
        execute(payload, ctx): CoreCommandResult<{ state: GhostLifecycleState; backgroundReady: boolean }> {
          const now = ctx.timestamp
          const bgReady = controller.isBackgroundReady(now)

          if (payload.action === 'status') {
            const state = controller.getState()
            core.state.patch({ ghostState: state, ghostActive: state === 'GHOST_ACTIVE', ghostBackgroundReady: bgReady })
            return {
              ok: true,
              code: 'OK',
              message: `Ghost state=${state} · backgroundReady=${bgReady}`,
              data: { state, backgroundReady: bgReady },
            }
          }

          if (payload.action === 'activate') {
            if (!bgReady) {
              return {
                ok: false,
                code: 'PERMISSION_DENIED',
                message: 'Clean background plate is not captured yet. Step out of frame for 1.5s first.',
                data: { state: controller.getState(), backgroundReady: false },
              }
            }
            const alreadyActive = controller.getState() === 'GHOST_ACTIVE'
            const trigger = payload.trigger === 'terminal' || payload.trigger === 'api' ? payload.trigger : 'gesture'
            if (!alreadyActive) {
              const ok = controller.activateProgrammatic(now)
              if (!ok) {
                return {
                  ok: false,
                  code: 'EXECUTION_ERROR',
                  message: 'Ghost controller could not activate.',
                  data: { state: controller.getState(), backgroundReady: bgReady },
                }
              }
            }
            core.state.patch({ ghostState: 'GHOST_ACTIVE', ghostActive: true, ghostBackgroundReady: true })
            core.events.emit(
              'vision.ghost.activated',
              ctx.source,
              { trigger },
              { dedupeKey: `ghost:on:${trigger}`, dedupeWindowMs: 400, timestamp: now },
            )
            return {
              ok: true,
              code: 'OK',
              message: 'Ghost Mode active.',
              data: { state: 'GHOST_ACTIVE', backgroundReady: true },
            }
          }

          // deactivate
          const trigger: GhostTrigger = payload.trigger ?? (ctx.source === 'terminal' ? 'terminal' : 'gesture')
          if (controller.getState() !== 'IDLE') {
            controller.deactivateProgrammatic(now)
          }
          core.state.patch({ ghostState: 'IDLE', ghostActive: false, ghostBackgroundReady: bgReady })
          core.events.emit(
            'vision.ghost.deactivated',
            ctx.source,
            { trigger },
            { dedupeKey: `ghost:off:${trigger}`, dedupeWindowMs: 400, timestamp: now },
          )
          return {
            ok: true,
            code: 'OK',
            message: 'Ghost Mode deactivated.',
            data: { state: 'IDLE', backgroundReady: bgReady },
          }
        },
      })

      // Gesture-driven vertical pipeline: gesture.detected -> Command Router -> Ghost Controller
      const unsubGesture = core.events.on('gesture.detected', event => {
        const { gesture, state } = event.payload
        core.state.patch({ ghostState: state, ghostActive: state === 'GHOST_ACTIVE' })
        if (gesture === 'index_hold' && state === 'GHOST_ACTIVE') {
          core.router.dispatch('vision.ghost', { action: 'activate', trigger: 'gesture' }, 'vision', event.timestamp)
        } else if (gesture === 'open_palm' && state === 'IDLE') {
          core.router.dispatch('vision.ghost', { action: 'deactivate', trigger: 'gesture' }, 'vision', event.timestamp)
        }
      })

      return () => {
        unsubGesture()
        unregisterCmd()
      }
    },
  })
}
