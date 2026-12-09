import { softlabCore, type CoreEngine } from '../../../core'
import { registerGhostCoreModule, type GhostControllerPort } from '../../../core/ghostIntegration'
import { dist, type Hand } from '../hands'
import { GhostProtocol, indexOnly, type GhostState } from './protocol'
import { PersonLayer } from './personLayer'

export class GhostSession implements GhostControllerPort {
  readonly engine = new GhostProtocol()
  private layer = new PersonLayer()
  private promptUntil = 0
  private lastState: GhostState = 'IDLE'
  private readonly core: CoreEngine
  private readonly unregisterCore: () => void

  constructor(core: CoreEngine = softlabCore) {
    this.core = core
    this.unregisterCore = registerGhostCoreModule(core, this, 'vision:ghost')
  }

  getState(): GhostState {
    return this.engine.state
  }

  isBackgroundReady(now: number): boolean {
    return this.layer.usable(now)
  }

  activateProgrammatic(now: number): boolean {
    const ok = this.engine.activate(now, this.layer.usable(now))
    if (ok) this.lastState = this.engine.state
    return ok
  }

  deactivateProgrammatic(now: number): boolean {
    if (this.engine.state === 'IDLE') return false
    this.engine.cancel(now)
    this.lastState = 'IDLE'
    return true
  }

  private syncStateEvents(now: number, handLabel: 'Left' | 'Right' | '?' = '?') {
    const next = this.engine.state
    if (next === this.lastState) return
    const prev = this.lastState
    this.lastState = next

    if (next === 'GESTURE_DETECTED' || next === 'CHARGING' || next === 'DISSOLVING' || next === 'GHOST_ACTIVE') {
      const progress = next === 'GHOST_ACTIVE' ? 1 : Math.max(0, Math.min(1, this.engine.elapsed(now) / 5000))
      this.core.events.emit(
        'gesture.detected',
        'vision',
        { gesture: 'index_hold', handLabel, state: next, progress },
        { dedupeKey: `gesture:index:${next}`, dedupeWindowMs: 200, timestamp: now },
      )
    } else if (next === 'RESTORING') {
      this.core.events.emit(
        'gesture.detected',
        'vision',
        { gesture: 'open_palm', handLabel, state: next, progress: 1 },
        { dedupeKey: 'gesture:palm:RESTORING', dedupeWindowMs: 200, timestamp: now },
      )
    } else if (next === 'IDLE' && (prev === 'GHOST_ACTIVE' || prev === 'RESTORING')) {
      this.core.events.emit(
        'gesture.detected',
        'vision',
        { gesture: 'open_palm', handLabel, state: 'IDLE', progress: 0 },
        { dedupeKey: 'gesture:palm:IDLE', dedupeWindowMs: 200, timestamp: now },
      )
    } else if (next === 'IDLE') {
      this.core.state.patch({ ghostState: 'IDLE', ghostActive: false })
    }
  }

  observe(hands: Hand[], now: number) {
    this.layer.hands(hands.length, now)
    if (!this.layer.verified && hands.some(indexOnly)) this.promptUntil = now + 1600
    const usable = this.layer.usable(now)
    this.core.state.patch({ ghostBackgroundReady: usable })
    this.engine.update(hands, now, usable)
    this.syncStateEvents(now, this.engine.owner?.label ?? hands[0]?.label ?? '?')
  }

  render(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, now: number) {
    this.layer.sample(video, now)
    this.engine.tick(now)
    if (!this.layer.usable(now) && this.engine.state !== 'IDLE') {
      this.engine.cancel(now)
      this.lastState = 'IDLE'
      this.core.router.dispatch('vision.ghost', { action: 'deactivate', trigger: 'mask_lost' }, 'vision', now)
    } else {
      this.syncStateEvents(now)
    }
    this.layer.draw(ctx, this.engine.dissolve(now), video.videoWidth / video.videoHeight, now)
  }

  cue(hand: Hand, now: number) {
    const owner = this.engine.owner
    if (!this.engine.charging || !owner || owner.label !== hand.label || dist(owner.center, hand.center) > hand.palm * .6) return undefined
    return Math.max(0, Math.min(1, (now - this.engine.started) / 5000))
  }

  notice(now: number) {
    if (this.layer.failed) return 'unavailable'
    if (now - this.engine.activated < 1500 && this.engine.state === 'GHOST_ACTIVE') return 'active'
    if (!this.layer.verified && now < this.promptUntil) return 'background'
    return ''
  }

  escape() {
    if (this.engine.state === 'IDLE') return false
    const now = performance.now()
    this.engine.cancel(now)
    this.lastState = 'IDLE'
    this.core.router.dispatch('vision.ghost', { action: 'deactivate', trigger: 'escape' }, 'vision', now)
    return true
  }

  dispose() {
    this.unregisterCore()
    this.layer.dispose()
  }
}
