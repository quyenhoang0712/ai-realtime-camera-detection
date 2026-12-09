import type { CoreLifecycleManager } from './lifecycle'
import type { CoreModule, Unsubscribe } from './types'

export class CoreModuleRegistry {
  private modules = new Map<string, { module: CoreModule; dispose?: Unsubscribe }>()
  private readonly lifecycle: CoreLifecycleManager

  constructor(lifecycle: CoreLifecycleManager) {
    this.lifecycle = lifecycle
  }

  register(module: CoreModule): Unsubscribe {
    if (this.modules.has(module.id)) {
      this.unregister(module.id)
    }
    const dispose = module.init() ?? undefined
    const entry = { module, dispose }
    this.modules.set(module.id, entry)
    const cleanup = () => this.unregister(module.id)
    this.lifecycle.track(module.scope, cleanup)
    return cleanup
  }

  unregister(id: string): boolean {
    const entry = this.modules.get(id)
    if (!entry) return false
    this.modules.delete(id)
    if (entry.dispose) {
      try {
        entry.dispose()
      } catch {
        // Isolate module teardown errors
      }
    }
    return true
  }

  has(id: string): boolean {
    return this.modules.has(id)
  }

  list(): readonly string[] {
    return Array.from(this.modules.keys())
  }

  clear(): void {
    for (const id of Array.from(this.modules.keys())) {
      this.unregister(id)
    }
  }
}
