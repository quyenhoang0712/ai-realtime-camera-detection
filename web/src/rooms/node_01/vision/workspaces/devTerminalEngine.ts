import type { Lang } from '../../../../i18n'

export const DEV_TERMINAL_COMMANDS = [
  'help',
  'about',
  'ls',
  'status',
  'python',
  'vision',
  'pipeline',
  'models',
  'version',
  'clear',
  'date',
  'whoami',
  'exit',
] as const

export type DevCommandName = (typeof DEV_TERMINAL_COMMANDS)[number]

export interface DevRuntimeSnapshot {
  cameraStatus: string
  modelStatus: string
  backend: string
  inferenceFps: number
  renderFps: number
  latencyMs: number
  stages: { label: string; detail: string; state: string }[]
}

export interface DevTerminalOutputLine {
  kind: 'cmd' | 'out' | 'accent' | 'muted'
  text: string
}

export type DevCommandAction =
  | { type: 'append'; lines: DevTerminalOutputLine[] }
  | { type: 'clear' }
  | { type: 'exit' }

export function autocompleteDevCommand(prefix: string): string | null {
  const clean = prefix.trim().toLowerCase()
  if (!clean) return 'help'
  const matches = DEV_TERMINAL_COMMANDS.filter(c => c.startsWith(clean))
  return matches.length === 1 ? matches[0] : matches[0] ?? null
}

export function executeDevCommand(
  rawInput: string,
  lang: Lang,
  snapshot: DevRuntimeSnapshot,
  now: Date = new Date(),
): DevCommandAction {
  const cmd = rawInput.trim().toLowerCase()
  if (!cmd) return { type: 'append', lines: [] }

  if (cmd === 'clear') return { type: 'clear' }
  if (cmd === 'exit') return { type: 'exit' }

  const vi = lang === 'vi'
  let out: DevTerminalOutputLine[] = []

  switch (cmd) {
    case 'help':
      out = [
        { kind: 'accent', text: vi ? 'Lệnh được hỗ trợ:' : 'Whitelisted developer commands:' },
        { kind: 'out', text: '  help      about     ls        status' },
        { kind: 'out', text: '  python    vision    pipeline  models' },
        { kind: 'out', text: '  version   date      whoami    clear   exit' },
      ]
      break
    case 'about':
      out = [
        { kind: 'accent', text: 'softlab — node_01 / vision' },
        {
          kind: 'out',
          text: vi
            ? 'Không gian nghiên cứu thị giác máy tính theo phong cách Warm Minimalism × Retro Hacker Terminal × Japandi.'
            : 'Interactive computer vision workspace built in Warm Minimalism × Retro Hacker Terminal × Japandi aesthetics.',
        },
        { kind: 'muted', text: 'crafted by casablanca.' },
      ]
      break
    case 'ls':
      out = [
        { kind: 'out', text: 'drwxr-xr-x  camera/        drwxr-xr-x  vision/' },
        { kind: 'out', text: 'drwxr-xr-x  workspaces/    drwxr-xr-x  models/' },
        { kind: 'out', text: '-rw-r--r--  README.md      -rw-r--r--  package.json' },
      ]
      break
    case 'status':
      out = [
        { kind: 'accent', text: vi ? 'Trạng thái runtime hiện tại:' : 'Current runtime telemetry:' },
        { kind: 'out', text: `  camera   : ${snapshot.cameraStatus}` },
        { kind: 'out', text: `  model    : ${snapshot.modelStatus} (${snapshot.backend})` },
        { kind: 'out', text: `  inf_fps  : ${snapshot.inferenceFps || '0'} fps · ${snapshot.latencyMs || '0'} ms` },
        { kind: 'out', text: `  scene_fps: ${snapshot.renderFps || '—'} fps` },
      ]
      break
    case 'python':
      out = [
        { kind: 'accent', text: vi ? 'Môi trường Python Desktop (chạy cục bộ, không mô phỏng giả):' : 'Python desktop environment (local repo entrypoint, not browser-emulated):' },
        { kind: 'out', text: '  ./.venv/bin/python main.py' },
        { kind: 'muted', text: vi ? 'Modules: hand_tracking.py, heart_effects.py, energy_box_effects.py, portal_effects.py' : 'Modules: hand_tracking.py, heart_effects.py, energy_box_effects.py, portal_effects.py' },
      ]
      break
    case 'vision':
      out = [
        { kind: 'accent', text: vi ? 'Pipeline Vision trên trình duyệt:' : 'Browser Vision Pipeline:' },
        {
          kind: 'out',
          text: vi
            ? '  MediaPipe HandLandmarker (21 điểm mốc/tay) -> Đếm ngón tay -> Bộ cử chỉ AR (Khung xương, Trái tim, Khối năng lượng, Cổng năng lượng).'
            : '  MediaPipe HandLandmarker (21 landmarks/hand) -> Finger Count -> AR Gestures (Skeleton, Heart, Energy Cube, Energy Portal).',
        },
        { kind: 'muted', text: vi ? '  Mẹo: đóng terminal và nhấn màn hình chính để mở Webcam Studio.' : '  Tip: exit terminal and click the main monitor to launch Webcam Studio.' },
      ]
      break
    case 'pipeline':
      out = [
        { kind: 'accent', text: vi ? 'Các bước pipeline:' : 'Live pipeline stages:' },
        ...snapshot.stages.map(s => ({
          kind: 'out' as const,
          text: `  [${s.state.toUpperCase().padEnd(6)}] ${s.label.padEnd(20)} · ${s.detail}`,
        })),
      ]
      break
    case 'models':
      out = [
        { kind: 'accent', text: vi ? 'Mô hình trong dự án:' : 'Active repository models:' },
        { kind: 'out', text: '  1. MediaPipe HandLandmarker (21-point 3D hand pose, Web Worker)' },
        { kind: 'out', text: '  2. YOLO11n (yolo11n.pt — Python local detection pipeline)' },
      ]
      break
    case 'version':
      out = [
        { kind: 'out', text: 'softlab/node_01 v0.1.0 (three.js + react + mediapipe-tasks-vision)' },
        { kind: 'muted', text: 'crafted by casablanca.' },
      ]
      break
    case 'date':
      out = [{ kind: 'out', text: now.toLocaleString(vi ? 'vi-VN' : 'en-US', { dateStyle: 'full', timeStyle: 'medium' }) }]
      break
    case 'whoami':
      out = [{ kind: 'out', text: 'guest@softlab (node_01/vision)' }]
      break
    default:
      out = [
        {
          kind: 'muted',
          text: vi
            ? `Lệnh không nằm trong whitelist: "${cmd}". Gõ "help" để xem danh sách.`
            : `Command not in sandbox whitelist: "${cmd}". Type "help" for available commands.`,
        },
      ]
      break
  }

  return { type: 'append', lines: out }
}
