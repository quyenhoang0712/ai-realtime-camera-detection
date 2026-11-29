export type RoomId = 'node_01'

export interface RoomNode {
  id: RoomId
  code: string
  slug: string
  path: string
  shortPath: string
  description: string
  status: 'active'
  capabilities: readonly string[]
}

export const ROOM_REGISTRY: readonly RoomNode[] = [
  {
    id: 'node_01',
    code: '01',
    slug: 'vision',
    path: 'node_01 / vision',
    shortPath: '01 / vision',
    description: 'Computer Vision Environment',
    status: 'active',
    capabilities: [
      'Camera',
      'Computer Vision',
      'Real-time Inference',
      'Vision Pipeline',
      'Hand Tracking',
      'Augmented Reality',
    ],
  },
] as const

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
        room.shortPath.toLowerCase() === normalized,
    ) ?? null
  )
}
