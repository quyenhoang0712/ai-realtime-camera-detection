import * as T from 'three'
import { Interior, iron, placement, walnut } from './interior'
import { Model, picture, type V3 } from './geometry'
import { texture } from './artwork'
import { buildDeskLamp, buildLaptopSetup, buildNotebookAndPen, buildRetroClock, buildSpeakers } from './deskObjects'

export const deskHeight = 0.99
export const monitorPosition: V3 = [-1.03, 1.64, -2.18]
export const monitorYaw = 0.07
export const monitorScale = 0.75
export const lampPosition: V3 = [-3.17, deskHeight, 0.27]
export const barPosition: V3 = [-1.02, 2.024, -2.13]

function terminalDisplay() {
  return texture(512, 288, (ctx, w, h) => {
    ctx.fillStyle = '#242b28'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#37413b'
    ctx.fillRect(0, 0, w, 26)
    ctx.font = '14px monospace'
    ctx.fillStyle = '#ddd7bd'
    ctx.fillText('vision.py    /    workspace', 18, 18)
    ctx.fillStyle = '#2e3732'
    ctx.fillRect(0, 26, 67, h)
    const lines = [
      'import cv2',
      'from vision import tracker',
      '',
      'with Camera() as stream:',
      '    for frame in stream:',
      '        hands = tracker(frame)',
      '        render(hands)',
      '',
      '> pipeline ready',
    ]
    ctx.font = '15px monospace'
    lines.forEach((line, i) => {
      ctx.fillStyle = '#928d76'
      ctx.fillText(String(i + 1).padStart(2, '0'), 22, 55 + 23 * i)
      ctx.fillStyle = ['#d3ae80', '#a0b9a5', '#e5d6bd'][i % 3]
      ctx.fillText(line, 81, 55 + 23 * i)
    })
  })
}

