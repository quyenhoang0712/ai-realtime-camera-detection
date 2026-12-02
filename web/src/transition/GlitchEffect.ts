const GLITCH_GLYPHS = '▓▒░╬╪┼─│#@%*?!'

function hashStep(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

/**
 * Applies restrained, deterministic character distortion during the glitch phase
 * without producing jarring strobing or illegible noise across the whole screen.
 */
export function corruptLineText(text: string, intensity: number, tick: number, lineSeed = 0): string {
  if (intensity <= 0.02 || !text) return text
  const chars = Array.from(text)
  const rate = Math.min(0.24, intensity * 0.22)
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]
    if (ch === ' ' || ch === '[' || ch === ']') continue
    const r = hashStep(i * 1.37 + tick * 3.13 + lineSeed * 7.91)
    if (r < rate) {
      const gIdx = Math.floor(hashStep(i + tick * 5.7 + lineSeed) * GLITCH_GLYPHS.length)
      chars[i] = GLITCH_GLYPHS[gIdx]
    }
  }
  return chars.join('')
}

export interface GlitchVisualFrame {
  jitterX: number
  jitterY: number
  skewX: number
  chromaPx: number
  sliceOffsetPx: number
}

export function computeGlitchFrame(progress01: number, tick: number): GlitchVisualFrame {
  const ramp = Math.max(0, Math.min(1, progress01))
  const amp = 0.8 + ramp * 3.2
  const r1 = hashStep(tick * 2.17) - 0.5
  const r2 = hashStep(tick * 3.41 + 11) - 0.5
  const r3 = hashStep(tick * 5.19 + 29) - 0.5
  return {
    jitterX: Math.round(r1 * amp * 20) / 10,
    jitterY: Math.round(r2 * amp * 12) / 10,
    skewX: Math.round(r3 * ramp * 1.4 * 100) / 100,
    chromaPx: Math.round((0.8 + ramp * 1.8) * 10) / 10,
    sliceOffsetPx: Math.round(r1 * (3 + ramp * 9)),
  }
}
