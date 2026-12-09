import type { CorePermission, CoreState } from './types'

export interface PermissionCheckResult {
  allowed: boolean
  reason?: string
}

export type PermissionEvaluator = (state: CoreState) => PermissionCheckResult

export class CorePermissionManager {
  private denied = new Set<CorePermission>()
  private evaluators = new Map<CorePermission, PermissionEvaluator>()

  constructor() {
    this.evaluators.set('vision.camera', state =>
      state.cameraLive ? { allowed: true } : { allowed: false, reason: 'Camera must be live first.' },
    )
    this.evaluators.set('vision.ghost', state => {
      if (!state.activeRoom) return { allowed: false, reason: 'Enter Room 01 before using Ghost Mode.' }
      if (!state.cameraLive) return { allowed: false, reason: 'Start the camera before using Ghost Mode.' }
      return { allowed: true }
    })
  }

  setEvaluator(permission: CorePermission, evaluator: PermissionEvaluator): void {
    this.evaluators.set(permission, evaluator)
  }

  deny(permission: CorePermission): void {
    this.denied.add(permission)
  }

  grant(permission: CorePermission): void {
    this.denied.delete(permission)
  }

  check(permissions: readonly CorePermission[] | undefined, state: CoreState): PermissionCheckResult {
    if (!permissions || permissions.length === 0) return { allowed: true }
    for (const perm of permissions) {
      if (this.denied.has(perm)) {
        return { allowed: false, reason: `Permission denied: ${perm}` }
      }
      const evaluator = this.evaluators.get(perm)
      if (evaluator) {
        const res = evaluator(state)
        if (!res.allowed) return res
      }
    }
    return { allowed: true }
  }

  reset(): void {
    this.denied.clear()
  }
}
