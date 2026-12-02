import * as T from 'three'
import {
  deskGrain,
  wallFinish,
  floorboards,
  shadowMap,
  createClockTexture,
} from '../artwork'
import { porschePoster, brunoJerseyPoster, pegboardFace } from './personalArtwork'
import { Model, picture, type V3 } from '../geometry'
import { buildWindowWall } from '../sideWindow'
import { buildPorscheGT3RS } from '../porscheModel'
import { buildLaptopSetup, buildDeskLamp, buildSpeakers, buildRetroClock, buildCoffeeMug, buildNotebookAndPen } from '../deskObjects'
import type { InteractiveId } from '../../rooms/node_01/vision/interactions'

const halfPi = Math.PI / 2
const deskSurfaceY = 1.225
export const monitorPosition: V3 = [0.19, 2.02, -1.34]
export const monitorYaw = 0

function tagInteractive(group: T.Object3D, id: InteractiveId | 'porsche_model' | 'porsche_gallery' | 'bruno_jersey'): T.Object3D {
  group.userData.interactiveId = id
  group.traverse(child => {
    child.userData.interactiveId = id
  })
  return group
}

function buildShell(m: Model) {
  // Matte espresso plinth, mocha reveal seam, sand slab and natural timber floor.
  m.box([0, -.32, 0], [5.78, .25, 4.98], '#2d251f', .12)
  m.box([0, -.225, 0], [5.80, .068, 5.0], '#8e7457', .03)
  m.box([0, -.105, 0], [5.88, .24, 5.08], '#d2be9f', .11)
  picture(m.group, [5.68, 4.88], [0, .017, 0], [-halfPi, 0, 0], new T.MeshStandardMaterial({ map: floorboards(), roughness: .84 }))

  const wallHeight = 3.72
  m.box([0, wallHeight / 2, -2.36], [5.82, wallHeight, .25], '#efe8da', .075)
  const updateWindow = buildWindowWall(m)
  m.box([.02, .111, -2.202], [5.70, .17, .085], '#e0d3be', .027)
  m.box([-2.61, .111, .02], [.085, .17, 4.85], '#dcd0ba', .027)
  // Beveled top coping catches warm overhead light and finishes the open edges.
  m.box([0, 3.73, -2.36], [5.83, .085, .27], '#e9dfd0', .04)
  m.box([-2.77, 3.73, .01], [.27, .085, 4.91], '#e5dac8', .04)

  picture(m.group, [5.64, 3.59], [.015, 1.86, -2.234], [0, 0, 0], new T.MeshStandardMaterial({ map: wallFinish(false), roughness: .94 }))

  // Subtle Japandi fluted wood wainscoting along the lower left wall.
  m.box([-2.625, .49, .05], [.065, .76, 4.70], '#cbb494', .025)
  for (let i = 0; i < 15; i++) m.box([-2.584, .50, -2.16 + i * .32], [.034, .68, .044], '#d8c3a5', .014)
  m.box([-2.582, .872, .05], [.12, .056, 4.72], '#e2d2ba', .021)
  for (let i = 0; i < 3; i++) m.box([2.13 + i * .11, -.089, 2.5405], [.064, .023, .011], '#7f6752', .005)

  // Woven Japandi cream/mocha floor rug beneath the chair (sits flush over floor).
  m.box([.54, .022, .76], [2.22, .010, 1.92], '#cbb597', .004, [0, -.04, 0], 'soft')
  m.box([.54, .024, .76], [2.04, .009, 1.74], '#e5dac6', .003, [0, -.04, 0], 'soft')
  m.box([.54, .025, .76], [1.94, .008, 1.64], '#dfd2be', .003, [0, -.04, 0], 'soft')
  return updateWindow
}

