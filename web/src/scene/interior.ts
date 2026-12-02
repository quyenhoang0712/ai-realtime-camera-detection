import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { seeded, texture } from './artwork'
import type { V3 } from './geometry'
import type { InteractiveId } from '../rooms/node_01/vision/interactions'

export const walnut = '#674b3a'
export const oak = '#ad9073'
export const iron = '#393933'
export const ivory = '#e8ddc9'
export const brass = '#ae9164'
export const halfPi = Math.PI / 2

function timber() {
  return texture(512, 192, (ctx, w, h) => {
    const next = seeded(2308)
    ctx.fillStyle = '#f4eddf'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 520; i++) {
      const y = next() * h,
        bend = Math.sin(y / 20) * 4,
        x = next() * 650 - 150
      ctx.strokeStyle = next() < 0.65 ? 'rgba(77,50,32,.16)' : 'rgba(255,254,241,.55)'
      ctx.lineWidth = 0.25 + next() * 1.25
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.bezierCurveTo(x + 52, y + bend, x + 88, y - bend, x + 140 + next() * 230, y + bend * 0.3)
      ctx.stroke()
    }
  })
}

function weave() {
  const map = texture(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#eee9dc'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < w; i += 4) {
      ctx.fillStyle = 'rgba(85,68,52,.15)'
      ctx.fillRect(i, 0, 1, h)
      ctx.fillStyle = 'rgba(255,255,255,.8)'
      ctx.fillRect(0, i, w, 1)
    }
  })
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(4, 4)
  return map
}

function cushion() {
  const geometry = new T.SphereGeometry(0.5, 32, 20)
  const p = geometry.attributes.position
  const round = (v: number) => Math.sign(v) * Math.abs(2 * v) ** 0.57 * 0.5
  for (let i = 0; i < p.count; i++) p.setXYZ(i, round(p.getX(i)), round(p.getY(i)), round(p.getZ(i)))
  geometry.computeVertexNormals()
  return geometry
}

function leaf() {
  const g = new T.BufferGeometry()
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [0, 0, 0, -0.43, 0.03, 0.27, 0, 0.12, 0.49, 0.43, 0.03, 0.27, -0.48, 0, 0.58, 0.48, 0, 0.58, 0, -0.09, 1],
      3,
    ),
  )
  g.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 5, 3, 4, 6, 2, 2, 6, 5])
  g.computeVertexNormals()
  return g
}

export function placement(at: V3, yaw = 0) {
  return new T.Matrix4().makeRotationY(yaw).setPosition(...at)
}

type Part = 'board' | 'block' | 'cylinder' | 'ball' | 'pillow' | 'leaf'
type Finish = 'niche' | 'wood' | 'matte' | 'metal' | 'fabric' | 'foliage' | 'glow'
type Instance = { matrix: T.Matrix4; color: T.Color }

// Furniture is authored in its local axes. Static pieces from different items
// share one instanced draw per geometry, finish and picking target.
export class Interior {
  readonly root = new T.Group()
  private shapes = {
    board: new RoundedBoxGeometry(1, 1, 1, 1, 0.018),
    block: new T.BoxGeometry(1, 1, 1),
    cylinder: new T.CylinderGeometry(0.5, 0.5, 1, 24),
    ball: new T.SphereGeometry(0.5, 16, 10),
    pillow: cushion(),
    leaf: leaf(),
  }
  private finishes = {
    wood: new T.MeshStandardMaterial({ map: timber(), roughness: 0.67 }),
    matte: new T.MeshStandardMaterial({ roughness: 0.85 }),
    metal: new T.MeshStandardMaterial({ roughness: 0.46, metalness: 0.32 }),
    fabric: new T.MeshStandardMaterial({ map: weave(), roughness: 0.98 }),
    foliage: new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.75 }),
    niche: new T.MeshStandardMaterial({
      color: '#997658',
      roughness: 0.84,
      emissive: '#f7bb79',
      emissiveMap: texture(8, 64, (ctx, w, h) => {
        const wash = ctx.createLinearGradient(0, 0, 0, h)
        wash.addColorStop(0, '#ffdeb0')
        wash.addColorStop(0.3, '#a38a72')
        wash.addColorStop(1, '#2e2823')
        ctx.fillStyle = wash
        ctx.fillRect(0, 0, w, h)
      }),
    }),
    glow: new T.MeshStandardMaterial({ emissive: '#ffe1a5', emissiveIntensity: 0.5 }),
  }
  private batches = new Map<string, { shape: Part; finish: Finish; id?: InteractiveId; pieces: Instance[] }>()

  part(
    shape: Part,
    finish: Finish,
    color: string,
    at: V3,
    size: V3,
    rotation: V3 = [0, 0, 0],
    parent?: T.Matrix4,
    id?: InteractiveId,
  ) {
    const key = [shape, finish, id].join('/')
    let batch = this.batches.get(key)
    if (!batch) {
      batch = { shape, finish, id, pieces: [] }
      this.batches.set(key, batch)
    }
    const matrix = new T.Matrix4().compose(
      new T.Vector3(...at),
      new T.Quaternion().setFromEuler(new T.Euler(...rotation)),
      new T.Vector3(...size),
    )
    if (parent) matrix.premultiply(parent)
    batch.pieces.push({ matrix, color: new T.Color(color) })
  }

  rod(a: V3, b: V3, diameter: number, color: string, parent?: T.Matrix4, finish: Finish = 'metal') {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b)
    const delta = end.clone().sub(start)
    const rotation = new T.Euler().setFromQuaternion(
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), delta.clone().normalize()),
    )
    this.part(
      'cylinder',
      finish,
      color,
      start.lerp(end, 0.5).toArray(),
      [diameter, delta.length(), diameter],
      [rotation.x, rotation.y, rotation.z],
      parent,
    )
  }

  finish() {
    for (const { shape, finish, id, pieces } of this.batches.values()) {
      const mesh = new T.InstancedMesh(this.shapes[shape], this.finishes[finish], pieces.length)
      pieces.forEach(({ matrix, color }, index) => {
        mesh.setMatrixAt(index, matrix)
        mesh.setColorAt(index, color)
      })
      mesh.castShadow = finish !== 'glow'
      mesh.receiveShadow = true
      if (id) mesh.userData.interactiveId = id
      else mesh.raycast = () => {}
      this.root.add(mesh)
    }
    this.batches.clear()
    return { room: this.root, cabinetLighting: this.finishes.glow, shelfWash: this.finishes.niche }
  }

  mesh(geometry: T.BufferGeometry, material: T.Material, at: V3, parent?: T.Matrix4) {
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(...at)
    if (parent) mesh.applyMatrix4(parent)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.raycast = () => {}
    this.root.add(mesh)
    return mesh
  }

  get cloth() {
    return this.finishes.fabric
  }
}
