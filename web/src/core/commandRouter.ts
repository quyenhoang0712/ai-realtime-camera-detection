import type { CoreCommandRegistry } from './commandRegistry'
import type { CorePermissionManager } from './permissions'
import type { CoreStateManager } from './stateManager'
import type { CoreCommandResult, CoreSource } from './types'

export class CoreCommandRouter {
  private readonly registry: CoreCommandRegistry
  private readonly permissions: CorePermissionManager
  private readonly stateManager: CoreStateManager
  private lastExecuted = new Map<string, number>()
  private inFlight = new Set<string>()

  constructor(
    registry: CoreCommandRegistry,
    permissions: CorePermissionManager,
    stateManager: CoreStateManager,
  ) {
    this.registry = registry
    this.permissions = permissions
    this.stateManager = stateManager
  }

  dispatch<TData = unknown>(
    commandId: string,
    payload: unknown,
    source: CoreSource,
    now = Date.now(),
  ): CoreCommandResult<TData> {
    const id = commandId.trim().toLowerCase()
    const def = this.registry.get(id)
    if (!def) {
      return { ok: false, code: 'NOT_FOUND', message: `Unknown core command: ${id}` }
    }

    if (def.validate && !def.validate(payload)) {
      return { ok: false, code: 'INVALID_PAYLOAD', message: `Invalid payload for command: ${id}` }
    }

    const state = this.stateManager.getState()
    const perm = this.permissions.check(def.permissions, state)
    if (!perm.allowed) {
      return { ok: false, code: 'PERMISSION_DENIED', message: perm.reason ?? 'Permission denied' }
    }

    // Duplicate & re-entrancy protection
    if (this.inFlight.has(id)) {
      return { ok: false, code: 'DUPLICATE_IGNORED', message: `Command already executing: ${id}` }
    }
    const dedupeKey = `${id}:${typeof payload === 'object' && payload !== null ? JSON.stringify(payload) : String(payload)}`
    const dedupeMs = def.dedupeMs ?? 0
    if (dedupeMs > 0) {
      const prev = this.lastExecuted.get(dedupeKey)
      if (prev !== undefined && now - prev < dedupeMs) {
        return { ok: false, code: 'DUPLICATE_IGNORED', message: `Duplicate command suppressed: ${id}` }
      }
    }

    this.inFlight.add(id)
    this.lastExecuted.set(dedupeKey, now)
    try {
      const result = def.execute(payload, { source, timestamp: now, state })
      if (result) return result as CoreCommandResult<TData>
      return { ok: true, code: 'OK', message: `Executed ${id}` }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return { ok: false, code: 'EXECUTION_ERROR', message: msg }
    } finally {
      this.inFlight.delete(id)
    }
  }

  clear(): void {
    this.lastExecuted.clear()
    this.inFlight.clear()
  }
}