function buildShelfAndPegboard(): T.Group {
  const container = new T.Group()
  const m = new Model()
  const sx = -2.42
  const sy = 2.40
  const sz = -1.16
  m.box([sx, sy, sz], [.44, .062, 1.66], '#6e5443', .022)
  for (const bz of [-1.66, -.66]) {
    m.box([-2.62, sy - .11, bz], [.04, .21, .048], '#3b2e26', .01, [0, 0, 0], 'metal')
    m.box([-2.48, sy - .05, bz], [.28, .036, .042], '#3b2e26', .01, [0, 0, 0], 'metal')
  }

  const top = sy + .031
  const upright: readonly [number, number, number, string, number][] = [
    [.062, .37, .28, '#efe8da', 0],
    [.054, .32, .26, '#a68a64', .01],
    [.070, .39, .29, '#87947d', -.005],
    [.056, .34, .27, '#594438', .005],
    [.066, .36, .28, '#d8c3a5', 0],
    [.048, .30, .25, '#7a6857', .012],
    [.060, .38, .29, '#c4b094', -.004],
    [.074, .40, .30, '#4a3a30', 0],
    [.052, .33, .27, '#99a38d', .008],
    [.064, .36, .28, '#efe8da', -.005],
    [.056, .31, .26, '#a68a64', .01],
    [.068, .38, .29, '#594438', 0], // Secret pulled-forward volume (separate hit group below)
    [.050, .34, .27, '#d8c3a5', .006],
    [.062, .37, .28, '#87947d', -.004],
    [.058, .32, .26, '#7a6857', .008],
    [.064, .35, .28, '#efe8da', 0],
    [.054, .31, .26, '#a68a64', .01],
    [.066, .37, .29, '#4a3a30', -.003],
  ]

  let cursorZ = -1.94
  let secretEntry: { z: number; thick: number; h: number; depth: number } | null = null
  for (let i = 0; i < upright.length; i++) {
    const [thick, h, depth, color, xShift] = upright[i]
    const z = cursorZ + thick / 2
    if (i === 11) {
      secretEntry = { z, thick, h, depth }
    } else {
      m.box([sx + xShift, top + h / 2, z], [depth, h, thick], color, .008, [0, 0, 0], 'clay')
      m.box([sx + xShift + .01, top + h - .004, z], [depth * .86, .012, thick * .76], '#f5f0e6', .003, [0, 0, 0], 'soft')
    }
    cursorZ += thick + .006
  }

  // Horizontal stack of 5 books filling the right end of the shelf cleanly.
  const stacked: readonly [number, number, number, string][] = [
    [.046, .34, .30, '#d8c3a5'],
    [.040, .31, .28, '#594438'],
    [.044, .32, .29, '#87947d'],
    [.036, .28, .26, '#efe8da'],
    [.038, .26, .25, '#a68a64'],
  ]
  let stackY = top
  for (const [thick, spanZ, depth, color] of stacked) {
    m.box([sx + .01, stackY + thick / 2, -.55], [depth, thick, spanZ], color, .009, [0, 0, 0], 'clay')
    m.box([sx + depth * .42, stackY + thick / 2, -.55], [.016, thick * .76, spanZ * .90], '#f5f0e6', .003, [0, 0, 0], 'soft')
    stackY += thick + .002
  }

  // Compact warm walnut pegboard below the left wall shelf with headphones & braided cables.
  const px = -2.61
  const py = 1.69
  const pz = -1.04
  m.box([px, py, pz], [.032, .68, 1.14], '#a88c6b', .012)
  picture(
    m.group,
    [1.10, .64],
    [px + .018, py, pz],
    [0, halfPi, 0],
    new T.MeshStandardMaterial({ map: pegboardFace(), roughness: .88 }),
  )
  // Wooden pegs
  for (const [pgY, pgZ] of [[1.86, -1.36], [1.86, -.74], [1.52, -.88]] as const) {
    m.cylinder([px + .046, pgY, pgZ], .014, .016, .06, '#7a5d47', 'clay', [0, 0, halfPi])
  }
  // Matte headphones hanging cleanly from top-left peg
  m.box([px + .052, 1.85, -1.36], [.042, .024, .18], '#3b3029', .01, [0, 0, 0], 'soft')
  for (const earZ of [-1.45, -1.27]) {
    m.rod([px + .052, 1.85, earZ], [px + .052, 1.66, earZ + (earZ < -1.36 ? -.012 : .012)], .010, '#78685a', 'metal')
    m.cylinder([px + .054, 1.63, earZ + (earZ < -1.36 ? -.015 : .015)], .066, .066, .048, '#2b231e', 'soft', [0, 0, halfPi])
    m.cylinder([px + .040, 1.63, earZ + (earZ < -1.36 ? -.015 : .015)], .054, .054, .022, '#a68a64', 'clay', [0, 0, halfPi])
  }
  // Coiled USB cable & calibration tool hanging on right peg
  m.cylinder([px + .048, 1.73, -.74], .072, .072, .018, '#3b3029', 'soft', [0, 0, halfPi])
  m.cylinder([px + .048, 1.73, -.74], .048, .048, .020, '#d8c3a5', 'clay', [0, 0, halfPi])
  m.box([px + .042, 1.50, -.88], [.024, .14, .08], '#87947d', .006)

  const shelfGroup = m.finish()
  tagInteractive(shelfGroup, 'bookshelf')
  container.add(shelfGroup)

  // Secret hidden archive book (pulled slightly out, debossed espresso cover + sage bookmark)
  if (secretEntry) {
    const sm = new Model()
    const xPull = sx + .058
    sm.box([xPull, top + secretEntry.h / 2, secretEntry.z], [secretEntry.depth, secretEntry.h, secretEntry.thick], '#3b2e26', .008, [0, .06, 0], 'clay')
    sm.box([xPull + .012, top + secretEntry.h - .004, secretEntry.z], [secretEntry.depth * .86, .012, secretEntry.thick * .76], '#f5f0e6', .003, [0, .06, 0], 'soft')
    // Subtle sage band & espresso blind-stamped dot so keen eyes notice it
    sm.box([xPull + secretEntry.depth * .48, top + secretEntry.h * .52, secretEntry.z], [.012, .036, secretEntry.thick * .72], '#87947d', .003, [0, .06, 0], 'clay')
    const secretGroup = sm.finish()
    tagInteractive(secretGroup, 'hidden_archive')
    container.add(secretGroup)
  }

  return container
}

