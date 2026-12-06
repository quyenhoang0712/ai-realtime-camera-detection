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
  implemented: boolean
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

export interface RoomStatusOverride {
  id: RoomId
  status?: RoomStatus
  description?: { en: string; vi: string }
}

export const ROOM_REGISTRY: readonly RoomNode[] = [
  {
    id: 'node_01',
    code: '01',
    slug: 'workspace',
    aliases: ['workspace', 'vision', 'node_01', '01', '1', '01 / workspace', 'node_01 / vision'],
    path: 'node_01 / workspace',
    shortPath: '01 / workspace',
    displayLabel: '01 / workspace',
    implemented: true,
    description: {
      en: 'Interactive 3D Workspace',
      vi: 'Không gian làm việc 3D',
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
    implemented: false,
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

export const ACTIVE_ROOMS: readonly RoomNode[] = ROOM_REGISTRY.filter(isRoomAvailable)

export const DEFAULT_ROOM_ID: RoomId = 'node_01'

export function getRoom(id: RoomId): RoomNode {
  return ROOM_REGISTRY.find(room => room.id === id) ?? ROOM_REGISTRY[0]
}

export function resolveRoomTarget(target: string, rooms: readonly RoomNode[] = ROOM_REGISTRY): RoomNode | null {
  const normalized = target.trim().toLowerCase()
  if (!normalized) return rooms.find(room => room.id === DEFAULT_ROOM_ID) ?? null
  return (
    rooms.find(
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
  return room.implemented && room.status === 'active'
}

export function formatNodesSummary(rooms: readonly RoomNode[] = ROOM_REGISTRY): string {
  return rooms
    .map(room => `${room.code}/${room.slug} [${isRoomAvailable(room) ? 'online' : 'offline'}]`)
    .join(' · ')
}

/** Merges future server-provided room flags cleanly while keeping unimplemented rooms guarded. */
export function applyRoomOverrides(
  overrides: readonly RoomStatusOverride[],
  base: readonly RoomNode[] = ROOM_REGISTRY,
): RoomNode[] {
  const byId = new Map(overrides.map(o => [o.id, o]))
  return base.map(room => {
    const patch = byId.get(room.id)
    if (!patch) return room
    const status = room.implemented && patch.status ? patch.status : room.status
    return {
      ...room,
      status,
      statusLabel: status !== room.status && status === 'offline' ? { en: 'offline', vi: 'ngoại tuyến' } : room.statusLabel,
      description: patch.description ?? room.description,
    }
  })
}
