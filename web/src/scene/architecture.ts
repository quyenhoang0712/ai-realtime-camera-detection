import * as T from 'three'
import { floorboards, shadowMap, texture } from './artwork'
import { picture, type V3 } from './geometry'
import { Interior, brass, halfPi, iron, oak, placement, walnut } from './interior'
import { paintView } from './sideWindow'
import type { Daypart } from './lighting'

const width = 7.8,
  depth = 6.0,
  height = 3.55

function plate(scene: Interior, at: V3, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const map = texture(512, 96, draw)
  const mesh = picture(scene.root, [w, h], at, [0, 0, 0], new T.MeshStandardMaterial({ map, roughness: 0.67 }))
  mesh.raycast = () => {}
}

function windowWall(scene: Interior) {
  const x = -3.81,
    z = -1.055,
    cy = 2.24,
    w = 2.78,
    h = 1.52
  const plaster = '#e5dccb'
  const edge = (za: number, zb: number, bottom: number, top: number) =>
    scene.part('block', 'matte', plaster, [x, (bottom + top) / 2, (za + zb) / 2], [0.17, top - bottom, zb - za])
  edge(-3, z - w / 2, 0, height)
  edge(z + w / 2, 3, 0, height)
  edge(z - w / 2, z + w / 2, 0, cy - h / 2)
  edge(z - w / 2, z + w / 2, cy + h / 2, height)

  const view = texture(600, 400, (ctx) => paintView(ctx, 'day'))
  const ctx = (view.image as HTMLCanvasElement).getContext('2d')!
  picture(scene.root, [w, h], [x - 0.048, cy, z], [0, halfPi, 0], new T.MeshBasicMaterial({ map: view, toneMapped: false }))
  const trim = (y: number, zz: number, sy: number, sz: number, thick: number, color: string) =>
    scene.part('board', 'wood', color, [-3.72, y, zz], [thick, sy, sz])
  for (const side of [-1, 1]) {
    trim(cy, z + (side * w) / 2, h + 0.09, 0.065, 0.16, oak)
    trim(cy + (side * h) / 2, z, 0.067, w + 0.1, 0.16, oak)
  }
  trim(cy - h / 2 - 0.04, z, 0.078, w + 0.2, 0.35, oak)
  for (const off of [-w / 6, w / 6]) trim(cy, z + off, h, 0.032, 0.07, '#8e795e')
  trim(cy - 0.18, z, 0.03, w, 0.06, '#8e795e')
  // Folded linen Roman blind and its timber headrail sit inside the reveal.
  for (let i = 0; i < 4; i++) {
    scene.part(
      'pillow',
      'fabric',
      ['#c7bda6', '#dfd2b9', '#eae0ca', '#d5c7af'][i],
      [-3.68 + i * 0.009, cy + h / 2 - 0.035 - i * 0.072, z],
      [0.064, 0.12, w - 0.05],
    )
  }
  trim(cy + h / 2 + 0.035, z, 0.08, w + 0.16, 0.21, walnut)
  return (part: Daypart) => {
    paintView(ctx, part)
    view.needsUpdate = true
  }
}

function partition(scene: Interior, at: V3, yaw: number, span: number, glass: T.Material) {
  const local = placement(at, yaw)
  const h = 2.76
  for (const x of [-span / 2, span / 2]) {
    scene.part('board', 'metal', iron, [x, h / 2, 0], [0.033, h, 0.047], undefined, local)
  }
  for (const y of [0.075, h]) scene.part('board', 'metal', iron, [0, y, 0], [span + 0.03, 0.035, 0.047], undefined, local)
  const pane = scene.mesh(new T.PlaneGeometry(span - 0.038, h - 0.105), glass, [0, h / 2 + 0.035, 0], local)
  pane.castShadow = pane.receiveShadow = false
}

