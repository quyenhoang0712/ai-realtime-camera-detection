import { isPointerPose } from './features'
import type { GestureDefinition, GestureId } from './types'

export class GestureRegistry {
  private definitions = new Map<GestureId, GestureDefinition>()

  register(def: GestureDefinition): () => void {
    this.definitions.set(def.id, def)
    return () => {
      if (this.definitions.get(def.id) === def) {
        this.definitions.delete(def.id)
      }
    }
  }

  get(id: GestureId): GestureDefinition | undefined {
    return this.definitions.get(id)
  }

  list(): readonly GestureDefinition[] {
    return Array.from(this.definitions.values()).sort((a, b) => b.priority - a.priority)
  }

  listEnabled(): readonly GestureDefinition[] {
    return this.list().filter(d => d.enabled)
  }

  clear(): void {
    this.definitions.clear()
  }
}

export function createDefaultGestureRegistry(options?: {
  isGhostEligible?: () => boolean
}): GestureRegistry {
  const registry = new GestureRegistry()

  // SGP-001 POINTER: detects extended index finger, preserves skeleton dimming, triggers no unrelated command.
  registry.register({
    id: 'SGP-001',
    name: 'POINTER',
    enabled: true,
    requiredHands: 1,
    requiredPose: hands => hands.find(isPointerPose) ?? null,
    holdDurationMs: 0,
    confidenceThreshold: 0.6,
    cooldownMs: 0,
    maxGapMs: 350,
    priority: 10,
  })

  // SGP-002 GHOST: 5-second index hold routed through Core Engine V1 -> Ghost controller.
  registry.register({
    id: 'SGP-002',
    name: 'GHOST',
    enabled: true,
    requiredHands: 1,
    requiredPose: hands => {
      if (options?.isGhostEligible && !options.isGhostEligible()) return null
      return hands.find(isPointerPose) ?? null
    },
    holdDurationMs: 5000,
    confidenceThreshold: 0.6,
    cooldownMs: 450,
    maxGapMs: 350,
    priority: 100,
    targetCommand: {
      id: 'vision.ghost',
      payload: { action: 'activate', trigger: 'gesture' },
    },
  })

  // SGP-003 HELLO: reserved for Phase 07 (disabled in Phase 06).
  registry.register({
    id: 'SGP-003',
    name: 'HELLO',
    enabled: false,
    requiredHands: 1,
    requiredPose: () => null,
    holdDurationMs: 600,
    confidenceThreshold: 0.65,
    cooldownMs: 1200,
    maxGapMs: 350,
    priority: 50,
  })

  return registry
}
