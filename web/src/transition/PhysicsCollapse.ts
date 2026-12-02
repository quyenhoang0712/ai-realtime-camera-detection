export interface PhysicsCollapseConfig {
  cols: number
  rows: number
  worldCenterX: number
  worldCenterY: number
  worldW: number
  worldH: number
  frontZ: number
  cellW: number
  cellH: number
  cellD: number
  floorY: number
  durationSec: number
  onImpact?: (intensity: number) => void
}

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function smoothNoise(col: number, row: number): number {
  const cx = Math.floor(col / 3)
  const cy = Math.floor(row / 3)
  const fx = (col % 3) / 3
  const fy = (row % 3) / 3
  const a = hash2d(cx, cy)
  const b = hash2d(cx + 1, cy)
  const c = hash2d(cx, cy + 1)
  const d = hash2d(cx + 1, cy + 1)
  const top = a + (b - a) * fx
  const bot = c + (d - c) * fx
  return top + (bot - top) * fy
}

export class VoxelCollapseSimulation {
  readonly count: number
  readonly pos: Float32Array
  readonly vel: Float32Array
  readonly rot: Float32Array
  readonly angVel: Float32Array
  readonly scale: Float32Array
  readonly releaseAt: Float32Array
  readonly bounces: Uint8Array
  readonly state: Uint8Array // 0 = intact, 1 = falling, 2 = exited
  readonly config: PhysicsCollapseConfig

  private elapsed = 0
  private readonly gravity = -16.5

  constructor(config: PhysicsCollapseConfig) {
    this.config = config
    this.count = config.cols * config.rows
    this.pos = new Float32Array(this.count * 3)
    this.vel = new Float32Array(this.count * 3)
    this.rot = new Float32Array(this.count * 3)
    this.angVel = new Float32Array(this.count * 3)
    this.scale = new Float32Array(this.count)
    this.releaseAt = new Float32Array(this.count)
    this.bounces = new Uint8Array(this.count)
    this.state = new Uint8Array(this.count)

    this.initializeGrid()
  }

  private initializeGrid(): void {
    const { cols, rows, worldCenterX, worldCenterY, worldW, worldH, frontZ, cellW, cellH, cellD } = this.config
    const leftX = worldCenterX - worldW / 2
    const topY = worldCenterY + worldH / 2
    const centerZ = frontZ - cellD / 2

    for (let row = 0; row < rows; row++) {
      const yFrac = row / Math.max(1, rows - 1) // 0 = top, 1 = bottom
      for (let col = 0; col < cols; col++) {
        const idx = row * cols + col
        const i3 = idx * 3
        const xFrac = col / Math.max(1, cols - 1) - 0.5 // -0.5 .. +0.5

        this.pos[i3] = leftX + (col + 0.5) * cellW
        this.pos[i3 + 1] = topY - (row + 0.5) * cellH
        this.pos[i3 + 2] = centerZ
        this.scale[idx] = 1

        // Structural failure schedule:
        // 1) Bottom support & two vertical fracture pockets fail first (0.00 - 0.24s)
        // 2) Middle loses support from bottom upward in coherent chunks (0.16 - 0.62s)
        // 3) Top chrome overhangs briefly and shears downward (0.45 - 0.78s)
        const bottomBias = (1 - yFrac) * 0.58
        const clusterNoise = smoothNoise(col, row) * 0.22
        const seam1 = Math.exp(-Math.pow((xFrac + 0.22) * 5.5, 2)) * 0.16
        const seam2 = Math.exp(-Math.pow((xFrac - 0.28) * 5.2, 2)) * 0.14
        const release = Math.max(0, bottomBias + clusterNoise - seam1 - seam2)
        this.releaseAt[idx] = Math.min(0.82, release)

        // Subtle deterministic shear velocities on release (weighted collapse, NOT confetti!)
        const randA = hash2d(col * 1.7 + 3, row * 2.3 + 7) - 0.5
        const randB = hash2d(col * 3.1 + 11, row * 1.9 + 5) - 0.5
        const randC = hash2d(col * 2.9 + 19, row * 3.7 + 13)

        // Lateral spill outward from center + fracture lines
        this.vel[i3] = xFrac * 1.45 + randA * 1.15
        // Slight initial downward sag; upper rows tip forward slightly
        this.vel[i3 + 1] = -0.35 - randC * 0.75
        // Depth dispersion: ~38% pitch toward camera (+z), others tip backward into room (-z)
        const forwardPitch = (1 - yFrac) * 1.1 + (randB > -0.12 ? 1.35 : -1.45)
        this.vel[i3 + 2] = forwardPitch + randB * 1.4

        // Torque-driven angular velocity: top rows pitch forward (+X rotation), edges roll
        this.angVel[i3] = (1 - yFrac) * 2.2 + randA * 3.4
        this.angVel[i3 + 1] = randB * 3.8
        this.angVel[i3 + 2] = -xFrac * 2.6 + randA * 2.1
      }
    }
  }

