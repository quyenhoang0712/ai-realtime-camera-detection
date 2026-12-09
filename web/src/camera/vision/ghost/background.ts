// Admit a single, fully segmented source frame only after a continuous empty interval.
export class CleanBackgroundGate {
  private since: number | null = null
  private last = -Infinity
  reset() { this.since = null }
  observe(alpha: Uint8ClampedArray, handFree: boolean, at: number) {
    if (at - this.last > 450) this.reset()
    this.last = at
    if (!handFree || !alpha.length || alpha.some(v => v >= 26)) {
      this.reset()
      return false
    }
    this.since ??= at
    return at - this.since >= 1500
  }
}