export function architecture(scene: Interior) {
  scene.part('board', 'wood', '#392d26', [0, -0.27, 0], [7.91, 0.245, 6.12])
  scene.part('board', 'metal', '#9c7d52', [0, -0.157, 0], [7.92, 0.023, 6.14])
  scene.part('board', 'wood', '#8b6749', [0, -0.074, 0], [7.96, 0.15, 6.18])
  const floor = picture(
    scene.root,
    [width, depth],
    [0, 0.006, 0],
    [-halfPi, 0, 0],
    new T.MeshStandardMaterial({ map: floorboards(23), color: '#eadfcb', roughness: 0.82 }),
  )
  floor.raycast = () => {}
  scene.part('board', 'matte', '#ede5d6', [0, height / 2, -2.91], [width, height, 0.18])
  const updateWindow = windowWall(scene)
  scene.part('board', 'wood', '#9c7956', [0, height + 0.025, -2.91], [width + 0.055, 0.065, 0.225])
  scene.part('board', 'wood', '#9c7956', [-3.81, height + 0.025, 0.01], [0.215, 0.065, 6.05])
  scene.part('board', 'wood', '#b89c7c', [3.855, height / 2, -2.91], [0.09, height, 0.21])
  scene.part('board', 'wood', '#b89c7c', [-3.81, height / 2, 2.976], [0.2, height, 0.059])
  scene.part('board', 'wood', '#b8a184', [-3.704, 0.092, 0.05], [0.066, 0.17, 5.87])
  scene.part('board', 'wood', '#b8a184', [0, 0.092, -2.791], [7.45, 0.17, 0.067])

  // Alternate timber battens and linen acoustic panels in one recessed joinery frame.
  scene.part('board', 'wood', '#6a5140', [-1.44, 1.96, -2.765], [4.12, 2.17, 0.094])
  for (let i = 0; i < 17; i++) {
    scene.part('board', 'wood', i % 3 === 0 ? '#886d55' : '#ac8f71', [-3.444 + i * 0.077, 1.96, -2.686], [0.045, 2.13, 0.06])
  }
  for (let i = 0; i < 3; i++) {
    scene.part('board', 'fabric', '#c8bda6', [-1.72 + i * 0.929, 1.96, -2.683], [0.915, 2.11, 0.079])
  }

  const doorX = 2.92
  scene.part('board', 'wood', '#684d36', [doorX, 1.32, -2.744], [1.14, 2.62, 0.105])
  scene.part('board', 'wood', '#a07b57', [doorX, 1.29, -2.667], [2.5, 1.025, 0.048], [0, 0, halfPi])
  for (const sign of [-1, 1]) scene.part('board', 'wood', walnut, [doorX + sign * 0.553, 1.32, -2.656], [0.062, 2.64, 0.079])
  scene.part('board', 'wood', walnut, [doorX, 2.625, -2.656], [1.16, 0.064, 0.08])
  scene.part('board', 'metal', iron, [doorX - 0.33, 1.066, -2.626], [0.075, 0.216, 0.026])
  scene.part('board', 'metal', brass, [doorX - 0.265, 1.096, -2.589], [0.177, 0.027, 0.048])
  scene.part('board', 'wood', '#6b513d', [doorX + 0.208, 1.89, -2.63], [0.229, 0.956, 0.023])
  scene.part('board', 'matte', '#bec0ad', [doorX + 0.208, 1.89, -2.61], [0.174, 0.896, 0.015])
  for (let i = 0; i < 6; i++) scene.part('block', 'matte', '#e0d9c0', [doorX + 0.133 + i * 0.029, 1.89, -2.597], [0.008, 0.891, 0.009])
  plate(scene, [doorX - 0.165, 1.78, -2.629], 0.366, 0.077, (ctx) => {
    ctx.fillStyle = '#48453c'
    ctx.fillRect(0, 0, 512, 96)
    ctx.fillStyle = '#eee2c6'
    ctx.font = '500 49px monospace'
    ctx.textAlign = 'center'
    ctx.fillText('STUDIO 01', 256, 66)
  })

  const glass = new T.MeshPhongMaterial({
    color: '#b7ccc5',
    transparent: true,
    opacity: 0.105,
    depthWrite: false,
    shininess: 48,
    specular: '#a5aea7',
    side: T.DoubleSide,
    forceSinglePass: true,
  })
  partition(scene, [-3.25, 0.018, 2.93], 0, 1.13, glass)
  partition(scene, [3.83, 0.018, -2.05], halfPi, 1.51, glass)
  plate(scene, [-2.12, -0.243, 3.066], 1.46, 0.148, (ctx) => {
    ctx.fillStyle = '#443b2e'
    ctx.fillRect(0, 0, 512, 96)
    ctx.strokeStyle = '#a18a63'
    ctx.strokeRect(5, 5, 502, 86)
    ctx.fillStyle = '#edddba'
    ctx.font = '500 38px monospace'
    ctx.textAlign = 'center'
    ctx.fillText('SOFTLAB  /  NODE 01', 256, 61)
  })
  return updateWindow
}

export function shadows(scene: Interior) {
  const texture = shadowMap()
  const mat = new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0.84 })
  const ground = (at: V3, w: number, d: number) => {
    const p = picture(scene.root, [w, d], at, [-halfPi, 0, 0], mat)
    p.raycast = () => {}
  }
  ground([-0.9, 0.01, -0.53], 1.46, 1.31)
  ground([-1.36, 0.011, -1.9], 4.65, 2.08)
  ground([1.92, 0.033, -0.36], 1.63, 1.46)
  ground([1.76, 0.034, 1.08], 1.22, 1.0)
  ground([3.23, 0.012, -0.66], 1.05, 0.92)
  ground([0.9, 0.033, 0.32], 0.91, 0.89)
  ground([0.26, -0.405, 0.29], 10.4, 8.4)
}