function buildPorscheGalleryAndShelf(): T.Group {
  const container = new T.Group()

  // Framed Porsche 911 photographic prints on the right-side back wall
  const galleryModel = new Model()
  const frames: readonly { x: number; y: number; w: number; h: number; variant: 0 | 1 }[] = [
    { x: 1.66, y: 2.45, w: .72, h: .92, variant: 0 },
    { x: 2.42, y: 2.38, w: .54, h: .70, variant: 1 },
  ]
  for (const f of frames) {
    galleryModel.box([f.x, f.y, -2.205], [f.w, f.h, .052], '#4f3b2f', .016)
    galleryModel.box([f.x, f.y, -2.186], [f.w - .07, f.h - .07, .022], '#f2eadc', .006)
    picture(
      galleryModel.group,
      [f.w - .16, f.h - .16],
      [f.x, f.y, -2.173],
      [0, 0, 0],
      new T.MeshStandardMaterial({ map: porschePoster(f.variant), roughness: .86 }),
    )
  }
  // Small floating walnut shelf beneath the frames (flush against back wall)
  galleryModel.box([2.04, 1.74, -2.05], [1.14, .048, .36], '#6e5443', .018)
  for (const bx of [1.64, 2.44]) {
    galleryModel.box([bx, 1.66, -2.19], [.042, .15, .044], '#3b2e26', .01, [0, 0, 0], 'metal')
    galleryModel.box([bx, 1.70, -2.08], [.038, .034, .24], '#3b2e26', .01, [0, 0, 0], 'metal')
  }
  const galleryGroup = galleryModel.finish()
  tagInteractive(galleryGroup, 'porsche_gallery')
  container.add(galleryGroup)

  // Porsche 911 GT3 RS miniature aligned squarely on top of the shelf
  const car = buildPorscheGT3RS(1.02)
  car.position.set(2.04, 1.764, -2.05)
  car.rotation.y = -halfPi
  tagInteractive(car, 'porsche_model')
  container.add(car)

  // Shadowbox Manchester United #8 Bruno Fernandes jersey frame centered behind monitor
  const jerseyModel = new Model()
  const jx = monitorPosition[0]
  const jy = 2.74
  const jw = 0.88
  const jh = 1.04
  jerseyModel.box([jx, jy, -2.204], [jw, jh, .056], '#3b2e26', .014)
  jerseyModel.box([jx, jy, -2.186], [jw - .06, jh - .06, .024], '#241c17', .006)
  picture(
    jerseyModel.group,
    [jw - .09, jh - .09],
    [jx, jy, -2.170],
    [0, 0, 0],
    new T.MeshStandardMaterial({ map: brunoJerseyPoster(), roughness: .88 }),
  )
  const jerseyGroup = jerseyModel.finish()
  tagInteractive(jerseyGroup, 'bruno_jersey')
  container.add(jerseyGroup)

  return container
}