export function workstation(scene: Interior) {
  // Butt-jointed tops meet over the left pedestal. The rear apron conceals the power channel.
  scene.part('board', 'wood', walnut, [-1.49, 0.941, -2.185], [4.36, 0.098, 1.16])
  scene.part('board', 'wood', walnut, [-3.128, 0.941, -0.527], [1.085, 0.098, 2.156])
  scene.part('board', 'metal', iron, [-1.42, 0.82, -2.54], [4.18, 0.16, 0.14])
  for (const [x, z, w, d] of [
    [0.29, -2.22, 0.71, 0.91],
    [-3.13, 0.16, 0.88, 0.63],
  ]) {
    scene.part('board', 'wood', '#574435', [x, 0.086, z], [w - 0.1, 0.15, d - 0.1])
    scene.part('board', 'wood', walnut, [x, 0.5, z], [w, 0.8, d])
    for (let i = 0; i < 3; i++) {
      const y = 0.24 + i * 0.25
      scene.part('board', 'wood', i === 2 ? '#a58563' : '#967556', [x, y, z + d / 2], [w - 0.055, 0.228, 0.047])
      scene.part('board', 'metal', iron, [x, y + 0.058, z + d / 2 + 0.025], [w * 0.41, 0.019, 0.031])
    }
  }
  scene.part('board', 'wood', walnut, [-3.56, 0.48, -2.22], [0.081, 0.88, 1.02])
  scene.part('board', 'fabric', '#a99a80', [-1.04, 1.004, -1.98], [1.76, 0.023, 0.63])
  scene.part('pillow', 'matte', '#c4b6a0', [-1.11, 1.045, -1.839], [0.87, 0.066, 0.311])
  const keyColors = ['#f2e6d1', '#e1d4be', '#ddd1ba', '#ad987a']
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 14; col++) {
      if (row === 3 && col > 2 && col < 9) continue
      const space = row === 3 && col === 2
      scene.part(
        'board',
        'matte',
        keyColors[col === 0 || col === 13 ? 3 : (row + col) % 3],
        [-1.505 + col * 0.06 + (space ? 0.18 : 0), 1.086, -1.947 + row * 0.066],
        [space ? 0.414 : 0.052, 0.035, 0.052],
      )
    }
  scene.part('pillow', 'matte', '#e8ddc9', [-0.431, 1.07, -1.845], [0.157, 0.108, 0.235], [-0.1, 0.09, 0])
  scene.part('board', 'metal', '#938774', [-0.424, 1.123, -1.868], [0.012, 0.009, 0.046])

  function arm(x: number, z: number, offset: number) {
    scene.part('board', 'metal', iron, [x, 0.986, z], [0.15, 0.077, 0.12])
    scene.rod([x, 1.0, z], [x, 1.45, z], 0.052, iron)
    scene.rod([x, 1.32, z], [x + offset, 1.47, z + 0.13], 0.05, iron)
    scene.rod([x + offset, 1.47, z + 0.13], [x + 0.05, 1.64, -2.24], 0.052, iron)
  }
  arm(-1.08, -2.53, 0.25)
  arm(-2.36, -2.51, -0.15)

  const secondary = placement([-2.36, 1.61, -2.21], 0.34)
  scene.part('board', 'metal', iron, [0, 0, 0], [1.11, 0.653, 0.051], undefined, secondary, 'macbook')
  const map = terminalDisplay()
  const screen = new T.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#e7ecd8', emissiveIntensity: 0.43, roughness: 0.74 })
  const screenMesh = new T.Mesh(new T.PlaneGeometry(1.073, 0.606), screen)
  screenMesh.position.z = 0.028
  screenMesh.applyMatrix4(secondary)
  screenMesh.userData.interactiveId = 'macbook'
  scene.root.add(screenMesh)

  scene.part('pillow', 'metal', '#b4b2a8', [0.235, 1.049, -1.99], [0.44, 0.115, 0.416], undefined, undefined, 'compute_node')
  scene.part('board', 'matte', '#494b43', [0.235, 1.098, -1.99], [0.066, 0.006, 0.068], undefined, undefined, 'compute_node')
  scene.part('block', 'matte', '#393935', [0.197, 1.038, -1.782], [0.106, 0.016, 0.005], undefined, undefined, 'compute_node')

  const { laptop, laptopDisplay } = buildLaptopSetup([-3.11, deskHeight, -0.66], 1.12)
  laptop.scale.setScalar(1.09)
  const { lampGroup, bulbMat } = buildDeskLamp(lampPosition, 1.18)
  const { clockGroup, clockFace } = buildRetroClock([-0.026, deskHeight, -1.719], 0.2)
  const speakers = buildSpeakers([
    { pos: [-0.002, deskHeight, -2.47], rotY: -0.16, volumeKnob: true },
    { pos: [-3.22, deskHeight, -1.48], rotY: 0.64, volumeKnob: false },
  ])
  const notebook = buildNotebookAndPen([-2.866, deskHeight, 0.27], 0.93)
  scene.root.add(laptop, lampGroup, clockGroup, speakers, notebook)
  return { laptopDisplay, lampBulb: bulbMat, clockFace, secondaryDisplay: screen }
}

export function makeMonitor() {
  const m = new Model()
  m.box([0, 0, -0.01], [1.71, 0.963, 0.079], '#9c9c90', 0.037, undefined, 'metal')
  m.box([0, 0, 0.033], [1.684, 0.938, 0.021], '#303630', 0.01)
  const display = new T.MeshStandardMaterial({ color: '#222822', emissive: '#424a3c', roughness: 0.65 })
  picture(m.group, [1.61, 0.86], [0, 0, 0.045], [0, 0, 0], display)
  const monitor = m.finish()
  monitor.position.set(...monitorPosition)
  monitor.scale.setScalar(monitorScale)
  monitor.rotation.y = monitorYaw
  monitor.userData.interactiveId = 'main_computer'

  const bar = new Model()
  bar.box([0, 0.479, -0.006], [0.11, 0.044, 0.14], iron, 0.013)
  bar.cylinder([0, 0.511, 0.057], 0.018, 0.018, 0.83, iron, 'metal', [0, 0, Math.PI / 2])
  const lightBarStrip = new T.MeshStandardMaterial({ color: '#ede3ca', emissive: '#ffd28e', emissiveIntensity: 1 })
  picture(bar.group, [0.76, 0.019], [0, 0.507, 0.073], [0, 0, 0], lightBarStrip)
  const head = bar.finish()
  head.userData.interactiveId = 'lighting_bar'
  monitor.add(head)
  return { monitor, display, lightBarStrip }
}
