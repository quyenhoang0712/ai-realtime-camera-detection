import { clamp, dist, lerp, type Hand, type Point } from './hands'
import { recognize, type Gesture, type Settings } from './gestures'
import { burst, cube, glow, skeleton, triangle } from './draw'

type CubeShape = Extract<Gesture, { kind: 'cube' }>
type PortalShape = Extract<Gesture, { kind: 'portal' }>
type Phase = 'seed' | 'opening' | 'rotating' | 'collapsing' | 'burst' | 'fading'
interface Energy { shape: CubeShape; phase: Phase; since: number; birth: number; seen: number; radius: number }
interface Particle {
  at: Point; born: number; life: number; vx: number; vy: number
  phase: number; size: number; tile: number
}
const hold = { heart: .40, heartPair: .40, cube: .14, portal: .04 }
const label = { heart: 'Heart', heartPair: 'Two-hand heart', cube: 'Energy Cube', portal: 'Energy Portal' }

export class Effects {
  private candidate: Gesture | null = null
  private since = 0
  private lastSample = -Infinity
  private lastSeen = -Infinity
  private lastEmission = -Infinity
  private energy: Energy | null = null
  private portal: { shape: PortalShape; birth: number; seen: number } | null = null
  private particles: Particle[] = []
  private cooldown = 0
  private pulse: { at: Point; since: number } | null = null
  private hands: Hand[] = []

  sample(hands: Hand[], aspect: number, settings: Settings, now: number) {
    this.hands = hands
    const activeCube = !!this.energy && !['fading', 'burst'].includes(this.energy.phase)
    const detected = recognize(hands, aspect, settings, activeCube)
    if (!detected) {
      if (now - this.lastSeen > .15) this.candidate = null
      this.lastSample = now
      return
    }
    const previous = this.candidate
    if (detected.kind !== previous?.kind || now - this.lastSample > .35 || now - this.lastSeen > .18
      || (previous && dist(detected.at, previous.at) > .36)) {
      this.since = now
      this.lastEmission = -Infinity
    } else if (this.lastSample > this.lastSeen) {
      this.since += now - this.lastSeen
    }
    this.candidate = detected
    this.lastSeen = this.lastSample = now
    if (now - this.since < hold[detected.kind]) return
    if (detected.kind === 'cube') {
      this.updateCube(detected, now)
      return
    }
    if (activeCube && this.energy && now - this.energy.seen <= .25) return
    if (detected.kind === 'portal') {
      const prev = this.portal
      if (!prev || now - prev.seen > .22) this.portal = { shape: detected, birth: now, seen: now }
      else {
        prev.shape = {
          kind: 'portal',
          at: lerp(prev.shape.at, detected.at, .65),
          index: lerp(prev.shape.index, detected.index, .65),
          thumb: lerp(prev.shape.thumb, detected.thumb, .65),
          openness: prev.shape.openness + .60 * (detected.openness - prev.shape.openness),
        }
        prev.seen = now
      }
      return
    }
    if (now - this.lastEmission < .30) return
    this.lastEmission = now
    this.pulse = { at: detected.at, since: now }
    const available = 48 - this.particles.filter(p => now - p.born < p.life).length
    const amount = 8 + Math.floor(Math.random() * 8)
    for (let i = 0; i < Math.min(available, amount); i++) {
      this.particles.push({
        at: { ...detected.at },
        born: now,
        life: .71 + Math.random() * .73,
        vx: (Math.random() - .5) * .32,
        vy: -(.12 + Math.random() * .18),
        phase: Math.random() * Math.PI * 2,
        size: clamp(detected.palm * .30, .029, .10) * (.66 + Math.random() * .65),
        tile: Math.floor(Math.random() * 5),
      })
    }
  }

  private updateCube(shape: CubeShape, now: number) {
    let e = this.energy
    if (!e) {
      if (now < this.cooldown) return
      e = { shape, phase: shape.open ? 'opening' : 'seed', since: now, birth: now, seen: now, radius: shape.scale }
      this.energy = e
    }
    if (e.phase === 'fading' || e.phase === 'burst') return
    e.shape = { ...shape, at: lerp(e.shape.at, shape.at, .45) }
    e.seen = now
    if (e.phase === 'seed' && shape.open) { e.phase = 'opening'; e.since = now }
    if (e.phase === 'rotating' && shape.close) { e.phase = 'collapsing'; e.since = now }
    if (e.phase !== 'collapsing') e.radius += (shape.scale - e.radius) * .40
  }

