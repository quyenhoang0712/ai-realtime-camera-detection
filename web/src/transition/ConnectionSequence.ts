import type { Lang } from '../i18n'
import type { RoomNode } from '../rooms/registry'
import type { TransitionPhase } from './types'

export interface ConnectionLogLine {
  id: string
  tone: 'muted' | 'sand' | 'sage'
  text: string
}

export interface ConnectionProgressInput {
  phase: TransitionPhase
  chunkLoaded: boolean
  sceneReady: boolean
  elapsedMs: number
}

/**
 * Computes honest loading/reconstruction progress grounded in real module & scene readiness.
 * Never reports 100% before the 3D scene has finished initializing.
 */
export function computeRealConnectionProgress({
  phase,
  chunkLoaded,
  sceneReady,
  elapsedMs,
}: ConnectionProgressInput): number {
  if (phase === 'completed') return 100
  if (phase === 'lighting') return sceneReady ? 92 : 70
  if (phase === 'materials') return sceneReady ? 76 : 64
  if (phase === 'wireframe') return sceneReady ? 60 : 52
  if (phase === 'connecting') {
    const timeFactor = Math.min(1, Math.max(0, elapsedMs / 700))
    if (!chunkLoaded) return Math.round(12 + timeFactor * 18) // max 30% until chunk arrives
    if (!sceneReady) return Math.round(32 + timeFactor * 18) // max 50% until WebGL scene ready
    return Math.round(36 + timeFactor * 16)
  }
  return 0
}

export function getConnectionSequenceLines(
  room: RoomNode,
  lang: Lang,
  chunkLoaded: boolean,
  sceneReady: boolean,
  phase: TransitionPhase,
  elapsedMs: number,
): ConnectionLogLine[] {
  const vi = lang === 'vi'
  const lines: ConnectionLogLine[] = [
    {
      id: 'seq-resolve',
      tone: 'muted',
      text: vi ? `> đang định vị ${room.shortPath}...` : `> resolving ${room.shortPath}...`,
    },
  ]

  if (elapsedMs >= 130 || chunkLoaded || phase !== 'connecting') {
    lines.push({
      id: 'seq-connect',
      tone: 'muted',
      text: vi ? '> thiết lập kết nối không gian...' : '> establishing spatial connection...',
    })
  }

  if (elapsedMs >= 280 || chunkLoaded || phase !== 'connecting') {
    lines.push({
      id: 'seq-buffers',
      tone: chunkLoaded ? 'sand' : 'muted',
      text: vi
        ? chunkLoaded
          ? '> đã tải bộ đệm hình học...'
          : '> đang tải bộ đệm hình học...'
        : chunkLoaded
          ? '> geometry buffers loaded...'
          : '> loading geometry buffers...',
    })
  }

  if (sceneReady || phase === 'wireframe' || phase === 'materials' || phase === 'lighting' || phase === 'completed') {
    lines.push({
      id: 'seq-reconstruct',
      tone: 'sand',
      text: vi ? '> đang tái dựng kiến trúc không gian...' : '> reconstructing environment...',
    })
  }

  if (phase === 'materials' || phase === 'lighting' || phase === 'completed') {
    lines.push({
      id: 'seq-materials',
      tone: 'sand',
      text: vi ? '> đang ánh xạ vật liệu bề mặt...' : '> mapping surface materials...',
    })
  }

  if (phase === 'lighting' || phase === 'completed') {
    lines.push({
      id: 'seq-lighting',
      tone: 'sand',
      text: vi ? '> đang hiệu chỉnh nguồn sáng...' : '> calibrating light sources...',
    })
  }

  if (sceneReady && (phase === 'wireframe' || phase === 'materials' || phase === 'lighting' || phase === 'completed')) {
    lines.push({
      id: 'seq-ready',
      tone: 'sage',
      text: vi ? '[ OK ] môi trường không gian đã sẵn sàng.' : '[ OK ] spatial environment ready.',
    })
  }

  return lines
}
