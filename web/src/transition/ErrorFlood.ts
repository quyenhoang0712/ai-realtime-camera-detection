import type { Lang } from '../i18n'
import type { RoomNode } from '../rooms/registry'

export type FloodLevel = 'ok' | 'warn' | 'err' | 'fatal' | 'sys'

export interface FloodLogEntry {
  id: string
  level: FloodLevel
  tag: string
  message: string
}

export interface FloodBudgetInput {
  viewportHeight: number
  terminalBodyHeight: number
  fontSizePx: number
  lineHeightPx: number
  isMobile: boolean
}

/**
 * Computes how many simulated overload lines are needed so the terminal body
 * fills roughly 85-95% of its visible viewport and scrolls rapidly before collapse.
 */
export function computeFloodLineCount(input: FloodBudgetInput): number {
  const safeLineHeight = Math.max(14, input.lineHeightPx || input.fontSizePx * 1.45 || 19)
  const visibleRows = Math.max(12, Math.floor(input.terminalBodyHeight / safeLineHeight))
  const targetMin = input.isMobile ? 32 : 44
  const targetMax = input.isMobile ? 76 : 100
  const scaled = Math.round(visibleRows * (input.isMobile ? 1.55 : 1.75))
  return Math.max(targetMin, Math.min(targetMax, scaled))
}

const WARN_MESSAGES_EN = [
  'unexpected spatial response',
  'memory buffer unstable',
  'viewport frame sync drift (+42ms)',
  'orthogonal basis parity mismatch',
  'terminal occlusion layer desynced',
  'ambient shader cache fragmented',
  'telemetry channel saturation at 91%',
]

const WARN_MESSAGES_VI = [
  'phản hồi không gian bất thường',
  'bộ đệm bộ nhớ mất ổn định',
  'lệch đồng bộ khung hình (+42ms)',
  'sai lệch hệ tọa độ trực giao',
  'mất đồng bộ lớp hiển thị terminal',
  'bộ nhớ shader bị phân mảnh',
  'kênh đo lường đạt ngưỡng 91%',
]

const ERR_MESSAGES_EN = [
  'terminal boundary corrupted',
  'render matrix overflow',
  'viewport integrity lost',
  'spatial coordinates invalid',
  'geometry containment failure',
  'DOM containment constraint violated',
  'z-buffer partition fault',
  'raster plane fracture detected',
  'kernel pipe broken: node_01',
  'voxel grid lattice destabilized',
  '0x0000FF04 :: SEGFAULT_BOUNDARY',
  '0x0000FF08 :: STACK_DESYNC',
  '0x0000FF0C :: MATRIX_OVERFLOW',
  '0x0000FF10 :: FRAME_UNBOUND',
  '0x0000FF14 :: PHYSICS_UNLOCKED',
]

const ERR_MESSAGES_VI = [
  'ranh giới terminal bị hỏng',
  'tràn ma trận kết xuất',
  'mất toàn vẹn khung nhìn',
  'tọa độ không gian không hợp lệ',
  'lỗi đóng gói hình học 3D',
  'vi phạm ràng buộc khung DOM',
  'lỗi phân vùng bộ đệm chiều sâu',
  'phát hiện nứt gãy mặt phẳng raster',
  'đứt đường ống nhân: node_01',
  'mạng lưới voxel mất ổn định',
  '0x0000FF04 :: SEGFAULT_BOUNDARY',
  '0x0000FF08 :: STACK_DESYNC',
  '0x0000FF0C :: MATRIX_OVERFLOW',
  '0x0000FF10 :: FRAME_UNBOUND',
  '0x0000FF14 :: PHYSICS_UNLOCKED',
]

export function generateConnectionLogs(room: RoomNode, lang: Lang): FloodLogEntry[] {
  const isVi = lang === 'vi'
  return [
    {
      id: 'conn-0',
      level: 'ok',
      tag: '[ OK ]',
      message: isVi ? `đang định vị ${room.id} (${room.shortPath})` : `resolving ${room.id} (${room.shortPath})`,
    },
    {
      id: 'conn-1',
      level: 'ok',
      tag: '[ OK ]',
      message: isVi ? 'đã xác định không gian 3D mục tiêu' : 'spatial environment located',
    },
    {
      id: 'conn-2',
      level: 'ok',
      tag: '[ OK ]',
      message: isVi ? 'đã khởi tạo bộ đệm hình học' : 'geometry buffer initialized',
    },
  ]
}

export function generateOverloadLogs(totalCount: number, lang: Lang): FloodLogEntry[] {
  const isVi = lang === 'vi'
  const warns = isVi ? WARN_MESSAGES_VI : WARN_MESSAGES_EN
  const errs = isVi ? ERR_MESSAGES_VI : ERR_MESSAGES_EN
  const warnCount = Math.max(4, Math.floor(totalCount * 0.18))
  const entries: FloodLogEntry[] = []

  for (let i = 0; i < totalCount; i++) {
    if (i < warnCount) {
      entries.push({
        id: `flood-${i}`,
        level: 'warn',
        tag: '[ WARN ]',
        message: warns[i % warns.length],
      })
    } else if (i === totalCount - 1) {
      entries.push({
        id: `flood-${i}`,
        level: 'fatal',
        tag: '[ FATAL ]',
        message: isVi ? 'SỤP ĐỔ TERMINAL SẮP XẢY RA' : 'TERMINAL COLLAPSE IMMINENT',
      })
    } else {
      const idx = i - warnCount
      const hex = (0x0000ff04 + idx * 4).toString(16).toUpperCase().padStart(8, '0')
      const base = errs[idx % errs.length]
      const msg = idx >= errs.length && idx % 3 === 0 ? `0x${hex} :: ${base}` : base
      entries.push({
        id: `flood-${i}`,
        level: 'err',
        tag: '[ ERR ]',
        message: msg,
      })
    }
  }

  return entries
}

export function generateFatalGlitchLogs(lang: Lang): FloodLogEntry[] {
  const isVi = lang === 'vi'
  return [
    {
      id: 'fatal-0',
      level: 'fatal',
      tag: '[ FATAL ]',
      message: isVi ? 'MẤT TOÀN VẸN TERMINAL' : 'TERMINAL INTEGRITY LOST',
    },
    {
      id: 'fatal-1',
      level: 'sys',
      tag: '[ SYS ]',
      message: isVi ? 'ĐANG GIẢI PHÓNG RÀNG BUỘC VẬT LÝ...' : 'RELEASING PHYSICAL CONSTRAINTS...',
    },
  ]
}

/**
 * Returns how many overload lines should be visible at normalized overload progress u in [0, 1].
 * Uses an accelerating ease-in curve so logs start steady and surge rapidly.
 */
export function computeAcceleratedFloodVisibleCount(progress01: number, totalCount: number): number {
  const clamped = Math.max(0, Math.min(1, progress01))
  const curved = Math.pow(clamped, 1.85)
  return Math.min(totalCount, Math.max(1, Math.floor(curved * totalCount)))
}
