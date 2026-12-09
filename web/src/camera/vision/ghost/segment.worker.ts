import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision'

let segmenter: ImageSegmenter
self.onmessage = async ({ data }: MessageEvent<
  { type: 'init'; root: string; model: string } | { type: 'frame'; bitmap: ImageBitmap; at: number }
>) => {
  try {
    if (data.type === 'init') {
      segmenter = await ImageSegmenter.createFromOptions(await FilesetResolver.forVisionTasks(data.root + 'wasm'), {
        baseOptions: { modelAssetPath: data.model, delegate: 'CPU' },
        runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
      })
      self.postMessage({ type: 'ready' })
    } else {
      segmenter.segmentForVideo(data.bitmap, data.at, result => {
        // The binary selfie model may expose only its foreground probability.
        const masks = result.confidenceMasks
        const mask = masks?.length === 1 ? masks[0] : masks?.[1]
        if (!mask) throw new Error('Missing foreground confidence mask')
        const values = mask.getAsFloat32Array()
        const alpha = new Uint8ClampedArray(values.length)
        for (let i = 0; i < values.length; i++) {
          if (!Number.isFinite(values[i])) throw new Error('Invalid mask')
          alpha[i] = values[i] * 255
        }
        self.postMessage({ type: 'mask', width: mask.width, height: mask.height, alpha }, { transfer: [alpha.buffer] })
      })
    }
  } catch {
    self.postMessage({ type: 'error' })
  } finally {
    if (data.type === 'frame') data.bitmap.close()
  }
}