function buildDesk(m: Model) {
  const deskTop = 1.19
  // Walnut desk frame and natural grained walnut top.
  m.box([.12, deskTop - .11, -1.12], [4.34, .115, 1.62], '#47362c', .052)
  m.box([.12, deskTop - .036, -1.12], [4.44, .14, 1.69], '#594438', .065)
  picture(m.group, [4.305, 1.56], [.12, deskTop + .0346, -1.12], [-halfPi, 0, 0], new T.MeshStandardMaterial({ map: deskGrain(), roughness: .72 }))
  const legColor = '#594438'
  for (const z of [-1.71, -.51]) {
    m.box([-1.76, .57, z], [.15, 1.1, .15], legColor, .045)
    m.box([-1.76, .073, z], [.16, .08, .16], '#2e251f', .025)
  }
  m.box([-1.76, .21, -1.11], [.10, .11, 1.12], legColor, .03)
  m.box([.08, .91, -1.72], [3.68, .23, .095], '#4d3a30', .022)
  m.box([1.68, .535, -1.16], [.94, .96, 1.23], '#4f3c31', .07)
  m.box([1.68, .093, -1.16], [.83, .13, 1.06], '#332720', .035)
  for (const y of [.30, .59, .88]) {
    m.box([1.68, y, -.53], [.87, .265, .095], '#d8c3a5', .031)
    m.box([1.68, y + .053, -.473], [.29, .040, .038], '#7c624d', .014)
  }
  // Linen/sand desk mat.
  m.box([.19, 1.245, -.89], [2.16, .022, .84], '#b8a082', .009)
  m.box([.20, 1.257, -.89], [2.11, .010, .805], '#d8c3a5', .004)
  // Monitor foot and neck aligned straight with desk & display center.
  m.box([monitorPosition[0], 1.265, -1.39], [.80, .062, .43], '#b9ab96', .029, [0, monitorYaw, 0], 'metal')
  m.box([monitorPosition[0], 1.294, -1.39], [.76, .048, .4], '#ebe3d4', .022, [0, monitorYaw, 0], 'metal')
  m.box([monitorPosition[0], 1.46, -1.43], [.19, .33, .145], '#cfc2ae', .032, [-.09, monitorYaw, 0], 'metal')

  const kx = -.06, kz = -.72
  m.box([kx, 1.296, kz], [1.15, .064, .41], '#a68a64', .029)
  m.box([kx, 1.324, kz], [1.135, .052, .40], '#ebe2d3', .021)
  for (let row = 0; row < 4; row++) {
    const z = kz - .131 + row * .088
    for (let col = 0; col < 12; col++) {
      if (row === 3 && col >= 3 && col <= 7) continue
      const color = col === 0 || col === 11 ? '#a68a64' : (col + row) % 4 === 0 ? '#d8c3a5' : '#f5f0e6'
      m.box([kx - .484 + col * .088, 1.356, z], [.072, .038, .064], color, .009)
    }
    if (row === 3) m.box([kx - .045, 1.356, z], [.419, .038, .064], '#f5f0e6', .009)
  }
  m.ball([.85, 1.312, -.73], [.112, .086, .169], '#f2ece1')
  m.box([.85, 1.391, -.77], [.021, .016, .059], '#8c7258', .007)

  // Compact USB-C hub & braided cable linking MacBook to main monitor.
  m.box([1.30, 1.238, -1.33], [.22, .026, .08], '#6e6257', .01, [0, .06, 0], 'metal')
  m.ball([1.38, 1.242, -1.29], [.008, .006, .005], '#87947d')
  m.rod([1.46, 1.233, -1.03], [1.40, 1.233, -1.22], .008, '#3a312b', 'soft')
  m.rod([1.40, 1.233, -1.22], [1.34, 1.235, -1.32], .008, '#3a312b', 'soft')
  m.rod([1.20, 1.235, -1.34], [.78, 1.233, -1.42], .008, '#3a312b', 'soft')
  m.rod([.78, 1.233, -1.42], [.32, 1.26, -1.42], .008, '#3a312b', 'soft')
}

