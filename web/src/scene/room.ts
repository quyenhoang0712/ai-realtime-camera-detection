import * as T from 'three'
import { architecture, shadows } from './architecture'
import { bookcase } from './library'
import { buildCoffeeMug } from './deskObjects'
import { readingChair, taskChair } from './seating'
import { Interior, brass, halfPi, iron, oak, placement, walnut } from './interior'
import { tree } from './greenery'
import { workstation } from './workstation'
import type { V3 } from './geometry'

export { makeMonitor, monitorPosition, monitorYaw, monitorScale, lampPosition, barPosition } from './workstation'
export const floorLampPosition: V3 = [1.88, 1.86, -1.53]

function lounge(scene: Interior) {
  const rug = placement([1.72, 0.019, 0.3], -0.16)
  scene.part('board', 'fabric', '#b5a084', [0, 0, 0], [2.58, 0.02, 2.89], undefined, rug)
  scene.part('board', 'fabric', '#d1c1a5', [0, 0.01, 0], [2.53, 0.007, 2.84], undefined, rug)
  for (const side of [-1, 1]) {
    for (const inset of [0.1, 0.14]) {
      scene.part('block', 'fabric', '#a68e6e', [side * (1.28 - inset), 0.016, 0], [0.012, 0.003, 2.86 - inset * 2], undefined, rug)
      scene.part('block', 'fabric', '#a68e6e', [0, 0.016, side * (1.43 - inset)], [2.55 - inset * 2, 0.003, 0.012], undefined, rug)
    }
    for (let i = 0; i < 46; i++) {
      scene.part(
        'block',
        'fabric',
        '#cabb9f',
        [-1.2 + i * 0.053, 0.002, side * 1.472],
        [0.015, 0.008, 0.071],
        [0, 0.08 * Math.sin(i), 0],
        rug,
      )
    }
  }
  readingChair(scene)
  const table = placement([0.89, 0.025, 0.31])
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.3
    scene.rod(
      [Math.sin(a) * 0.24, 0.01, Math.cos(a) * 0.24],
      [Math.sin(a) * 0.17, 0.499, Math.cos(a) * 0.17],
      0.059,
      walnut,
      table,
      'wood',
    )
  }
  scene.part('cylinder', 'wood', walnut, [0, 0.52, 0], [0.72, 0.067, 0.72], undefined, table)
  scene.part('cylinder', 'wood', oak, [0, 0.55, 0], [0.7, 0.023, 0.7], undefined, table)
  scene.part('board', 'matte', '#657160', [-0.082, 0.58, -0.05], [0.21, 0.031, 0.268], [0, -0.22, 0], table, 'bookshelf')
  const { cupGroup, steamGroup } = buildCoffeeMug([1.026, 0.588, 0.383], -0.35)
  scene.root.add(cupGroup)

  // A ribbed paper lantern on a weighted brass-and-charcoal standard.
  const [lx, ly, lz] = floorLampPosition
  scene.part('cylinder', 'metal', iron, [lx, 0.055, lz], [0.383, 0.074, 0.383])
  scene.part('cylinder', 'metal', brass, [lx, 0.091, lz], [0.251, 0.025, 0.251])
  scene.rod([lx, 0.093, lz], [lx, ly, lz], 0.029, iron)
  const profile: T.Vector2[] = []
  for (let i = 0; i <= 80; i++) {
    const t = i / 80
    const r = 0.142 + 0.166 * Math.sin(Math.PI * t) ** 0.76 + 0.006 * Math.cos(t * Math.PI * 24)
    profile.push(new T.Vector2(r, (t - 0.5) * 0.512))
  }
  const lantern = new T.MeshStandardMaterial({
    color: '#f3e3c5',
    emissive: '#ffcf88',
    emissiveIntensity: 0.3,
    roughness: 0.93,
    side: T.DoubleSide,
  })
  const shade = scene.mesh(new T.LatheGeometry(profile, 36), lantern, [lx, ly, lz])
  for (const side of [-1, 1]) scene.part('cylinder', 'wood', walnut, [lx, ly + side * 0.253, lz], [0.304, 0.022, 0.304])
  // Lighting controls can be reached from either physical lamp.
  shade.userData.interactiveId = 'lighting_lamp'
  shade.raycast = T.Mesh.prototype.raycast
  tree(scene, [3.23, 0.01, -0.66], 1.1, 21)
  return { lantern, steamGroup }
}

export function makeRoom() {
  const scene = new Interior()
  const updateWindow = architecture(scene)
  bookcase(scene, placement([-3.48, 0, 1.73], halfPi), 2.25, 2, 40, true)
  bookcase(scene, placement([1.44, 0, -2.54]), 1.28, 1, 26, false)
  taskChair(scene)
  const equipment = workstation(scene)
  const reading = lounge(scene)
  // A small ceramic planter sits on the free return, under the window.
  tree(scene, [-3.44, 0.99, -1.84], 0.32, 87)
  shadows(scene)
  return { ...scene.finish(), ...equipment, ...reading, updateWindow }
}
