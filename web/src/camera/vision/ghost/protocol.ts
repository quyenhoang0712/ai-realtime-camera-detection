import { angle, clamp, dist, type Hand } from '../hands'

export type GhostState = 'IDLE' | 'GESTURE_DETECTED' | 'CHARGING' | 'DISSOLVING' | 'GHOST_ACTIVE' | 'RESTORING'
const maxGap = 350

function finger(hand: Hand, base: number) {
  const [mcp, pip, dip, tip] = hand.p.slice(base, base + 4)
  const bend = angle(mcp, pip, dip)
  const reach = (dist(tip, hand.p[0]) - dist(pip, hand.p[0])) / hand.palm
  return {
    straight: bend > 153 && angle(pip, dip, tip) > 145 && reach > .18,
    curled: (bend < 132 || angle(pip, dip, tip) < 125) && reach < .15,
  }
}

export function indexOnly(hand: Hand) {
  return finger(hand, 5).straight && [9, 13, 17].every(i => finger(hand, i).curled)
}

export function openPalm(hand: Hand) {
  const p = hand.p
  return [5, 9, 13, 17].every(i => finger(hand, i).straight) &&
    angle(p[2], p[3], p[4]) > 140 && dist(p[4], p[5]) > hand.palm * .46 &&
    dist(p[4], p[17]) > dist(p[3], p[17]) + hand.palm * .07
}

// Renderer-independent. Only fresh hand samples may complete a gesture.
export class GhostProtocol {
  state: GhostState = 'IDLE'
  owner: Hand | null = null
  started = 0
  activated = -Infinity
  private last = -Infinity
  private cooldown = 0
  private restoreStarted = 0

  get charging() {
    return this.state === 'GESTURE_DETECTED' || this.state === 'CHARGING' || this.state === 'DISSOLVING'
  }

  cancel(now: number) {
    this.state = 'IDLE'
    this.owner = null
    this.cooldown = now + 450
    this.activated = -Infinity
  }

  activate(now: number, backgroundReady: boolean): boolean {
    if (!backgroundReady) return false
    if (this.state === 'GHOST_ACTIVE') return true
    this.state = 'GHOST_ACTIVE'
    this.activated = now
    this.owner = null
    return true
  }

  elapsed(now: number) { return this.charging ? now - this.started : 0 }

  dissolve(now: number) {
    if (this.state === 'GHOST_ACTIVE') return 1
    if (this.state === 'RESTORING') return 1 - clamp((now - this.restoreStarted) / 600)
    return clamp((this.elapsed(now) - 3000) / 2000)
  }

  tick(now: number) {
    if (now - this.last > maxGap) {
      if (this.charging) this.cancel(now)
      this.owner = null
    }
    if (this.state === 'RESTORING' && now - this.restoreStarted >= 600) this.cancel(now)
  }

  update(hands: Hand[], now: number, backgroundReady: boolean) {
    this.tick(now)
    this.last = now
    if (now < this.cooldown || this.state === 'RESTORING') return
    const restoring = this.state === 'GHOST_ACTIVE'
    const pose = restoring ? openPalm : indexOnly
    const eligible = hands.filter(h => h.label !== '?' && h.score >= .6)
    let hand: Hand | undefined
    if (this.owner) {
      const owner = this.owner
      const matches = eligible.filter(h => h.label === owner.label && dist(h.center, owner.center) < Math.max(.09, owner.palm * 1.4))
      if (matches.length === 1 && pose(matches[0])) hand = matches[0]
    } else {
      hand = eligible.find(pose)
    }
    if (!hand || (!restoring && !backgroundReady)) {
      if (this.charging) this.cancel(now)
      this.owner = null
      return
    }
    if (!this.owner) this.started = now
    this.owner = hand
    const held = now - this.started
    if (restoring) {
      if (held >= 1000) {
        this.state = 'RESTORING'
        this.restoreStarted = now
        this.owner = null
      }
    } else if (held >= 5000) {
      this.state = 'GHOST_ACTIVE'
      this.activated = now
      this.owner = null
    } else {
      this.state = held >= 3000 ? 'DISSOLVING' : held >= 1000 ? 'CHARGING' : 'GESTURE_DETECTED'
    }
  }
}