function buildChair() {
  const m = new Model()
  m.cylinder([0, .39, 0], .074, .085, .37, '#594438', 'metal')
  m.cylinder([0, .50, 0], .055, .055, .21, '#a68a64', 'metal')
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * .4
    const dx = Math.sin(a), dz = Math.cos(a)
    m.rod([0, .26, 0], [dx * .49, .15, dz * .49], .044, '#6b5446')
    m.ball([dx * .48, .102, dz * .48], [.083, .086, .068], '#2b231d', [0, a, 0])
  }
  m.box([0, .592, 0], [.77, .105, .72], '#b69f82', .047)
  function cushion(at: V3, radii: V3, color: string, tilt: number) {
    const g = new T.SphereGeometry(1, 36, 24)
    const points = g.attributes.position
    const curve = (n: number) => Math.sign(n) * Math.pow(Math.abs(n), .44)
    for (let i = 0; i < points.count; i++) points.setXYZ(i, curve(points.getX(i)), curve(points.getY(i)), curve(points.getZ(i)))
    g.computeVertexNormals()
    m.add(g, color, at, [tilt, 0, 0], radii, 'soft')
  }
  cushion([0, .703, 0], [.48, .117, .432], '#d8c3a5', -.025)
  m.rod([0, .56, .27], [0, .92, .45], .067, '#7c6655')
  cushion([0, 1.19, .397], [.474, .425, .102], '#cab190', .115)
  cushion([0, 1.20, .345], [.467, .413, .120], '#e3d3bc', .115)
  for (const x of [-.48, .48]) {
    m.rod([x * .85, .62, -.095], [x, .91, -.08], .033, '#8f7863')
    m.rod([x * .85, .62, .20], [x, .91, .17], .033, '#8f7863')
    m.box([x, .942, .06], [.119, .081, .45], '#dcc9ad', .039)
  }
  m.box([0, 1.48, .524], [.23, .032, .016], '#9e8468', .007, [.10, 0, 0])
  for (const x of [-.27, .27]) m.ball([x, .985, .465], [.021, .021, .012], '#9e8468', [.10, 0, 0], 'metal')
  const chair = m.finish()
  chair.scale.setScalar(1.08)
  chair.position.set(.54, .012, .72)
  chair.rotation.y = -.29
  return chair
}

function buildPlant(m: Model) {
  const x = -1.41, y = deskSurfaceY, z = -1.20
  m.cylinder([x, y + .026, z], .246, .217, .055, '#a88469')
  m.cylinder([x, y + .182, z], .237, .164, .32, '#d8be9e')
  m.cylinder([x, y + .337, z], .252, .246, .073, '#ead6ba')
  m.cylinder([x, y + .375, z], .21, .21, .009, '#443429')
  const greens = ['#7d9674', '#688062', '#92a985', '#748b6c', '#8ca07e']
  for (let i = 0; i < 13; i++) {
    const a = i * 2.39996, size = i % 3 === 0 ? .40 : .29 + .11 * Math.sin(i * .89)
    const reach = i < 8 ? .34 + .05 * Math.sin(i) : .17
    const h = i < 8 ? .31 + .09 * Math.cos(i) : .52 + .11 * Math.cos(i)
    const base: V3 = [x, y + .365, z]
    const tip: V3 = [x + Math.sin(a) * reach, base[1] + h, z + Math.cos(a) * reach]
    const center = new T.Vector3(...base).lerp(new T.Vector3(...tip), .42)
    m.rod(base, [center.x, center.y, center.z], .012, '#6f8567', 'clay')
    const verts: number[] = []
    const rows: T.Vector3[][] = []
    for (let j = 0; j <= 8; j++) {
      const t = j / 8, bulge = Math.sin(Math.PI * t), width = Math.pow(bulge, .80) * size * .32
      const mid = center.clone().lerp(new T.Vector3(...tip), t)
      mid.y += bulge * .075
      rows.push([-1, 0, 1].map(side => new T.Vector3(mid.x + Math.cos(a) * side * width, mid.y + (side === 0 ? .031 * bulge : 0), mid.z - Math.sin(a) * side * width)))
    }
    for (let j = 0; j < 8; j++) for (let k = 0; k < 2; k++) {
      const a1 = rows[j][k], b = rows[j + 1][k], c = rows[j][k + 1], d = rows[j + 1][k + 1]
      for (const p of [a1, b, c, c, b, d, c, b, a1, d, b, c]) verts.push(...p.toArray())
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
    g.computeVertexNormals()
    m.add(g, greens[i % greens.length], [0, 0, 0])
  }
}

export interface RoomHandles {
  room: T.Group
  updateWindow: ReturnType<typeof buildWindowWall>
  clockFace: ReturnType<typeof createClockTexture>
  lampBulb: T.MeshStandardMaterial
  laptopDisplay: T.MeshStandardMaterial
  steamGroup: T.Group
}

export function makeRoom(): RoomHandles {
  const m = new Model()
  const updateWindow = buildShell(m)
  buildDesk(m)
  buildPlant(m)
  m.group.add(buildChair())
  const { laptop, laptopDisplay } = buildLaptopSetup([1.74, deskSurfaceY, -.94], -.34)
  m.group.add(laptop)
  m.group.add(buildShelfAndPegboard())
  m.group.add(buildPorscheGalleryAndShelf())

  const { lampGroup, bulbMat } = buildDeskLamp([-1.82, deskSurfaceY, -1.68], 0.56)
  m.group.add(lampGroup)
  m.group.add(buildSpeakers([
    { pos: [-0.86, deskSurfaceY, -1.46], rotY: 0.24, volumeKnob: false },
    { pos: [1.26, deskSurfaceY, -1.56], rotY: -0.22, volumeKnob: true },
]))
  const { clockGroup, clockFace } = buildRetroClock([-0.56, deskSurfaceY, -1.32], 0.18)
  m.group.add(clockGroup)
  const { cupGroup, steamGroup } = buildCoffeeMug([-0.80, 1.261, -0.64], -0.35)
  m.group.add(cupGroup)
  m.group.add(buildNotebookAndPen([-1.18, deskSurfaceY, -0.58], 0.16))

  const shade = shadowMap()
  const contact = (x: number, y: number, z: number, w: number, d: number, opacity: number) => {
    picture(m.group, [w, d], [x, y, z], [-halfPi, 0, 0], new T.MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false, opacity }))
  }
  contact(.12, .025, -1.12, 5.1, 2.8, .69)
  contact(.54, .031, .72, 1.95, 1.64, .78)
  contact(1.68, .03, -1.1, 1.37, 1.76, .8)
  contact(-1.41, 1.228, -1.2, .9, .73, .70)
  contact(1.74, 1.227, -.94, .88, .66, .42)
  contact(-0.80, 1.262, -.64, .26, .26, .32)
  contact(-0.56, 1.227, -1.32, .38, .22, .34)
  contact(-1.82, 1.227, -1.68, .36, .36, .38)

  return {
    room: m.finish(),
    updateWindow,
    clockFace,
    lampBulb: bulbMat,
    laptopDisplay,
    steamGroup,
  }
}

