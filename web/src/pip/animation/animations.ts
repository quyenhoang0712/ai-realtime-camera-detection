import { PIP_ANIMATION_IDS, type PipAnimationId, type PipPose } from '../types'
import { withPose } from './pose'
import { clamp, easeInOutSine, easeOutCubic } from './spring'

export interface PipAnimationContext {
  /** Elapsed time inside the current animation in seconds */
  t: number
  /** Normalized progress 0..1 for finite animations, or looping phase 0..1 */
  p: number
  /** Normalized cursor gaze X in [-1, 1] */
  gazeX: number
  /** Normalized cursor gaze Y in [-1, 1] */
  gazeY: number
}

export interface PipAnimationSpec {
  id: PipAnimationId
  category: 'ambient' | 'motion' | 'social' | 'emotion' | 'rest' | 'ml' | 'fx'
  durationSec: number
  loop: boolean
  nextState?: PipAnimationId
  /** Evaluate target pose at time t; spring solver smooths transitions between poses. */
  evaluate: (ctx: PipAnimationContext) => PipPose
}

const tau = Math.PI * 2

export const PIP_ANIMATIONS: Record<PipAnimationId, PipAnimationSpec> = {
  // 1. Idle — organic non-metronomic sway + asymmetric ear lag + subtle micro-saccade
  idle: {
    id: 'idle',
    category: 'ambient',
    durationSec: 6.2,
    loop: true,
    evaluate: ({ t, gazeX, gazeY }) => {
      const breath = Math.sin(t * 1.65) + 0.25 * Math.sin(t * 3.3 + 0.6)
      const sway = Math.sin(t * 0.87) * 0.75 + Math.sin(t * 1.91 + 1.1) * 0.25
      const earLagL = Math.sin(t * 0.87 - 0.45) * 4.2
      const earLagR = Math.sin(t * 0.87 - 0.25) * 3.8
      const microSaccade = Math.abs(gazeX) < 0.08 ? Math.sin(t * 0.63) * 0.9 : 0
      return withPose({
        bodyY: breath * 1.15,
        bodyRotate: sway * 1.45,
        bodyScaleX: 1 - breath * 0.011,
        bodyScaleY: 1 + breath * 0.015,
        leftEarRotate: -2.5 + earLagL,
        rightEarRotate: 2.5 + earLagR,
        leftEarY: breath * 0.45,
        rightEarY: breath * 0.45,
        leftEyeX: gazeX * 2.5 + microSaccade,
        leftEyeY: gazeY * 1.9,
        rightEyeX: gazeX * 2.5 + microSaccade,
        rightEyeY: gazeY * 1.9,
      })
    },
  },

  // 2. Breathing — asymmetric inhale/exhale curve with delayed ear follow-through
  breathing: {
    id: 'breathing',
    category: 'ambient',
    durationSec: 3.8,
    loop: true,
    evaluate: ({ t }) => {
      const phase = (t / 3.8) * tau - Math.PI / 2
      const raw = Math.sin(phase) + 0.22 * Math.sin(phase * 2 - 0.4)
      const wave = clamp((raw + 1.15) / 2.3, 0, 1)
      const earWave = clamp((Math.sin(phase - 0.35) + 1) / 2, 0, 1)
      return withPose({
        bodyY: -wave * 2.6,
        bodyScaleX: 1 - wave * 0.034,
        bodyScaleY: 1 + wave * 0.044,
        leftEarY: -earWave * 1.8,
        rightEarY: -earWave * 1.8,
        leftEarRotate: -earWave * 7.5,
        rightEarRotate: earWave * 7.5,
        leftEyeY: -wave * 0.9,
        rightEyeY: -wave * 0.9,
      })
    },
  },

  // 3. Blinking
  blinking: {
    id: 'blinking',
    category: 'ambient',
    durationSec: 0.34,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const shut = p < 0.45 ? easeOutCubic(p / 0.45) : 1 - easeOutCubic((p - 0.45) / 0.55)
      const eyeScaleY = Math.max(0.08, 1 - shut * 0.92)
      return withPose({
        bodyY: shut * 0.7,
        leftEyeScaleY: eyeScaleY,
        rightEyeScaleY: eyeScaleY,
        leftEyeScaleX: 1 + shut * 0.14,
        rightEyeScaleX: 1 + shut * 0.14,
        leftEarRotate: -shut * 3,
        rightEarRotate: shut * 3,
      })
    },
  },

  // 4. Double Blink
  double_blink: {
    id: 'double_blink',
    category: 'ambient',
    durationSec: 0.68,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const blink1 = p < 0.38 ? Math.sin((p / 0.38) * Math.PI) : 0
      const blink2 = p > 0.52 && p < 0.92 ? Math.sin(((p - 0.52) / 0.4) * Math.PI) : 0
      const shut = Math.max(blink1, blink2)
      return withPose({
        bodyY: shut * 0.9,
        leftEyeScaleY: Math.max(0.08, 1 - shut * 0.92),
        rightEyeScaleY: Math.max(0.08, 1 - shut * 0.92),
        leftEarRotate: -shut * 5,
        rightEarRotate: shut * 5,
      })
    },
  },

  // 5. Peek
  peek: {
    id: 'peek',
    category: 'motion',
    durationSec: 1.8,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const pop = p < 0.35 ? easeOutCubic(p / 0.35) : p > 0.75 ? 1 - easeOutCubic((p - 0.75) / 0.25) : 1
      const look = Math.sin(p * tau) * 3.5
      return withPose({
        bodyY: 16 * (1 - pop) - pop * 2,
        bodyRotate: pop * 6 * Math.sin(p * Math.PI),
        leftEarRotate: pop * -10,
        rightEarRotate: pop * 12,
        leftEyeX: look,
        rightEyeX: look,
        leftEyeY: -2.2 * pop,
        rightEyeY: -2.2 * pop,
        leftEyeScaleY: 1 + pop * 0.1,
        rightEyeScaleY: 1 + pop * 0.1,
      })
    },
  },

  // 6. Jump — deeper elastic crouch anticipation, airborne tuck, ear inertia trail
  jump: {
    id: 'jump',
    category: 'motion',
    durationSec: 0.78,
    loop: false,
    nextState: 'landing',
    evaluate: ({ p }) => {
      if (p < 0.26) {
        const c = easeInOutSine(p / 0.26)
        return withPose({
          bodyY: c * 6.2,
          bodyScaleX: 1 + c * 0.17,
          bodyScaleY: 1 - c * 0.19,
          leftEarRotate: c * 18,
          rightEarRotate: -c * 18,
          leftFootY: -c * 2.0,
          rightFootY: -c * 2.0,
          leftEyeScaleY: 1 - c * 0.14,
          rightEyeScaleY: 1 - c * 0.14,
        })
      }
      const air = (p - 0.26) / 0.74
      const arc = Math.sin(air * Math.PI)
      const velocitySign = Math.cos(air * Math.PI)
      return withPose({
        bodyY: -arc * 23,
        bodyRotate: velocitySign * -3.5,
        bodyScaleX: 1 - arc * 0.10,
        bodyScaleY: 1 + arc * 0.14,
        leftEarRotate: -arc * 22 - velocitySign * 6,
        rightEarRotate: arc * 22 + velocitySign * 6,
        leftFootY: arc * 5.2,
        rightFootY: arc * 5.2,
        leftFootRotate: -arc * 20,
        rightFootRotate: arc * 20,
        leftEyeY: -arc * 2.8,
        rightEyeY: -arc * 2.8,
      })
    },
  },

  // 7. Bounce
  bounce: {
    id: 'bounce',
    category: 'motion',
    durationSec: 1.4,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const hops = Math.abs(Math.sin(p * Math.PI * 3))
      const decay = 1 - p * 0.55
      const y = -hops * 14 * decay
      const squash = hops < 0.15 ? 0.12 * decay : -0.06 * hops * decay
      return withPose({
        bodyY: y,
        bodyScaleX: 1 + squash,
        bodyScaleY: 1 - squash,
        leftEarRotate: -hops * 14 * decay,
        rightEarRotate: hops * 14 * decay,
        leftFootY: hops * 3 * decay,
        rightFootY: hops * 3 * decay,
        leftEyeSquint: hops > 0.5 ? 0.2 : 0,
        rightEyeSquint: hops > 0.5 ? 0.2 : 0,
      })
    },
  },

  // 8. Landing
  landing: {
    id: 'landing',
    category: 'motion',
    durationSec: 0.42,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const impact = Math.sin(p * Math.PI) * (1 - p * 0.4)
      return withPose({
        bodyY: impact * 6.5,
        bodyScaleX: 1 + impact * 0.16,
        bodyScaleY: 1 - impact * 0.17,
        leftEarRotate: impact * 16,
        rightEarRotate: -impact * 16,
        leftFootX: -impact * 2.5,
        rightFootX: impact * 2.5,
        leftEyeScaleY: 1 - impact * 0.22,
        rightEyeScaleY: 1 - impact * 0.22,
      })
    },
  },

  // 9. Cursor Tracking
  cursor_tracking: {
    id: 'cursor_tracking',
    category: 'ambient',
    durationSec: 3.0,
    loop: true,
    evaluate: ({ t, gazeX, gazeY }) => {
      const gx = clamp(gazeX, -1, 1)
      const gy = clamp(gazeY, -1, 1)
      return withPose({
        bodyX: gx * 3.2,
        bodyY: gy * 1.6 + Math.sin(t * 2.2) * 0.8,
        bodyRotate: gx * 5.5,
        leftEarRotate: gx * 8 - 4,
        rightEarRotate: gx * 8 + 4,
        leftEyeX: gx * 4.8,
        leftEyeY: gy * 3.4,
        rightEyeX: gx * 4.8,
        rightEyeY: gy * 3.4,
      })
    },
  },

  // 10. Head Tilt
  head_tilt: {
    id: 'head_tilt',
    category: 'social',
    durationSec: 1.6,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const hold = p < 0.28 ? easeOutCubic(p / 0.28) : p > 0.78 ? 1 - easeOutCubic((p - 0.78) / 0.22) : 1
      return withPose({
        bodyRotate: hold * 12,
        bodyX: hold * 2,
        leftEarRotate: -hold * 14,
        rightEarRotate: hold * 8,
        leftEyeScaleY: 1 + hold * 0.08,
        rightEyeScaleY: 1 - hold * 0.08,
        leftEyeX: hold * 2,
        rightEyeX: hold * 2,
      })
    },
  },

  // 11. Curious
  curious: {
    id: 'curious',
    category: 'social',
    durationSec: 1.9,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const lean = Math.sin(p * Math.PI)
      const look = Math.sin(p * Math.PI * 2) * 3.2
      return withPose({
        bodyY: -lean * 3,
        bodyRotate: -lean * 10,
        bodyScaleX: 1 + lean * 0.04,
        bodyScaleY: 1 + lean * 0.04,
        leftEarRotate: -lean * 16,
        rightEarRotate: lean * 18,
        leftEyeX: look,
        rightEyeX: look,
        leftEyeScaleY: 1 + lean * 0.16,
        rightEyeScaleY: 1 + lean * 0.05,
        leftFootY: -lean * 2,
      })
    },
  },

  // 12. Walking — smooth stride with foot-lift arc, hip phase lag, and delayed ear bob
  walking: {
    id: 'walking',
    category: 'motion',
    durationSec: 2.4,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t, p }) => {
      const cycle = t * 7.2
      const stepL = Math.sin(cycle)
      const stepR = Math.sin(cycle + Math.PI)
      const liftL = Math.max(0, Math.cos(cycle))
      const liftR = Math.max(0, Math.cos(cycle + Math.PI))
      const envelope = Math.sin(p * Math.PI)
      const travel = Math.sin(p * tau) * 7.5 * envelope
      const dir = Math.cos(p * tau) >= 0 ? 1 : -1
      const earLag = Math.sin(cycle - 0.55)
      return withPose({
        bodyX: travel,
        bodyY: -(liftL + liftR) * 2.4 * envelope,
        bodyRotate: (stepL * 3.8 + dir * 2.2) * envelope,
        bodyScaleX: 1 + Math.abs(stepL) * 0.025 * envelope,
        bodyScaleY: 1 - Math.abs(stepL) * 0.025 * envelope,
        leftFootX: stepL * 4.6 * envelope,
        leftFootY: -liftL * 4.4 * envelope,
        leftFootRotate: stepL * 16 * envelope,
        rightFootX: stepR * 4.6 * envelope,
        rightFootY: -liftR * 4.4 * envelope,
        rightFootRotate: stepR * 16 * envelope,
        leftEarRotate: (-earLag * 8.5 - dir * 3) * envelope,
        rightEarRotate: (earLag * 8.5 - dir * 3) * envelope,
        leftEyeX: dir * 2.6 * envelope,
        rightEyeX: dir * 2.6 * envelope,
      })
    },
  },

  // 13. Running — forward lean, brisk stride arc, inertial ear trail
  running: {
    id: 'running',
    category: 'motion',
    durationSec: 1.9,
    loop: false,
    nextState: 'landing',
    evaluate: ({ t, p }) => {
      const cycle = t * 13.5
      const stepL = Math.sin(cycle)
      const stepR = Math.sin(cycle + Math.PI)
      const liftL = Math.max(0, Math.cos(cycle))
      const liftR = Math.max(0, Math.cos(cycle + Math.PI))
      const env = Math.sin(p * Math.PI)
      const dir = Math.cos(p * tau) >= 0 ? 1 : -1
      const earTrail = Math.sin(cycle - 0.7) * 5
      return withPose({
        bodyX: Math.sin(p * tau) * 9.5 * env,
        bodyY: -(liftL + liftR) * 4.6 * env,
        bodyRotate: (dir * 9.5 + stepL * 3.2) * env,
        bodyScaleX: 1 + 0.045 * env,
        bodyScaleY: 1 - 0.045 * env,
        leftFootX: stepL * 6.8 * env,
        leftFootY: -liftL * 5.8 * env,
        leftFootRotate: stepL * 26 * env,
        rightFootX: stepR * 6.8 * env,
        rightFootY: -liftR * 5.8 * env,
        rightFootRotate: stepR * 26 * env,
        leftEarRotate: (-dir * 17 + earTrail) * env,
        rightEarRotate: (-dir * 15 - earTrail) * env,
        leftEyeX: dir * 3.6 * env,
        rightEyeX: dir * 3.6 * env,
      })
    },
  },

  // 14. Hiding
  hiding: {
    id: 'hiding',
    category: 'motion',
    durationSec: 2.0,
    loop: false,
    nextState: 'peek',
    evaluate: ({ p }) => {
      const duck = p < 0.3 ? easeOutCubic(p / 0.3) : p > 0.78 ? 1 - easeOutCubic((p - 0.78) / 0.22) : 1
      return withPose({
        bodyY: duck * 22,
        bodyScaleX: 1 + duck * 0.08,
        bodyScaleY: 1 - duck * 0.22,
        leftEarRotate: duck * 24,
        rightEarRotate: -duck * 24,
        leftEyeY: -duck * 3.2,
        rightEyeY: -duck * 3.2,
        leftEyeScaleY: 1 - duck * 0.35,
        rightEyeScaleY: 1 - duck * 0.35,
        leftFootY: -duck * 3,
        rightFootY: -duck * 3,
      })
    },
  },

  // 15. Thinking — natural eye-glance holds & asymmetric ear perk
  thinking: {
    id: 'thinking',
    category: 'ml',
    durationSec: 2.5,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t, p }) => {
      const hold = p < 0.2 ? easeOutCubic(p / 0.2) : p > 0.85 ? 1 - easeOutCubic((p - 0.85) / 0.15) : 1
      const glance = p < 0.55 ? 3.4 : -2.2
      const drift = Math.sin(t * 2.1)
      return withPose({
        bodyRotate: (-6 + drift * 2.2) * hold,
        bodyY: (-1.6 + Math.cos(t * 2.3) * 1.1) * hold,
        leftEarRotate: (-11 + drift * 5) * hold,
        rightEarRotate: (16 - drift * 3.5) * hold,
        leftEyeX: glance * hold,
        rightEyeX: glance * hold,
        leftEyeY: -3.2 * hold,
        rightEyeY: -3.2 * hold,
        leftEyeScaleY: 1 - 0.16 * hold,
        rightEyeScaleY: 1 - 0.06 * hold,
      })
    },
  },

  // 16. Processing
  processing: {
    id: 'processing',
    category: 'ml',
    durationSec: 2.0,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t }) => {
      const pulse = Math.sin(t * 10)
      return withPose({
        bodyY: pulse * 1.1,
        bodyScaleX: 1 + pulse * 0.025,
        bodyScaleY: 1 - pulse * 0.025,
        leftEarRotate: pulse * 12,
        rightEarRotate: -pulse * 12,
        leftEyeX: Math.sin(t * 6) * 3.2,
        rightEyeX: Math.sin(t * 6) * 3.2,
        eyeScanProgress: (Math.sin(t * 5) + 1) / 2,
        mlOverlay: 'inference',
      })
    },
  },

  // 17. Scanning
  scanning: {
    id: 'scanning',
    category: 'ml',
    durationSec: 2.2,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const sweep = (Math.sin(p * Math.PI * 3 - Math.PI / 2) + 1) / 2
      const lookX = (sweep - 0.5) * 8
      return withPose({
        bodyRotate: (sweep - 0.5) * 6,
        leftEarRotate: -8 + sweep * 16,
        rightEarRotate: 8 - sweep * 16,
        leftEyeX: lookX,
        rightEyeX: lookX,
        leftEyeScaleY: 0.82,
        rightEyeScaleY: 0.82,
        eyeScanProgress: sweep,
        mlOverlay: 'inference',
      })
    },
  },

  // 18. Happy
  happy: {
    id: 'happy',
    category: 'emotion',
    durationSec: 1.7,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t, p }) => {
      const hop = Math.abs(Math.sin(p * Math.PI * 3))
      return withPose({
        bodyY: -hop * 8,
        bodyRotate: Math.sin(t * 9) * 5,
        bodyScaleX: 1 + hop * 0.05,
        bodyScaleY: 1 - hop * 0.04,
        leftEarRotate: -12 - hop * 10,
        rightEarRotate: 12 + hop * 10,
        leftEyeSquint: 0.55,
        rightEyeSquint: 0.55,
        leftEyeScaleY: 0.9,
        rightEyeScaleY: 0.9,
        leftFootY: hop * 2.5,
        rightFootY: hop * 2.5,
      })
    },
  },

  // 19. Confused
  confused: {
    id: 'confused',
    category: 'emotion',
    durationSec: 1.8,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const tilt = Math.sin(p * Math.PI)
      const wobble = Math.sin(p * Math.PI * 4) * 2
      return withPose({
        bodyRotate: -13 * tilt + wobble,
        leftEarRotate: -18 * tilt,
        rightEarRotate: -6 * tilt,
        leftEyeScaleY: 1.16,
        rightEyeScaleY: 0.72,
        leftEyeY: -1.5 * tilt,
        rightEyeY: 1.5 * tilt,
        leftEyeX: Math.sin(p * tau) * 2.5,
        rightEyeX: Math.sin(p * tau) * 2.5,
      })
    },
  },

  // 20. Surprised
  surprised: {
    id: 'surprised',
    category: 'emotion',
    durationSec: 1.25,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const pop = p < 0.25 ? easeOutCubic(p / 0.25) : 1 - easeOutCubic((p - 0.25) / 0.75) * 0.65
      return withPose({
        bodyY: -pop * 11,
        bodyScaleX: 1 - pop * 0.08,
        bodyScaleY: 1 + pop * 0.14,
        leftEarRotate: -pop * 24,
        rightEarRotate: pop * 24,
        leftEarY: -pop * 3,
        rightEarY: -pop * 3,
        leftEyeScaleX: 1 + pop * 0.22,
        leftEyeScaleY: 1 + pop * 0.26,
        rightEyeScaleX: 1 + pop * 0.22,
        rightEyeScaleY: 1 + pop * 0.26,
        leftFootY: pop * 3,
        rightFootY: pop * 3,
      })
    },
  },

  // 21. Angry
  angry: {
    id: 'angry',
    category: 'emotion',
    durationSec: 1.5,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t, p }) => {
      const shake = Math.sin(t * 34) * (1 - p * 0.5) * 2.4
      return withPose({
        bodyX: shake,
        bodyY: 2.5,
        bodyScaleX: 1.07,
        bodyScaleY: 0.93,
        leftEarRotate: 22,
        rightEarRotate: -22,
        leftEyeRotate: 14,
        rightEyeRotate: -14,
        leftEyeScaleY: 0.72,
        rightEyeScaleY: 0.72,
        leftFootX: -1.5,
        rightFootX: 1.5,
      })
    },
  },

  // 22. Sleep — asymmetric diaphragm breathing + occasional soft ear twitch
  sleep: {
    id: 'sleep',
    category: 'rest',
    durationSec: 5.2,
    loop: true,
    evaluate: ({ t }) => {
      const phase = t * 1.05
      const slowBreath = Math.sin(phase) + 0.24 * Math.sin(phase * 2 - 0.5)
      const earTwitch = Math.sin(t * 0.43) > 0.94 ? Math.sin(t * 18) * 5 : 0
      return withPose({
        bodyY: 6.5 + slowBreath * 1.25,
        bodyRotate: 4.2 + slowBreath * 1.35,
        bodyScaleX: 1.06 - slowBreath * 0.022,
        bodyScaleY: 0.92 + slowBreath * 0.028,
        leftEarRotate: 20 + earTwitch,
        rightEarRotate: -18 - slowBreath * 2,
        leftEarY: 2.2 + slowBreath * 0.4,
        rightEarY: 2.2 + slowBreath * 0.4,
        leftEyeScaleY: 0.11,
        rightEyeScaleY: 0.11,
        leftEyeY: 2.6,
        rightEyeY: 2.6,
        leftFootY: -1.5,
        rightFootY: -1.5,
      })
    },
  },

  // 23. Wake Up
  wake_up: {
    id: 'wake_up',
    category: 'rest',
    durationSec: 1.25,
    loop: false,
    nextState: 'yawn',
    evaluate: ({ p }) => {
      const rise = easeOutCubic(p)
      return withPose({
        bodyY: 6.5 * (1 - rise) - Math.sin(p * Math.PI) * 3,
        bodyRotate: 4 * (1 - rise),
        bodyScaleX: 1.06 - rise * 0.08,
        bodyScaleY: 0.92 + rise * 0.12,
        leftEarRotate: 20 * (1 - rise) - rise * 8,
        rightEarRotate: -18 * (1 - rise) + rise * 8,
        leftEyeScaleY: 0.12 + rise * 0.88,
        rightEyeScaleY: 0.12 + rise * 0.88,
      })
    },
  },

  // 24. Yawn
  yawn: {
    id: 'yawn',
    category: 'rest',
    durationSec: 1.6,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const stretch = Math.sin(p * Math.PI)
      return withPose({
        bodyY: -stretch * 4.5,
        bodyScaleX: 1 - stretch * 0.07,
        bodyScaleY: 1 + stretch * 0.13,
        leftEarRotate: -stretch * 16,
        rightEarRotate: stretch * 16,
        leftEyeScaleY: 1 - stretch * 0.72,
        rightEyeScaleY: 1 - stretch * 0.72,
        leftEyeSquint: stretch * 0.35,
        rightEyeSquint: stretch * 0.35,
      })
    },
  },

  // 25. Dance
  dance: {
    id: 'dance',
    category: 'social',
    durationSec: 2.4,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t }) => {
      const beat = t * 7.8
      const groove = Math.sin(beat)
      const bounce = Math.abs(Math.cos(beat))
      return withPose({
        bodyX: groove * 6.5,
        bodyY: -bounce * 7.5,
        bodyRotate: groove * 11,
        bodyScaleX: 1 + (1 - bounce) * 0.06,
        bodyScaleY: 1 - (1 - bounce) * 0.05,
        leftEarRotate: groove * 18 - 6,
        rightEarRotate: groove * 18 + 6,
        leftFootX: -groove * 4,
        leftFootY: Math.min(0, groove * 4),
        rightFootX: groove * 4,
        rightFootY: Math.min(0, -groove * 4),
        leftEyeSquint: 0.45,
        rightEyeSquint: 0.45,
        leftEyeX: groove * 2,
        rightEyeX: groove * 2,
      })
    },
  },

  // 26. Celebration — staggered jubilant hops + asymmetric ear/foot flourish
  celebration: {
    id: 'celebration',
    category: 'social',
    durationSec: 2.1,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t, p }) => {
      const env = Math.sin(p * Math.PI)
      const jumpWave = Math.abs(Math.sin(p * Math.PI * 3.5))
      const spinTilt = Math.sin(t * 9.5) * 10.5 * env
      return withPose({
        bodyY: -jumpWave * 15.5 * env,
        bodyRotate: spinTilt,
        bodyScaleX: 1 - jumpWave * 0.06 * env,
        bodyScaleY: 1 + jumpWave * 0.095 * env,
        leftEarRotate: (-20 - Math.sin(t * 14) * 11) * env,
        rightEarRotate: (20 + Math.cos(t * 14) * 11) * env,
        leftEyeSquint: 0.6 * env,
        rightEyeSquint: 0.6 * env,
        leftFootRotate: (-jumpWave * 22 + Math.sin(t * 12) * 8) * env,
        rightFootRotate: (jumpWave * 22 - Math.cos(t * 12) * 8) * env,
        mlOverlay: 'prediction',
      })
    },
  },

  // 27. Greeting
  greeting: {
    id: 'greeting',
    category: 'social',
    durationSec: 1.65,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t, p }) => {
      const bow = Math.sin(p * Math.PI)
      const earWave = Math.sin(t * 14) * bow
      return withPose({
        bodyY: -bow * 5,
        bodyRotate: bow * 8,
        leftEarRotate: -10 + earWave * 20,
        rightEarRotate: 14 - earWave * 24,
        leftEyeSquint: bow * 0.48,
        rightEyeSquint: bow * 0.48,
        leftFootY: bow * 2,
      })
    },
  },

  // 28. Pixel Disintegration
  pixel_disintegration: {
    id: 'pixel_disintegration',
    category: 'fx',
    durationSec: 1.15,
    loop: false,
    nextState: 'pixel_reconstruction',
    evaluate: ({ p }) => {
      const scatter = easeOutCubic(p)
      return withPose({
        bodyY: -scatter * 4,
        pixelScatter: scatter,
        bodyOpacity: 1 - scatter * 0.2,
        mlOverlay: 'update',
      })
    },
  },

  // 29. Pixel Reconstruction
  pixel_reconstruction: {
    id: 'pixel_reconstruction',
    category: 'fx',
    durationSec: 1.15,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const scatter = 1 - easeOutCubic(p)
      return withPose({
        bodyY: -scatter * 4,
        pixelScatter: scatter,
        bodyScaleX: 1 + (1 - scatter) * Math.sin(p * Math.PI) * 0.06,
        bodyScaleY: 1 - (1 - scatter) * Math.sin(p * Math.PI) * 0.05,
        mlOverlay: 'update',
      })
    },
  },

  // 30. Learning
  learning: {
    id: 'learning',
    category: 'ml',
    durationSec: 2.3,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t }) => {
      const pulse = Math.sin(t * 4.5)
      return withPose({
        bodyY: -2.2 + pulse * 1.4,
        bodyRotate: Math.sin(t * 2.5) * 4,
        leftEarRotate: -10 + pulse * 8,
        rightEarRotate: 10 - pulse * 8,
        leftEyeY: -2.5,
        rightEyeY: -2.5,
        leftEyeScaleY: 1.08,
        rightEyeScaleY: 1.08,
        mlOverlay: 'learning',
      })
    },
  },

  // 31. Prediction
  prediction: {
    id: 'prediction',
    category: 'ml',
    durationSec: 1.9,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t, p }) => {
      const pop = Math.sin(p * Math.PI)
      return withPose({
        bodyY: -pop * 4.5,
        bodyRotate: Math.sin(t * 4) * 3,
        leftEarRotate: -14 * pop,
        rightEarRotate: 14 * pop,
        leftEyeScaleY: 1 + pop * 0.14,
        rightEyeScaleY: 1 + pop * 0.14,
        leftEyeY: -1.6 * pop,
        rightEyeY: -1.6 * pop,
        mlOverlay: 'prediction',
      })
    },
  },

  // 32. Error Recovery
  error_recovery: {
    id: 'error_recovery',
    category: 'ml',
    durationSec: 1.75,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t, p }) => {
      const isGlitch = p < 0.45
      const recover = isGlitch ? 0 : easeOutCubic((p - 0.45) / 0.55)
      const jitter = isGlitch ? Math.sin(t * 45) * 3.8 : 0
      return withPose({
        glitchOffset: jitter,
        bodyRotate: isGlitch ? -7 : -7 * (1 - recover),
        leftEarRotate: isGlitch ? 18 : 18 * (1 - recover),
        rightEarRotate: isGlitch ? -18 : -18 * (1 - recover),
        leftEyeScaleY: isGlitch ? 0.45 : 0.45 + recover * 0.55,
        rightEyeScaleY: isGlitch ? 0.9 : 0.9 + recover * 0.1,
        mlOverlay: isGlitch ? 'error' : 'none',
      })
    },
  },

  // 33. Training (pixels moving and connecting)
  training: {
    id: 'training',
    category: 'ml',
    durationSec: 2.5,
    loop: false,
    nextState: 'model_update',
    evaluate: ({ t }) => {
      const beat = Math.sin(t * 6)
      return withPose({
        bodyY: -1.8 + beat * 1.6,
        bodyScaleX: 1 + beat * 0.025,
        bodyScaleY: 1 - beat * 0.025,
        leftEarRotate: -8 + beat * 10,
        rightEarRotate: 8 - beat * 10,
        leftEyeX: Math.sin(t * 3.5) * 2.6,
        rightEyeX: Math.sin(t * 3.5) * 2.6,
        leftEyeY: -1.8,
        rightEyeY: -1.8,
        mlOverlay: 'training',
      })
    },
  },

  // 34. Model Update (body reconstruction effect)
  model_update: {
    id: 'model_update',
    category: 'ml',
    durationSec: 1.5,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      // Brief scatter peak at 0.35 then clean re-assembly
      const scatter = p < 0.35 ? easeOutCubic(p / 0.35) * 0.65 : (1 - easeOutCubic((p - 0.35) / 0.65)) * 0.65
      return withPose({
        bodyY: -scatter * 5,
        pixelScatter: scatter,
        leftEarRotate: -scatter * 12,
        rightEarRotate: scatter * 12,
        mlOverlay: 'update',
      })
    },
  },

  // 35. Climbing — reach-and-pull vertical cadence with body counter-sway
  climbing: {
    id: 'climbing',
    category: 'motion',
    durationSec: 1.4,
    loop: true,
    evaluate: ({ t }) => {
      const c = t * 9.0
      const stepL = Math.sin(c)
      const stepR = Math.sin(c + Math.PI)
      const pull = Math.abs(Math.cos(c))
      return withPose({
        bodyX: stepL * 1.8,
        bodyY: -pull * 2.2,
        bodyRotate: stepL * 6.5,
        bodyScaleX: 0.95 + pull * 0.03,
        bodyScaleY: 1.06 - pull * 0.03,
        leftEarRotate: -14 + stepL * 16,
        rightEarRotate: 14 + stepR * 16,
        leftEarY: stepL * 2.0,
        rightEarY: stepR * 2.0,
        leftFootY: stepL * 5.2,
        leftFootRotate: stepL * 22,
        rightFootY: stepR * 5.2,
        rightFootRotate: stepR * 22,
        leftEyeY: -2.6,
        rightEyeY: -2.6,
      })
    },
  },

  // 36. Sliding (smooth descent with wind-swept ears)
  sliding: {
    id: 'sliding',
    category: 'motion',
    durationSec: 1.0,
    loop: true,
    evaluate: ({ t }) => {
      const flutter = Math.sin(t * 18) * 3
      return withPose({
        bodyRotate: -8,
        bodyScaleX: 0.94,
        bodyScaleY: 1.08,
        leftEarRotate: -24 + flutter,
        rightEarRotate: 24 - flutter,
        leftEarY: -2.5,
        rightEarY: -2.5,
        leftFootY: 2.5,
        rightFootY: 2.5,
        leftEyeY: 2.8,
        rightEyeY: 2.8,
      })
    },
  },

  // 37. Hanging (clinging playfully on a window edge)
  hanging: {
    id: 'hanging',
    category: 'motion',
    durationSec: 3.2,
    loop: true,
    evaluate: ({ t, gazeX, gazeY }) => {
      const sway = Math.sin(t * 1.9)
      return withPose({
        bodyY: 2 + Math.abs(sway) * 1.2,
        bodyRotate: sway * 6.5,
        leftEarRotate: -18 + sway * 5,
        rightEarRotate: 18 + sway * 5,
        leftFootY: 3.2,
        rightFootY: 3.2,
        leftFootRotate: sway * 16,
        rightFootRotate: -sway * 14,
        leftEyeX: gazeX * 2.8,
        leftEyeY: gazeY * 2.0,
        rightEyeX: gazeX * 2.8,
        rightEyeY: gazeY * 2.0,
      })
    },
  },

  // 38. Sitting (relaxed perch with gently dangling feet)
  sitting: {
    id: 'sitting',
    category: 'ambient',
    durationSec: 4.2,
    loop: true,
    evaluate: ({ t, gazeX, gazeY }) => {
      const swing = Math.sin(t * 2.3)
      const breath = Math.sin(t * 1.5)
      return withPose({
        bodyY: 3.2 + breath * 0.9,
        bodyScaleX: 1.04 - breath * 0.01,
        bodyScaleY: 0.96 + breath * 0.015,
        leftEarRotate: -4 + breath * 3,
        rightEarRotate: 4 - breath * 3,
        leftFootY: 1.5,
        rightFootY: 1.5,
        leftFootRotate: swing * 15,
        rightFootRotate: -swing * 15,
        leftEyeX: gazeX * 2.4,
        leftEyeY: gazeY * 1.8,
        rightEyeX: gazeX * 2.4,
        rightEyeY: gazeY * 1.8,
      })
    },
  },

  // 39. Crawling (low stealthy scurry)
  crawling: {
    id: 'crawling',
    category: 'motion',
    durationSec: 1.6,
    loop: false,
    nextState: 'idle',
    evaluate: ({ t }) => {
      const c = t * 10
      const sL = Math.sin(c)
      const sR = Math.sin(c + Math.PI)
      return withPose({
        bodyY: 6 + Math.abs(sL) * 1.5,
        bodyScaleX: 1.12,
        bodyScaleY: 0.86,
        bodyRotate: sL * 4,
        leftEarRotate: 14,
        rightEarRotate: -14,
        leftFootX: sL * 4.5,
        rightFootX: sR * 4.5,
        leftEyeY: 1.8,
        rightEyeY: 1.8,
      })
    },
  },

  // 40. Corner Turn (pivoting smoothly around a Terminal corner)
  corner_turn: {
    id: 'corner_turn',
    category: 'motion',
    durationSec: 0.65,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      const arc = Math.sin(p * Math.PI)
      return withPose({
        bodyRotate: arc * 22,
        bodyY: -arc * 4,
        bodyScaleX: 1 - arc * 0.08,
        bodyScaleY: 1 + arc * 0.06,
        leftEarRotate: -arc * 16,
        rightEarRotate: arc * 16,
      })
    },
  },

  // 41. Falling and Recovery (slip, tumble, squash, spring back up)
  falling_recovery: {
    id: 'falling_recovery',
    category: 'motion',
    durationSec: 1.35,
    loop: false,
    nextState: 'idle',
    evaluate: ({ p }) => {
      if (p < 0.45) {
        const u = p / 0.45
        return withPose({
          bodyY: -10 * (1 - u) + u * 8,
          bodyRotate: u * 26,
          leftEarRotate: -22,
          rightEarRotate: 22,
          leftEyeScaleY: 1.2,
          rightEyeScaleY: 1.2,
        })
      }
      const r = (p - 0.45) / 0.55
      const squash = Math.sin(r * Math.PI)
      return withPose({
        bodyY: (1 - r) * 8 - squash * 3,
        bodyRotate: 26 * (1 - easeOutCubic(r)),
        bodyScaleX: 1 + (1 - r) * 0.16,
        bodyScaleY: 1 - (1 - r) * 0.16,
        leftEarRotate: (1 - r) * 18,
        rightEarRotate: -(1 - r) * 18,
      })
    },
  },
}

export function isPipAnimationId(value: string): value is PipAnimationId {
  return (PIP_ANIMATION_IDS as readonly string[]).includes(value)
}

export const PIP_ANIMATION_COUNT = PIP_ANIMATION_IDS.length
