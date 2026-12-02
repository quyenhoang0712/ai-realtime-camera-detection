export type RoomId = 'node_01' | 'node_02'
export type RoomStatus = 'active' | 'offline'

export interface RoomNode {
  id: RoomId
  code: string
  slug: string
  aliases: readonly string[]
  path: string
  shortPath: string
  displayLabel: string
  description: {
    en: string
    vi: string
  }
  status: RoomStatus
  statusLabel: {
    en: string
    vi: string
  }
  capabilities: readonly string[]
}

export const ROOM_REGISTRY: readonly RoomNode[] = [
  {
    id: 'node_01',
    code: '01',
    slug: 'workspace',
    aliases: ['workspace', 'vision', 'node_01', '01', '1', '01 / workspace', 'node_01 / vision'],
    path: 'node_01 / vision',
    shortPath: '01 / workspace',
    displayLabel: '01 / workspace',
    description: {
      en: 'Computer Vision & Spatial Studio',
      vi: 'Không gian Thị giác Máy tính & 3D',
    },
    status: 'active',
    statusLabel: {
      en: 'online',
      vi: 'trực tuyến',
    },
    capabilities: [
      'Camera',
      'Computer Vision',
      'Real-time Inference',
      'Vision Pipeline',
      'Hand Tracking',
      'Augmented Reality',
    ],
  },
  {
    id: 'node_02',
    code: '02',
    slug: 'personal',
    aliases: ['personal', 'node_02', '02', '2', '02 / personal', 'node_02 / personal'],
    path: 'node_02 / personal',
    shortPath: '02 / personal',
    displayLabel: '02 / personal',
    description: {
      en: 'Personal Room (under development)',
      vi: 'Phòng Cá nhân (đang phát triển)',
    },
    status: 'offline',
    statusLabel: {
      en: 'offline · under development',
      vi: 'ngoại tuyến · đang phát triển',
    },
    capabilities: [],
  },
] as const

export const ACTIVE_ROOMS: readonly RoomNode[] = ROOM_REGISTRY.filter(room => room.status === 'active')

export const DEFAULT_ROOM_ID: RoomId = 'node_01'

export function getRoom(id: RoomId): RoomNode {
  return ROOM_REGISTRY.find(room => room.id === id) ?? ROOM_REGISTRY[0]
}

export function resolveRoomTarget(target: string): RoomNode | null {
  const normalized = target.trim().toLowerCase()
  if (!normalized) return getRoom(DEFAULT_ROOM_ID)
  return (
    ROOM_REGISTRY.find(
      room =>
        room.slug === normalized ||
        room.code === normalized ||
        String(Number(room.code)) === normalized ||
        room.id === normalized ||
        room.path.toLowerCase() === normalized ||
        room.shortPath.toLowerCase() === normalized ||
        room.aliases.some(alias => alias === normalized),
    ) ?? null
  )
}

export function isRoomAvailable(room: RoomNode): boolean {
  return room.status === 'active'
}
