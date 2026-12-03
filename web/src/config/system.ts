import type { WorkspaceId } from '../rooms/node_01/vision/interactions'
import type { RoomId } from '../rooms/registry'

export interface FeatureFlags {
  soundEnabledByDefault: boolean
  spatialReconstruction: boolean
  handTracking: boolean
  vehicleInspector: boolean
  cvLibrary: boolean
  /** Reserved for future authenticated /admin console integration. */
  adminControlCenter: boolean
  /** Reserved for future server-backed AI terminal assistant. */
  aiTerminalAssistant: boolean
}

export interface SystemConfig {
  appName: string
  osName: string
  version: string
  versionLabel: string
  environmentName: string
  kernelStack: readonly string[]
  sessionUser: string
  sessionHost: string
  author: string
  creditText: string
  routes: {
    root: string
    admin: string
    apiBase: string
  }
  features: FeatureFlags
}

export const SYSTEM_CONFIG: SystemConfig = {
  appName: 'softlab',
  osName: 'softlab-os',
  version: '1.0.0',
  versionLabel: 'softlab 1.0.0',
  environmentName: 'personal computing environment',
  kernelStack: ['three.js', 'react', 'mediapipe'],
  sessionUser: 'guest',
  sessionHost: 'softlab',
  author: 'casablanca',
  creditText: 'crafted by casablanca.',
  routes: {
    root: '/',
    admin: '/admin',
    apiBase: '/api',
  },
  features: {
    soundEnabledByDefault: false,
    spatialReconstruction: true,
    handTracking: true,
    vehicleInspector: true,
    cvLibrary: true,
    adminControlCenter: false,
    aiTerminalAssistant: false,
  },
} as const

export interface ToolRegistryEntry {
  id: WorkspaceId
  roomId: RoomId
  slug: string
  category: 'vision' | 'study' | 'utility' | 'archive'
  featureFlag?: keyof FeatureFlags
  title: { en: string; vi: string }
}

export const TOOL_REGISTRY: readonly ToolRegistryEntry[] = [
  {
    id: 'vision_workspace',
    roomId: 'node_01',
    slug: 'vision_studio',
    category: 'vision',
    featureFlag: 'handTracking',
    title: { en: 'Vision Studio', vi: 'Vision Studio' },
  },
  {
    id: 'cv_library',
    roomId: 'node_01',
    slug: 'cv_library',
    category: 'study',
    featureFlag: 'cvLibrary',
    title: { en: 'Vision Library', vi: 'Thư viện thị giác' },
  },
  {
    id: 'dev_terminal',
    roomId: 'node_01',
    slug: 'dev_terminal',
    category: 'utility',
    title: { en: 'Developer Terminal', vi: 'Developer Terminal' },
  },
  {
    id: 'vehicle_vision',
    roomId: 'node_01',
    slug: 'vehicle_vision',
    category: 'vision',
    featureFlag: 'vehicleInspector',
    title: { en: 'Vehicle Vision', vi: 'Thị giác xe' },
  },
  {
    id: 'porsche_gallery',
    roomId: 'node_01',
    slug: 'porsche_gallery',
    category: 'study',
    title: { en: 'Porsche 911 Study', vi: 'Tư liệu Porsche 911' },
  },
  {
    id: 'music_player',
    roomId: 'node_01',
    slug: 'music_player',
    category: 'utility',
    title: { en: 'Ambient Audio', vi: 'Âm thanh ambient' },
  },
  {
    id: 'clock_panel',
    roomId: 'node_01',
    slug: 'clock_panel',
    category: 'utility',
    title: { en: 'Studio Clock', vi: 'Đồng hồ bàn' },
  },
  {
    id: 'lighting_panel',
    roomId: 'node_01',
    slug: 'lighting_panel',
    category: 'utility',
    title: { en: 'Lighting Controls', vi: 'Điều chỉnh ánh sáng' },
  },
  {
    id: 'changelog',
    roomId: 'node_01',
    slug: 'changelog',
    category: 'study',
    title: { en: 'Project Changelog', vi: 'Nhật ký dự án' },
  },
  {
    id: 'coffee_break',
    roomId: 'node_01',
    slug: 'coffee_break',
    category: 'utility',
    title: { en: 'Coffee Break', vi: 'Khoảng nghỉ' },
  },
  {
    id: 'hidden_archive',
    roomId: 'node_01',
    slug: 'hidden_archive',
    category: 'archive',
    title: { en: 'Unlisted Volume', vi: 'Tập lưu trữ ẩn' },
  },
  {
    id: 'jersey_display',
    roomId: 'node_01',
    slug: 'jersey_display',
    category: 'archive',
    title: { en: 'Jersey Frame', vi: 'Khung áo đấu' },
  },
] as const

export function getSessionIdentity(config: SystemConfig = SYSTEM_CONFIG): string {
  return `${config.sessionUser}@${config.sessionHost}`
}
