export type V3 = [number, number, number]

export type InteractiveId =
  | 'main_computer'
  | 'macbook'
  | 'bookshelf'
  | 'hidden_archive'
  | 'compute_node'
  | 'speakers'
  | 'clock'
  | 'lighting_lamp'
  | 'lighting_bar'
  | 'notebook'
  | 'coffee'

export type WorkspaceId =
  | 'vision_workspace'
  | 'dev_terminal'
  | 'cv_library'
  | 'hidden_archive'
  | 'porsche_gallery'
  | 'vehicle_vision'
  | 'jersey_display'
  | 'music_player'
  | 'clock_panel'
  | 'lighting_panel'
  | 'changelog'
  | 'coffee_break'

export type InteractiveIconName =
  | 'monitor'
  | 'focus'
  | 'terminal'
  | 'book'
  | 'lock'
  | 'car'
  | 'speaker'
  | 'clock'
  | 'lamp'
  | 'lightbar'
  | 'notebook'
  | 'coffee'

export interface InteractiveMeta {
  id: InteractiveId
  workspace: WorkspaceId
  icon: InteractiveIconName
  anchor: V3
  name: { en: string; vi: string }
  description: { en: string; vi: string }
  tooltip: { en: string; vi: string }
}

export const INTERACTIVE_REGISTRY: Record<InteractiveId, InteractiveMeta> = {
  main_computer: {
    id: 'main_computer',
    workspace: 'vision_workspace',
    icon: 'monitor',
    anchor: [-.41, 1.80, -2.14],
    name: { en: 'Main Monitor', vi: 'Màn hình chính' },
    description: {
      en: 'Vision Workspace & Webcam Studio',
      vi: 'Không gian Thị giác & Webcam Studio',
    },
    tooltip: { en: '> enter computer', vi: '> enter computer' },
  },
  macbook: {
    id: 'macbook',
    workspace: 'dev_terminal',
    icon: 'terminal',
    anchor: [-3.11, 1.45, -.66],
    name: { en: 'MacBook Pro', vi: 'MacBook Pro' },
    description: {
      en: 'Auxiliary developer terminal',
      vi: 'Terminal dành cho nhà phát triển',
    },
    tooltip: { en: '> open terminal', vi: '> open terminal' },
  },
  bookshelf: {
    id: 'bookshelf',
    workspace: 'cv_library',
    icon: 'book',
    anchor: [-3.14, 2.62, 1.67],
    name: { en: 'Vision Library', vi: 'Thư viện Thị giác' },
    description: {
      en: 'Computer Vision & ML reference shelf',
      vi: 'Tài liệu Thị giác Máy tính & ML',
    },
    tooltip: { en: '> browse library', vi: '> browse library' },
  },
  hidden_archive: {
    id: 'hidden_archive',
    workspace: 'hidden_archive',
    icon: 'lock',
    anchor: [-3.12, 2.10, 2.75],
    name: { en: 'Unlisted Volume', vi: 'Cuốn sách ẩn' },
    description: {
      en: 'Hidden archive & developer notes',
      vi: 'Kho lưu trữ ẩn & ghi chú',
    },
    tooltip: { en: '> read volume [?]', vi: '> mở tập ẩn [?]' },
  },
  compute_node: {
    id: 'compute_node',
    workspace: 'vehicle_vision',
    icon: 'car',
    anchor: [.235, 1.16, -1.99],
    name: { en: 'Vehicle Vision', vi: 'Thị giác xe' },
    description: { en: '3D perception study on the Mac mini', vi: 'Khảo sát nhận diện 3D trên Mac mini' },
    tooltip: { en: '> inspect model', vi: '> khảo sát mô hình' },
  },
  speakers: {
    id: 'speakers',
    workspace: 'music_player',
    icon: 'speaker',
    anchor: [-.002, 1.31, -2.47],
    name: { en: 'Speakers', vi: 'Loa bàn' },
    description: {
      en: 'Ambient & local audio player',
      vi: 'Trình phát nhạc ambient & local',
    },
    tooltip: { en: '> play audio', vi: '> phát nhạc' },
  },
  clock: {
    id: 'clock',
    workspace: 'clock_panel',
    icon: 'clock',
    anchor: [-.026, 1.17, -1.719],
    name: { en: 'Flip Clock', vi: 'Đồng hồ bàn' },
    description: {
      en: 'Live local time & timezone',
      vi: 'Giờ thực tế & múi giờ thiết bị',
    },
    tooltip: { en: '> inspect clock', vi: '> xem đồng hồ' },
  },
  lighting_lamp: {
    id: 'lighting_lamp',
    workspace: 'lighting_panel',
    icon: 'lamp',
    anchor: [-3.17, 1.54, .27],
    name: { en: 'Desk Lamp', vi: 'Đèn bàn' },
    description: {
      en: 'Desk lights and time of day',
      vi: 'Đèn bàn và thời điểm trong ngày',
    },
    tooltip: { en: '> adjust lighting', vi: '> chỉnh ánh sáng' },
  },
  lighting_bar: {
    id: 'lighting_bar',
    workspace: 'lighting_panel',
    icon: 'lightbar',
    anchor: [-1.02, 2.08, -2.13],
    name: { en: 'Light Bar', vi: 'Đèn thanh' },
    description: {
      en: 'Warm overhead task lighting',
      vi: 'Ánh sáng bàn làm việc dịu mắt',
    },
    tooltip: { en: '> adjust light bar', vi: '> chỉnh đèn màn hình' },
  },
  notebook: {
    id: 'notebook',
    workspace: 'changelog',
    icon: 'notebook',
    anchor: [-2.866, 1.055, .27],
    name: { en: 'Notebook', vi: 'Sổ tay' },
    description: {
      en: 'Project changelog & roadmap',
      vi: 'Nhật ký thay đổi & lộ trình',
    },
    tooltip: { en: '> open changelog', vi: '> mở changelog' },
  },
  coffee: {
    id: 'coffee',
    workspace: 'coffee_break',
    icon: 'coffee',
    anchor: [1.026, .77, .383],
    name: { en: 'Coffee', vi: 'Cà phê' },
    description: {
      en: 'Take a pause & calm ambient motion',
      vi: 'Nghỉ ngơi & tạm dừng chuyển động nhẹ',
    },
    tooltip: { en: '> coffee break.', vi: '> coffee break.' },
  },
}