  step(dt: number): number {
    const safeDt = Math.min(0.033, Math.max(0.001, dt))
    this.elapsed += safeDt

    const { floorY, cellH, durationSec, onImpact } = this.config
    const floorOpen = this.elapsed > durationSec * 0.76
    const fadeStart = durationSec * 0.78
    const halfH = cellH * 0.5
    let activeRemaining = 0

    for (let idx = 0; idx < this.count; idx++) {
      const st = this.state[idx]
      if (st === 2) continue

      if (st === 0) {
        if (this.elapsed < this.releaseAt[idx]) {
          activeRemaining++
          continue
        }
        this.state[idx] = 1
      }

      const i3 = idx * 3
      // Integrate linear motion
      this.vel[i3 + 1] += this.gravity * safeDt
      this.vel[i3] *= 0.994
      this.vel[i3 + 2] *= 0.994

      this.pos[i3] += this.vel[i3] * safeDt
      this.pos[i3 + 1] += this.vel[i3 + 1] * safeDt
      this.pos[i3 + 2] += this.vel[i3 + 2] * safeDt

      // Integrate angular motion
      this.rot[i3] += this.angVel[i3] * safeDt
      this.rot[i3 + 1] += this.angVel[i3 + 1] * safeDt
      this.rot[i3 + 2] += this.angVel[i3 + 2] * safeDt

      this.angVel[i3] *= 0.988
      this.angVel[i3 + 1] *= 0.988
      this.angVel[i3 + 2] *= 0.988

      // Virtual floor collision with bounce & friction (until floor gives way for final reveal)
      const localFloor = floorY - Math.max(0, -this.pos[i3 + 2]) * 0.18
      if (!floorOpen && this.pos[i3 + 1] - halfH < localFloor) {
        const impactSpeed = -this.vel[i3 + 1]
        this.pos[i3 + 1] = localFloor + halfH

        if (impactSpeed > 0.85 && this.bounces[idx] < 3) {
          const restitution = 0.28 / (1 + this.bounces[idx] * 0.45)
          this.vel[i3 + 1] = impactSpeed * restitution
          this.vel[i3] *= 0.76
          this.vel[i3 + 2] *= 0.76
          this.angVel[i3] *= 0.68
          this.angVel[i3 + 2] *= 0.68
          this.bounces[idx]++
          if (onImpact && impactSpeed > 3.2) {
            onImpact(Math.min(1, impactSpeed / 12))
          }
        } else {
          this.vel[i3 + 1] = 0
          this.vel[i3] *= 0.88
          this.vel[i3 + 2] *= 0.88
          this.angVel[i3] *= 0.82
          this.angVel[i3 + 1] *= 0.82
          this.angVel[i3 + 2] *= 0.82
        }
      } else if (floorOpen) {
        // Give floor debris downward clearance & gentle scale-out during Room Reveal
        this.vel[i3 + 1] -= 6.5 * safeDt
      }

      if (this.elapsed > fadeStart) {
        const fadeProgress = Math.min(1, (this.elapsed - fadeStart) / Math.max(0.25, durationSec - fadeStart))
        this.scale[idx] = Math.max(0, 1 - fadeProgress * fadeProgress)
      }

      if (
        this.pos[i3 + 1] < floorY - 3.5 ||
        this.pos[i3 + 2] > 7.5 ||
        this.scale[idx] <= 0.02
      ) {
        this.scale[idx] = 0
        this.state[idx] = 2
        continue
      }

      activeRemaining++
    }

    return activeRemaining
  }
}
