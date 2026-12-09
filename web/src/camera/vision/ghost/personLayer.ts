import { CleanBackgroundGate } from './background'

function surface() {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  return { canvas, ctx }
}

type Reply = { type: 'ready' | 'error' } | { type: 'mask'; width: number; height: number; alpha: Uint8ClampedArray }

export class PersonLayer {
  private worker?: Worker
  private ready = false
  private pending = false
  private stopped = false
  failed = false
  private at = -Infinity
  private handSample = -Infinity
  private lastHand = -Infinity
  private maskTime = -Infinity
  private gate = new CleanBackgroundGate()
  private candidate = surface()
  private input = surface()
  private mask = surface()
  private maskedPlate = surface()
  private pixels?: ImageData
  private alpha?: Uint8ClampedArray
  private noise = new Uint8Array(0)
  private lastFraction = -1
  private dimensions = ''
  verified = false

  constructor() {
    try {
      const root = new URL(import.meta.env.BASE_URL + 'hand-vision/', document.baseURI)
      this.worker = new Worker(new URL('segment.js', root))
      this.worker.onerror = () => this.fail()
      this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (this.stopped || this.failed) return
        if (data.type === 'ready') { this.ready = true; return }
        if (data.type !== 'mask') { this.fail(); return }
        this.pending = false
        if (performance.now() - this.at > 700 || data.alpha.length !== data.width * data.height) {
          this.gate.reset()
          return
        }
        if (this.mask.canvas.width !== data.width || this.mask.canvas.height !== data.height || !this.pixels) {
          this.mask.canvas.width = data.width
          this.mask.canvas.height = data.height
          this.pixels = this.mask.ctx.createImageData(data.width, data.height)
          this.noise = Uint8Array.from(data.alpha, () => Math.floor(Math.random() * 256))
        }
        this.alpha = data.alpha
        this.maskTime = this.at
        this.lastFraction = -1
        if (!this.verified) {
          const handFree = this.at - this.handSample < 320 && this.lastHand < this.at - 450
          this.verified = this.gate.observe(data.alpha, handFree, this.at)
        }
      }
      this.worker.postMessage({ type: 'init', root: root.href, model: new URL('../models/selfie_segmenter.tflite', root).href })
    } catch { this.fail() }
  }

  hands(count: number, now: number) {
    this.handSample = now
    if (count) { this.lastHand = now; this.gate.reset() }
  }

  usable(now: number) { return this.verified && !this.failed && now - this.maskTime < 700 }

  sample(video: HTMLVideoElement, now: number) {
    if (!this.ready || this.stopped || this.failed || !video.videoWidth) return
    const size = video.videoWidth + 'x' + video.videoHeight
    if (this.pending) {
      if (now - this.at > 4000) this.fail()
      return
    }
    if (size !== this.dimensions) {
      this.dimensions = size
      this.verified = false
      this.alpha = undefined
      this.gate.reset()
      const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight))
      this.candidate.canvas.width = this.maskedPlate.canvas.width = Math.round(video.videoWidth * scale)
      this.candidate.canvas.height = this.maskedPlate.canvas.height = Math.round(video.videoHeight * scale)
      const small = 256 / Math.max(video.videoWidth, video.videoHeight)
      this.input.canvas.width = Math.max(1, Math.round(video.videoWidth * small))
      this.input.canvas.height = Math.max(1, Math.round(video.videoHeight * small))
    }
    if (now - this.at < 100) return
    this.at = now
    this.pending = true
    // Freeze the exact high-resolution frame evaluated by the worker.
    if (!this.verified) this.candidate.ctx.drawImage(video, 0, 0, this.candidate.canvas.width, this.candidate.canvas.height)
    this.input.ctx.drawImage(this.verified ? video : this.candidate.canvas, 0, 0, this.input.canvas.width, this.input.canvas.height)
    void createImageBitmap(this.input.canvas).then(bitmap => {
      if (this.stopped || this.failed) bitmap.close()
      else this.worker?.postMessage({ type: 'frame', at: now, bitmap }, [bitmap])
    }).catch(() => this.fail())
  }

  draw(ctx: CanvasRenderingContext2D, fraction: number, aspect: number, now: number) {
    if (!this.usable(now) || !this.alpha || !this.pixels || fraction <= 0) return
    const level = Math.round(fraction * 60) / 60
    const layer = this.maskedPlate
    if (level !== this.lastFraction) {
      this.lastFraction = level
      const pixels = this.pixels.data
      for (let i = 0; i < this.alpha.length; i++) {
        const foreground = Math.min(1, Math.max(0, (this.alpha[i] - 14) / 130))
        const dissolve = Math.min(1, Math.max(0, (level * 1.18 - this.noise[i] / 255) / .18))
        pixels[i * 4 + 3] = 255 * foreground * dissolve
      }
      this.mask.ctx.putImageData(this.pixels, 0, 0)
      layer.ctx.globalCompositeOperation = 'copy'
      layer.ctx.drawImage(this.candidate.canvas, 0, 0)
      layer.ctx.globalCompositeOperation = 'destination-in'
      layer.ctx.filter = 'blur(1px)'
      layer.ctx.drawImage(this.mask.canvas, 0, 0, layer.canvas.width, layer.canvas.height)
      layer.ctx.filter = 'none'
    }
    ctx.drawImage(layer.canvas, 0, 0, aspect, 1)
  }

  private fail() {
    this.failed = true
    this.verified = false
    this.worker?.terminate()
  }

  dispose() {
    this.stopped = true
    this.worker?.terminate()
    for (const { canvas } of [this.candidate, this.input, this.mask, this.maskedPlate]) canvas.width = canvas.height = 0
    this.alpha = this.pixels = undefined
  }
}
