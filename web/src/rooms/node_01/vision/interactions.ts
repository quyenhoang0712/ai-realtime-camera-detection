export type V3 = [number, number, number]

export type InteractiveId =
  | 'main_computer'
  | 'macbook'
  | 'bookshelf'
  | 'hidden_archive'
  | 'porsche_gallery'
  | 'porsche_model'
  | 'bruno_jersey'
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

export interface InteractiveMeta {
  id: InteractiveId
  workspace: WorkspaceId
  anchor: V3
  name: { en: string; vi: string }
  description: { en: string; vi: string }
  tooltip: { en: string; vi: string }
}

export const INTERACTIVE_REGISTRY: Record<InteractiveId, InteractiveMeta> = {
  main_computer: {
    id: 'main_computer',
    workspace: 'vision_workspace',
    anchor: [0.19, 2.58, -1.30],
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
    anchor: [1.74, 1.66, -0.94],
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
    anchor: [-2.30, 2.86, -1.36],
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
    anchor: [-2.26, 2.86, -1.10],
    name: { en: 'Unlisted Volume', vi: 'Cuốn sách ẩn' },
    description: {
      en: 'Hidden archive & developer notes',
      vi: 'Kho lưu trữ ẩn & ghi chú',
    },
    tooltip: { en: '> read volume [?]', vi: '> mở tập ẩn [?]' },
  },
  porsche_gallery: {
    id: 'porsche_gallery',
    workspace: 'porsche_gallery',
    anchor: [2.00, 2.86, -2.14],
    name: { en: 'Porsche 911 Frames', vi: 'Khung ảnh Porsche 911' },
    description: {
      en: 'Vintage neutral automotive prints',
      vi: 'Bộ ảnh Porsche 911 tông cổ điển',
    },
    tooltip: { en: '> view gallery', vi: '> xem bộ ảnh' },
  },
  porsche_model: {
    id: 'porsche_model',
    workspace: 'vehicle_vision',
    anchor: [2.04, 1.94, -2.05],
    name: { en: '911 GT3 RS Model', vi: 'Mô hình 911 GT3 RS' },
    description: {
      en: '3D vehicle perception inspector',
      vi: 'Trình quan sát nhận diện xe 3D',
    },
    tooltip: { en: '> inspect vehicle', vi: '> soi mô hình xe' },
  },
  bruno_jersey: {
    id: 'bruno_jersey',
    workspace: 'jersey_display',
    anchor: [0.19, 3.22, -2.14],
    name: { en: 'MU #8 · Bruno Fernandes', vi: 'Áo MU #8 · Bruno Fernandes' },
    description: {
      en: 'Framed Manchester United home kit',
      vi: 'Khung áo đấu Manchester United số 8',
    },
    tooltip: { en: '> inspect jersey', vi: '> xem khung áo MU' },
  },
  speakers: {
    id: 'speakers',
    workspace: 'music_player',
    anchor: [-0.86, 1.62, -1.44],
    name: { en: 'Studio Monitors', vi: 'Loa phòng thu' },
    description: {
      en: 'Ambient & local audio player',
      vi: 'Trình phát nhạc ambient & local',
    },
    tooltip: { en: '> play audio', vi: '> phát nhạc' },
  },
  clock: {
    id: 'clock',
    workspace: 'clock_panel',
    anchor: [-0.54, 1.46, -1.16],
    name: { en: 'Desk Flip Clock', vi: 'Đồng hồ bàn' },
    description: {
      en: 'Live local time & timezone',
      vi: 'Giờ thực tế & múi giờ thiết bị',
    },
    tooltip: { en: '> inspect clock', vi: '> xem đồng hồ' },
  },
  lighting_lamp: {
    id: 'lighting_lamp',
    workspace: 'lighting_panel',
    anchor: [-1.78, 1.88, -1.62],
    name: { en: 'Desk Lamp', vi: 'Đèn bàn' },
    description: {
      en: 'Warm lighting & Day/Night presets',
      vi: 'Điều chỉnh ánh sáng & chế độ Ngày/Đêm',
    },
    tooltip: { en: '> adjust lighting', vi: '> chỉnh ánh sáng' },
  },
  lighting_bar: {
    id: 'lighting_bar',
    workspace: 'lighting_panel',
    anchor: [0.19, 2.68, -1.28],
    name: { en: 'Monitor Light Bar', vi: 'Đèn thanh màn hình' },
    description: {
      en: 'Warm overhead task lighting',
      vi: 'Ánh sáng bàn làm việc dịu mắt',
    },
    tooltip: { en: '> adjust light bar', vi: '> chỉnh đèn màn hình' },
  },
  notebook: {
    id: 'notebook',
    workspace: 'changelog',
    anchor: [-1.18, 1.34, -0.58],
    name: { en: 'Field Notebook', vi: 'Sổ tay dự án' },
    description: {
      en: 'Project changelog & roadmap',
      vi: 'Nhật ký thay đổi & lộ trình',
    },
    tooltip: { en: '> open changelog', vi: '> mở changelog' },
  },
  coffee: {
    id: 'coffee',
    workspace: 'coffee_break',
    anchor: [-0.80, 1.48, -0.64],
    name: { en: 'Ceramic Mug', vi: 'Cốc cà phê gốm' },
    description: {
      en: 'Take a pause & calm ambient motion',
      vi: 'Nghỉ ngơi & tạm dừng chuyển động nhẹ',
    },
    tooltip: { en: '> coffee break.', vi: '> coffee break.' },
  },
}

export const INTERACTIVE_LIST: readonly InteractiveMeta[] = Object.values(INTERACTIVE_REGISTRY)
