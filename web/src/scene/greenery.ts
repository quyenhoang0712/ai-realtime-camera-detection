import { seeded } from './artwork'
import * as T from 'three'
import { Interior, placement } from './interior'
import type { V3 } from './geometry'

export function tree(scene: Interior, at: V3, scale: number, seed: number) {
  const base = placement(at).scale(new T.Vector3(scale, scale, scale))
  const rand = seeded(seed)
  const pot = new T.LatheGeometry(
    [
      [0.16, 0],
      [0.2, 0.014],
      [0.256, 0.09],
      [0.29, 0.32],
      [0.278, 0.41],
      [0.254, 0.43],
      [0.235, 0.407],
      [0.23, 0.34],
    ].map(([x, y]) => new T.Vector2(x, y)),
    32,
  )
  const porcelain = new T.MeshStandardMaterial({ color: '#c9bca4', roughness: 0.83, side: T.DoubleSide })
  scene.mesh(pot, porcelain, [0, 0, 0], base)
  scene.part('cylinder', 'matte', '#514538', [0, 0.38, 0], [0.473, 0.019, 0.473], undefined, base)
  const greens = ['#607054', '#849267', '#57694d', '#737f54', '#929568', '#4b6049']
  const trunk: V3[] = [
    [0, 0.37, 0],
    [0.032, 0.75, 0.02],
    [-0.055, 1.11, 0.01],
    [0.02, 1.49, -0.015],
    [-0.07, 1.88, -0.025],
  ]
  for (let i = 0; i < trunk.length - 1; i++) scene.rod(trunk[i], trunk[i + 1], 0.047 - i * 0.009, '#77634c', base, 'wood')
  for (let j = 0; j < 13; j++) {
    const a = j * 2.39996 + rand() * 0.35,
      level = 0.76 + j * 0.079
    const reach = 0.32 + rand() * 0.22 - Math.max(0, j - 8) * 0.052
    const dx = Math.sin(a),
      dz = Math.cos(a)
    const fork: V3 = [dx * reach * 0.49, level + 0.12, dz * reach * 0.49]
    const tip: V3 = [dx * reach, level + 0.24 + rand() * 0.17, dz * reach]
    scene.rod([-0.009, level, 0], fork, 0.02, '#7a6b4d', base, 'wood')
    scene.rod(fork, tip, 0.013, '#7f7656', base, 'wood')
    for (let k = 0; k < 13; k++) {
      const t = k / 13
      const ax = fork[0] + (tip[0] - fork[0]) * t,
        az = fork[2] + (tip[2] - fork[2]) * t
      const y = fork[1] + (tip[1] - fork[1]) * t
      const yaw = a + (k % 2 ? 1 : -1) * (0.45 + rand() * 0.95)
      const len = 0.15 + rand() * 0.13
      scene.part(
        'leaf',
        'foliage',
        greens[Math.floor(rand() * greens.length)],
        [ax, y, az],
        [len * 0.6, len, len],
        [-0.12 - rand() * 0.57, yaw, rand() * 0.54 - 0.27],
        base,
      )
    }
  }
}
