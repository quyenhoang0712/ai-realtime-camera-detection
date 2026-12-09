import { softlabCore, type CoreEngine } from '../../../core'
import type { Hand } from '../hands'
import { FeatureExtractor } from './features'
import { createDefaultGestureRegistry, type GestureRegistry } from './registry'
import { GestureStateMachine } from './stateMachine'
import type { GestureSnapshot } from './types'

export class GestureProtocolRuntime {
  readonly registry: GestureRegistry
  readonly extractor = new FeatureExtractor()
  readonly machine: GestureStateMachine
  private readonly core: CoreEngine

  constructor(options?: { core?: CoreEngine; registry?: GestureRegistry; isGhostEligible?: () => boolean }) {
    this.core = options?.core ?? softlabCore
    this.registry = options?.registry ?? createDefaultGestureRegistry({ isGhostEligible: options?.isGhostEligible })
    this.machine = new GestureStateMachine(this.registry)
  }

  observe(hands: readonly Hand[], aspect: number, now: number): GestureSnapshot {
    const features = this.extractor.extract(hands, aspect, now)
    const transitions = this.machine.update(features, now)

    for (const tr of transitions) {
      if (tr.phase === 'EXECUTED' && tr.targetCommand) {
        this.core.router.dispatch(tr.targetCommand.id, tr.targetCommand.payload, 'vision', now)
      }
    }

    return this.machine.getSnapshot(now)
  }

  tick(now: number): void {
    this.machine.tick(now)
  }

  cancel(now: number, reason = 'cancelled'): void {
    this.machine.cancel(now, reason)
  }

  getSnapshot(now: number): GestureSnapshot {
    return this.machine.getSnapshot(now)
  }

  reset(): void {
    this.extractor.reset()
    this.machine.reset()
  }
}
