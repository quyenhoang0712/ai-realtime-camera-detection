import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision'
import type { RawHand } from './hands'

export async function createDetector(root: string) {
  const files = await FilesetResolver.forVisionTasks(root + 'wasm')
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: root + 'hand_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5,
  })
}

export function unpack(result: HandLandmarkerResult): RawHand[] {
  return result.landmarks.map((points, index) => {
    const category = result.handedness[index]?.[0]
    return { points, label: category?.categoryName ?? '', score: category?.score ?? 0 }
  })
}
