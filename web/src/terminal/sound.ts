class SoftlabSoundEngine {
  private ctx: AudioContext | null = null
  private enabled = false
  private lastImpactAt = 0
  private activeNodes: Set<AudioNode> = new Set()

  isEnabled(): boolean {
    return this.enabled
  }

  setEnabled(next: boolean): void {
    this.enabled = next
    if (next) {
      this.ensureContext()
    } else {
      this.stopAll()
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!this.ctx) {
      this.ctx = new AudioCtx()
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  private track(node: AudioNode): void {
    this.activeNodes.add(node)
  }

  private untrack(node: AudioNode): void {
    this.activeNodes.delete(node)
    try {
      node.disconnect()
    } catch {
      // Ignore already disconnected node.
    }
  }

  playKeystroke(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(1150, now)
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.016)
    gain.gain.setValueAtTime(0.024, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018)
    osc.connect(gain)
    gain.connect(ctx.destination)
    this.track(osc)
    osc.onended = () => {
      this.untrack(osc)
      this.untrack(gain)
    }
    osc.start(now)
    osc.stop(now + 0.02)
  }

  playConnect(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const freqs = [330, 440]
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const start = now + idx * 0.075
      osc.type = 'sine'
      osc.frequency.setValueAtTime(f, start)
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.linearRampToValueAtTime(0.035, start + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14)
      osc.connect(gain)
      gain.connect(ctx.destination)
      this.track(osc)
      osc.onended = () => {
        this.untrack(osc)
        this.untrack(gain)
      }
      osc.start(start)
      osc.stop(start + 0.15)
    })
  }

  playErrorTick(progress01: number): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    const baseFreq = 150 + Math.min(1, Math.max(0, progress01)) * 90
    osc.frequency.setValueAtTime(baseFreq, now)
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.78, now + 0.028)
    gain.gain.setValueAtTime(0.016, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03)
    osc.connect(gain)
    gain.connect(ctx.destination)
    this.track(osc)
    osc.onended = () => {
      this.untrack(osc)
      this.untrack(gain)
    }
    osc.start(now)
    osc.stop(now + 0.032)
  }

  playGlitchRumble(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const dur = 0.55
    const bufferSize = Math.floor(ctx.sampleRate * dur)
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let last = 0
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1
      last = (last + 0.04 * white) / 1.04
      data[i] = last * 3.2
    }
    const src = ctx.createBufferSource()
    src.buffer = buffer
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(140, now)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.09, now + 0.08)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)
    this.track(src)
    src.onended = () => {
      this.untrack(src)
      this.untrack(filter)
      this.untrack(gain)
    }
    src.start(now)
  }

  playVoxelImpact(intensity = 0.5): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const nowMs = performance.now()
    if (nowMs - this.lastImpactAt < 110) return
    this.lastImpactAt = nowMs

    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    const startFreq = 105 + Math.random() * 45
    osc.frequency.setValueAtTime(startFreq, now)
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.065)
    const peak = Math.min(0.04, Math.max(0.008, intensity * 0.032))
    gain.gain.setValueAtTime(peak, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07)
    osc.connect(gain)
    gain.connect(ctx.destination)
    this.track(osc)
    osc.onended = () => {
      this.untrack(osc)
      this.untrack(gain)
    }
    osc.start(now)
    osc.stop(now + 0.075)
  }

  playRoomReveal(): void {
    const ctx = this.ensureContext()
    if (!ctx) return
    const now = ctx.currentTime
    const notes = [220, 277.18, 329.63]
    notes.forEach(freq => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(0.022, now + 0.25)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15)
      osc.connect(gain)
      gain.connect(ctx.destination)
      this.track(osc)
      osc.onended = () => {
        this.untrack(osc)
        this.untrack(gain)
      }
      osc.start(now)
      osc.stop(now + 1.2)
    })
  }

  stopAll(): void {
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          ;(node as AudioScheduledSourceNode).stop()
        }
      } catch {
        // Ignore already stopped sources.
      }
      try {
        node.disconnect()
      } catch {
        // Ignore already disconnected nodes.
      }
    }
    this.activeNodes.clear()
  }
}

export const softlabSound = new SoftlabSoundEngine()
