export const lightingModes = ['auto', 'morning', 'day', 'sunset', 'night'] as const
export type LightingMode = typeof lightingModes[number]
export type Daypart = Exclude<LightingMode, 'auto'>

export function localDaypart(date: Date): Daypart {
  const hour = date.getHours()
  if (hour < 6 || hour >= 19) return 'night'
  if (hour < 10) return 'morning'
  if (hour < 17) return 'day'
  return 'sunset'
}

// Directions are relative to the open sides of the existing miniature.
interface RoomLight {
  sky: string
  ground: string
  ambient: number
  sun: string
  sunPower: number
  direction: [number, number, number]
  fill: string
  fillPower: number
  shadowStrength: number
  shadowRadius: number
  exposure: number
  shelf: number
  ceiling: number
  lamp: number
  bar: number
  monitor: number
  laptop: number
}

export const roomLight: Record<Daypart, RoomLight> = {
  morning: {
    sky: '#fff0d8', ground: '#a48c72', ambient: 1.45,
    sun: '#ffdbab', sunPower: 2.15, direction: [5.8, 6, 2.8],
    fill: '#e6ddcd', fillPower: .73, shadowStrength: .54, shadowRadius: 10,
    exposure: 1.04, shelf: .16, ceiling: .54, lamp: 1.18, bar: .85, monitor: .22, laptop: .22,
  },
  day: {
    sky: '#fffaf1', ground: '#a39481', ambient: 1.7,
    sun: '#fff2dd', sunPower: 2.35, direction: [3.8, 8.6, 5.2],
    fill: '#e6e3d9', fillPower: .86, shadowStrength: .58, shadowRadius: 7,
    exposure: 1.04, shelf: .07, ceiling: .42, lamp: .95, bar: .72, monitor: .15, laptop: .14,
  },
  sunset: {
    sky: '#ffdfc6', ground: '#927363', ambient: .9,
    sun: '#ffaf69', sunPower: 2.56, direction: [7.5, 3.1, 2],
    fill: '#c5b4c2', fillPower: .58, shadowStrength: .70, shadowRadius: 12,
    exposure: 1.00, shelf: .32, ceiling: .74, lamp: 1.95, bar: 1.30, monitor: .43, laptop: .46,
  },
  night: {
    sky: '#bccbe4', ground: '#9c8978', ambient: 1.14,
    sun: '#c4d1eb', sunPower: .69, direction: [2.1, 6, 5.8],
    fill: '#c8bed4', fillPower: .32, shadowStrength: .40, shadowRadius: 9,
    exposure: 1.03, shelf: .79, ceiling: .94, lamp: 3.15, bar: 2.16, monitor: .88, laptop: 2.15,
  },
}