  active(now: number) {
    if (this.energy) return label.cube
    if (this.portal && now - this.portal.seen < .21) return label.portal
    return this.candidate && now - this.lastSeen < .16 && now - this.since >= hold[this.candidate.kind] ? label[this.candidate.kind] : ''
  }

  private drawEnergy(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, now: number) {
    const e = this.energy
    if (!e) return
    if (['seed', 'opening', 'rotating'].includes(e.phase) && now - e.seen > .25) { e.phase = 'fading'; e.since = now }
    let age = now - e.since
    if (e.phase === 'opening' && age >= .24) { e.phase = 'rotating'; e.since = now; age = 0 }
    if (e.phase === 'collapsing' && age >= .44) { e.phase = 'burst'; e.since = now; age = 0 }
    if ((e.phase === 'burst' && age >= .4) || (e.phase === 'fading' && age >= .25)) {
      this.cooldown = e.phase === 'burst' ? now + .20 : now
      this.energy = null
      return
    }
    const at = e.shape.at
    if (e.phase === 'burst') { burst(ctx, at, age / .4, e.radius); return }
    ctx.save()
    if (e.phase === 'fading') ctx.globalAlpha = 1 - clamp(age / .25)
    let scale = e.radius
    if (e.phase === 'opening') scale *= .12 + .88 * (1 - (1 - clamp(age / .24)) ** 3)
    if (e.phase === 'collapsing') scale *= 1 - clamp(age / .22)
    if (e.phase === 'seed' || e.phase === 'collapsing' || e.phase === 'opening') glow(ctx, at, .038 + .007 * Math.sin(now * 16), '#a2b4ff')
    if (e.phase !== 'seed' && scale > .003) cube(ctx, video, at, scale, now - e.birth)
    ctx.restore()
  }

  draw(ctx: CanvasRenderingContext2D, video: HTMLVideoElement, atlas: HTMLImageElement, settings: Settings, now: number, clear = true) {
    if (clear) ctx.clearRect(0, 0, ctx.canvas.width / ctx.canvas.height, 1)
    if (settings.skeleton && now - this.lastSample < .30) this.hands.forEach(h => skeleton(ctx, h))
    if (!settings.cube) this.energy = null
    this.drawEnergy(ctx, video, now)
    const portal = this.portal
    if (portal && settings.portal && now - portal.seen < .38) {
      const fade = 1 - clamp((now - portal.seen - .16) / .22)
      ctx.save(); ctx.globalAlpha = fade
      triangle(ctx, video, portal.shape.at, portal.shape.index, portal.shape.thumb, portal.shape.openness * clamp((now - portal.birth) / .24) * fade, now)
      ctx.restore()
    } else this.portal = null
    if (this.pulse) {
      const { at, since } = this.pulse, t = clamp((now - since) / .40)
      if (t < 1 && settings.heart) {
        ctx.save(); ctx.globalAlpha = (1 - t) * .8
        glow(ctx, at, .018 + .048 * t, '#ffa1c8'); ctx.restore()
      }
    }
    this.particles = this.particles.filter(p => now - p.born < p.life && settings.heart)
    if (!atlas.complete || !atlas.naturalWidth) return
    for (const p of this.particles) {
      const age = now - p.born, t = age / p.life
      const drift = Math.sin(age * 3.3 + p.phase) - Math.sin(p.phase)
      const x = p.at.x + p.vx * age + drift * .009, y = p.at.y + p.vy * age + .026 * age * age
      const size = p.size * clamp(age / .09, .1, 1) * (1 - .18 * t)
      ctx.save()
      ctx.globalAlpha = clamp((1 - t) * 3)
      if (p.tile % 2 === 0) {
        glow(ctx, { x: x + .012 * Math.sin(p.phase), y: y + .025 }, .008, '#ffe2ee')
      }
      ctx.translate(x, y)
      ctx.rotate(Math.sin(p.phase + age * 3) * .32)
      ctx.drawImage(atlas, p.tile * 128, 0, 128, 128, -size / 2, -size / 2, size, size)
      ctx.restore()
    }
  }
}