export function makeMonitor() {
  const m = new Model()
  // Warm ivory-white monitor housing and walnut-espresso inner bezel.
  m.box([0, 0, 0], [1.83, 1.13, .16], '#d8cbb7', .073)
  m.box([0, .007, .065], [1.81, 1.115, .12], '#f5f0e6', .059)
  m.box([0, .035, .124], [1.68, .92, .038], '#3b3028', .018)
  const display = new T.MeshStandardMaterial({
    color: '#1b1612',
    emissive: '#211c18',
    emissiveIntensity: .15,
    roughness: .68,
    metalness: .04,
  })
  picture(m.group, [1.61, .86], [0, .035, .145], [0, 0, 0], display)
  m.ball([0, .529, .122], [.017, .016, .007], '#4f4238')
  m.ball([.735, -.482, .128], [.016, .009, .005], '#d8c3a5', [0, 0, 0], 'clay')
  m.box([0, -.483, .127], [.105, .016, .009], '#b8a58e', .004)
  const monitor = m.finish()
  monitor.position.set(...monitorPosition)
  monitor.rotation.y = monitorYaw
  tagInteractive(monitor, 'main_computer')

  // Monitor Light Bar mounted cleanly atop the bezel (separate hit group -> 'lighting_bar')
  const barModel = new Model()
  barModel.box([0, .572, .04], [.18, .036, .16], '#3b3029', .01, [0, 0, 0], 'metal')
  barModel.cylinder([0, .605, .165], .024, .024, 1.06, '#2b231e', 'metal', [0, 0, halfPi])
  barModel.cylinder([-.535, .605, .165], .026, .026, .022, '#a68a64', 'metal', [0, 0, halfPi])
  barModel.cylinder([.535, .605, .165], .026, .026, .022, '#a68a64', 'metal', [0, 0, halfPi])
  const lightBarGroup = barModel.finish()
  const lightBarStrip = new T.MeshStandardMaterial({
    color: '#fff1d4',
    emissive: '#ffd28e',
    emissiveIntensity: 1.1,
    roughness: 0.35,
  })
  const stripMesh = new T.Mesh(new T.PlaneGeometry(0.98, 0.024), lightBarStrip)
  stripMesh.position.set(0, 0.581, 0.165)
  stripMesh.rotation.x = halfPi
  lightBarGroup.add(stripMesh)
  tagInteractive(lightBarGroup, 'lighting_bar')
  monitor.add(lightBarGroup)

  return { monitor, display, lightBarStrip }
}