export const INTERACTIVE_LIST: readonly InteractiveMeta[] = Object.values(INTERACTIVE_REGISTRY)

export type DockItem =
  | {
      key: 'enter_computer'
      kind: 'studio'
      icon: 'monitor'
      label: { en: string; vi: string }
      workspace: 'vision_workspace'
    }
  | {
      key: 'inspect_monitor'
      kind: 'focus'
      icon: 'focus'
      label: { en: string; vi: string }
    }
  | {
      key: InteractiveId
      kind: 'object'
      objectId: InteractiveId
      workspace: WorkspaceId
      icon: InteractiveIconName
      label: { en: string; vi: string }
    }

const DOCK_OBJECT_ORDER: readonly InteractiveId[] = [
  'macbook',
  'bookshelf',
  'compute_node',
  'speakers',
  'clock',
  'lighting_lamp',
  'lighting_bar',
  'notebook',
  'coffee',
  'hidden_archive',
]

export function buildMobileDockItems(): DockItem[] {
  const orderedIds = [
    ...DOCK_OBJECT_ORDER.filter(id => id in INTERACTIVE_REGISTRY),
    ...INTERACTIVE_LIST.map(m => m.id).filter(
      id => id !== 'main_computer' && !DOCK_OBJECT_ORDER.includes(id),
    ),
  ]

  return [
    {
      key: 'enter_computer',
      kind: 'studio',
      icon: 'monitor',
      label: { en: 'Enter Computer', vi: 'Enter Computer' },
      workspace: 'vision_workspace',
    },
    {
      key: 'inspect_monitor',
      kind: 'focus',
      icon: 'focus',
      label: { en: 'Inspect Monitor', vi: 'Soi màn hình' },
    },
    ...orderedIds.map(id => {
      const meta = INTERACTIVE_REGISTRY[id]
      return {
        key: id,
        kind: 'object' as const,
        objectId: id,
        workspace: meta.workspace,
        icon: meta.icon,
        label: meta.name,
      }
    }),
  ]
}
