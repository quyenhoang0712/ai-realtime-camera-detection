import type { V3 } from './geometry'

export const deskHeight = 0.99
export const monitorPosition: V3 = [-0.83, 1.66, -2.46]
export const monitorScale = 0.75
export const monitorYaw = 0
export const secondaryYaw = 20 * Math.PI / 180
const halfScreen = 1.71 * monitorScale / 2
export const secondaryPosition: V3 = [
  monitorPosition[0] - halfScreen * (1 + Math.cos(secondaryYaw)) - 0.038,
  monitorPosition[1],
  monitorPosition[2] + halfScreen * Math.sin(secondaryYaw),
]
export const chairPosition: V3 = [monitorPosition[0], 0.0025, -0.94]
export const lampPosition: V3 = [-3.47, deskHeight, 0.12]
export const notebookPosition: V3 = [-2.96, deskHeight, -0.05]
export const coffeePosition: V3 = [-1.73, deskHeight, -1.84]
export const miniPosition: V3 = [0.45, deskHeight, -2.22]
export const clockPosition: V3 = [-0.37, deskHeight, -2.39]
export const laptopFoot: V3 = [-3.11, deskHeight, -1.09]
export const laptopRise = 0.14
export const laptopYaw = 1.00
export const speakerLeft: V3 = [-2.98, deskHeight, -2.17]
export const speakerRight: V3 = [0.045, deskHeight, -2.40]
export const barPosition: V3 = [monitorPosition[0], monitorPosition[1] + 0.511 * monitorScale, monitorPosition[2] + 0.057 * monitorScale]

export function offset([x, y, z]: V3, dx: number, dy: number, dz: number): V3 {
  return [x + dx, y + dy, z + dz]
}
