export interface QualityProfile {
  isMobile: boolean
  lowTier: boolean
  cols: number
  rows: number
  voxelCount: number
  dpr: number
  captureScale: number
  antialias: boolean
  enableAudioImpact: boolean
}

export function computeAdaptiveQuality(
  terminalWidth: number,
  terminalHeight: number,
): QualityProfile {
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
  const narrow = typeof window !== 'undefined' && window.innerWidth <= 768
  const isMobile = coarse || narrow

  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
  const mem = typeof navigator !== 'undefined' ? (navigator as unknown as { deviceMemory?: number }).deviceMemory || 8 : 8
  const lowTier = cores <= 4 || mem <= 4

  const baseBudget = isMobile ? (lowTier ? 260 : 380) : lowTier ? 780 : 1180
  const safeW = Math.max(240, terminalWidth)
  const safeH = Math.max(180, terminalHeight)
  const aspect = safeW / safeH

  const cols = Math.max(12, Math.min(52, Math.round(Math.sqrt(baseBudget * aspect))))
  const rows = Math.max(10, Math.min(36, Math.round(baseBudget / cols)))

  const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  const dpr = isMobile ? Math.min(rawDpr, 1.35) : Math.min(rawDpr, 1.75)
  const captureScale = isMobile ? Math.min(rawDpr, 1.5) : Math.min(rawDpr, 2)

  return {
    isMobile,
    lowTier,
    cols,
    rows,
    voxelCount: cols * rows,
    dpr,
    captureScale,
    antialias: !isMobile || rawDpr <= 1.25,
    enableAudioImpact: !lowTier,
  }
}
