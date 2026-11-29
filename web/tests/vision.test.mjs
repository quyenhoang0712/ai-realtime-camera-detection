import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { build } from 'esbuild'
import {
  createCanvasSlots,
  resolveCanvasTarget,
  setCanvasSlot,
} from '../src/rooms/node_01/vision/canvasRouter.ts'

// Replay the landmark fixtures from the Python suite through the browser implementation.
const poses = JSON.parse(await readFile(new URL('./hand-fixtures.json', import.meta.url), 'utf8'))
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './src/camera/vision/hands'; export * from './src/camera/vision/gestures'; export * from './src/camera/vision/effects'`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})
const { HandCounts, recognize, defaults, Effects } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

const raw = (pose, mirror = false, xOffset = 0) => ({
  label: 'Right',
  score: 0.96,
  points: poses[pose].map(([x, y]) => ({ x: (mirror ? 1 - x : x) + xOffset, y })),
})
const hands = (inputs, aspect = 1) => new HandCounts().read(inputs, aspect)
const gesture = (inputs, aspect = 1, settings = defaults) => recognize(hands(inputs, aspect), aspect, settings, false)

function createMockDrawEnv() {
  const counts = {
    clearRect: 0,
    stroke: 0,
    fill: 0,
    arc: 0,
    drawImage: 0,
    fillRect: 0,
    clip: 0,
  }
  const ctx = {
    canvas: { width: 960, height: 540 },
    globalAlpha: 1,
    filter: 'none',
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineJoin: 'round',
    lineCap: 'round',
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    translate() {},
    rotate() {},
    clearRect() { counts.clearRect++ },
    stroke() { counts.stroke++ },
    fill() { counts.fill++ },
    arc() { counts.arc++ },
    fillRect() { counts.fillRect++ },
    clip() { counts.clip++ },
    drawImage() { counts.drawImage++ },
    createRadialGradient() {
      return { addColorStop() {} }
    },
  }
  const video = { videoWidth: 1280, videoHeight: 720 }
  const atlas = { complete: true, naturalWidth: 640 }
  return { ctx, video, atlas, counts }
}

test('counts 0–5, mirrored, unknown and two same-label hands', () => {
  for (let n = 0; n <= 5; n++) for (const mirror of [false, true]) assert.equal(hands([raw('count' + n, mirror)])[0].count, n)
  const counts = new HandCounts()
  const a = raw('count2', false, -0.1), b = raw('count5', false, 0.1)
  for (const list of [[a, b], [b, a], [a, b]]) assert.deepEqual(counts.read(list, 1).map(h => h.count), list.map(h => h === a ? 2 : 5))
  assert.equal(hands([{ ...a, score: 0.15 }])[0].count, null)
  assert.deepEqual(hands([{ ...a, points: [] }]), [])
})

test('heart, L portal, and two-hand cube geometry stay distinct', () => {
  for (const mirror of [true, false]) {
    assert.equal(gesture([raw('count5', mirror)]), null)
    assert.equal(gesture([raw('fingerHeart', mirror)]).kind, 'heart')
    const portal = gesture([raw('portal', mirror)], 16 / 9)
    const partial = gesture([raw('partialPortal', mirror)], 16 / 9)
    assert.equal(portal.kind, 'portal')
    assert.equal(partial.kind, 'portal')
    assert.ok(partial.openness < portal.openness)
    assert.equal(gesture([raw('count0', mirror)]), null)
  }
  assert.equal(gesture([raw('heartHalf'), raw('heartHalf', true)], 16 / 9).kind, 'heartPair')
  assert.equal(gesture([raw('count5', false, -0.2), raw('count5', false, 0.2)], 16 / 9).kind, 'cube')
  assert.equal(gesture([raw('fingerHeart')], 1, { ...defaults, heart: false, portal: false }), null)
  assert.equal(gesture([raw('portal')], 16 / 9, { ...defaults, portal: false }), null)
  assert.equal(gesture([raw('count5', false, -0.2), raw('count5', false, 0.2)], 16 / 9, { ...defaults, cube: false }), null)
})

test('holds require multiple recent frames and stop after tracking loss and recover', () => {
  for (const [pose, name, delay] of [['fingerHeart', 'Heart', 0.4], ['portal', 'Energy Portal', 0.04]]) {
    const effect = new Effects(), frame = hands([raw(pose)])
    effect.sample(frame, 1, defaults, 0)
    assert.equal(effect.active(0), '')
    for (let i = 1; i <= Math.ceil(delay / 0.05) + 1; i++) effect.sample(frame, 1, defaults, i * 0.05)
    assert.equal(effect.active(delay + 0.05), name)
    // Tracking loss stops active badge
    effect.sample([], 1, defaults, 1.1)
    assert.equal(effect.active(1.1), '')
    // Recovery requires clean hold duration again
    effect.sample(frame, 1, defaults, 1.2)
    assert.equal(effect.active(1.2), '')
    for (let i = 1; i <= Math.ceil(delay / 0.05) + 1; i++) effect.sample(frame, 1, defaults, 1.2 + i * 0.05)
    assert.equal(effect.active(1.2 + delay + 0.05), name)
  }

  const cubeEffect = new Effects()
  const pair = hands([raw('count5', false, -0.2), raw('count5', false, 0.2)], 16 / 9)
  cubeEffect.sample(pair, 16 / 9, defaults, 0)
  assert.equal(cubeEffect.active(0), '')
  for (let i = 1; i <= 4; i++) cubeEffect.sample(pair, 16 / 9, defaults, i * 0.05)
  assert.equal(cubeEffect.active(0.20), 'Energy Cube')
})

test('canvas router prevents CameraTab vs WorkspaceModal race conditions across open, expand, return, tracking toggle, and tabs', () => {
  const slots = createCanvasSlots()
  const monitorCanvas1 = { id: 'monitor-1' }
  const monitorCanvas2 = { id: 'monitor-2' }
  const studioOverlay1 = { id: 'studio-overlay-1' }
  const studioOverlay2 = { id: 'studio-overlay-2' }
  const studioOverlay3 = { id: 'studio-overlay-3' }

  // 1) Open camera directly inside expanded Vision Workspace
  setCanvasSlot(slots, 'overlay', studioOverlay1)
  assert.deepEqual(resolveCanvasTarget(slots, { expanded: true, activeTab: 'camera' }), {
    canvas: studioOverlay1,
    mode: 'overlay',
  })

  // 2) Open camera on 3D monitor, then expand while R3F <Html> CameraTab cleans up AFTER WorkspaceModal mounts
  setCanvasSlot(slots, 'overlay', null, studioOverlay1)
  setCanvasSlot(slots, 'composite', monitorCanvas1)
  assert.deepEqual(resolveCanvasTarget(slots, { expanded: false, activeTab: 'camera' }), {
    canvas: monitorCanvas1,
    mode: 'composite',
  })
  // WorkspaceModal mounts first:
  setCanvasSlot(slots, 'overlay', studioOverlay2)
  // CameraTab inside R3F cleans up asynchronously later — MUST NOT wipe overlay!
  setCanvasSlot(slots, 'composite', null, monitorCanvas1)
  assert.deepEqual(resolveCanvasTarget(slots, { expanded: true, activeTab: 'camera' }), {
    canvas: studioOverlay2,
    mode: 'overlay',
  })

  // 3) Return to monitor, then expand again
  setCanvasSlot(slots, 'overlay', null, studioOverlay2)
  setCanvasSlot(slots, 'composite', monitorCanvas2)
  assert.deepEqual(resolveCanvasTarget(slots, { expanded: false, activeTab: 'camera' }), {
    canvas: monitorCanvas2,
    mode: 'composite',
  })
  setCanvasSlot(slots, 'overlay', studioOverlay2)
  setCanvasSlot(slots, 'composite', null, monitorCanvas2)
  assert.deepEqual(resolveCanvasTarget(slots, { expanded: true, activeTab: 'camera' }), {
    canvas: studioOverlay2,
    mode: 'overlay',
  })

  // 4) Toggle Hand Tracking OFF -> ON (new canvas mounts; stale old unmount cannot clear new canvas)
  setCanvasSlot(slots, 'overlay', null, studioOverlay2)
  assert.equal(resolveCanvasTarget(slots, { expanded: true, activeTab: 'camera' }).canvas, null)
  setCanvasSlot(slots, 'overlay', studioOverlay3)
  // Simulated late stale cleanup of studioOverlay2 is ignored safely:
  setCanvasSlot(slots, 'overlay', null, studioOverlay2)
  assert.deepEqual(resolveCanvasTarget(slots, { expanded: true, activeTab: 'camera' }), {
    canvas: studioOverlay3,
    mode: 'overlay',
  })

  // 5) Switch across tabs (camera -> pipeline -> tracking -> system -> camera)
  for (const tab of ['pipeline', 'tracking', 'system']) {
    assert.deepEqual(resolveCanvasTarget(slots, { expanded: true, activeTab: tab }), {
      canvas: null,
      mode: 'overlay',
    })
  }
  assert.deepEqual(resolveCanvasTarget(slots, { expanded: true, activeTab: 'camera' }), {
    canvas: studioOverlay3,
    mode: 'overlay',
  })
})

test('Effects.draw renders Hand Skeleton, Heart particles, Energy Cube, and Portal', () => {
  // Hand Skeleton toggle ON vs OFF
  {
    const effect = new Effects()
    const envOn = createMockDrawEnv()
    const handFrame = hands([raw('count5')])
    effect.sample(handFrame, 16 / 9, defaults, 1.0)
    effect.draw(envOn.ctx, envOn.video, envOn.atlas, defaults, 1.05, false)
    assert.ok(envOn.counts.stroke > 0 && envOn.counts.arc === 21)

    const envOff = createMockDrawEnv()
    effect.draw(envOff.ctx, envOff.video, envOff.atlas, { ...defaults, skeleton: false }, 1.06, false)
    assert.equal(envOff.counts.arc, 0)
  }

  // Heart Effect (glow + particles.png atlas drawImage)
  {
    const effect = new Effects()
    const env = createMockDrawEnv()
    const frame = hands([raw('fingerHeart')], 16 / 9)
    for (let i = 0; i <= 10; i++) effect.sample(frame, 16 / 9, defaults, i * 0.05)
    assert.equal(effect.active(0.5), 'Heart')
    effect.draw(env.ctx, env.video, env.atlas, defaults, 0.52, false)
    assert.ok(env.counts.fillRect > 0)
    assert.ok(env.counts.drawImage >= 8)
  }

  // Energy Cube Effect (frosted video clip + beams + vertex glows)
  {
    const effect = new Effects()
    const env = createMockDrawEnv()
    const pair = hands([raw('count5', false, -0.2), raw('count5', false, 0.2)], 16 / 9)
    for (let i = 0; i <= 4; i++) effect.sample(pair, 16 / 9, defaults, i * 0.05)
    // Advance past seed -> opening phase (0.20 + 0.05 = 0.25)
    effect.sample(pair, 16 / 9, defaults, 0.30)
    assert.equal(effect.active(0.30), 'Energy Cube')
    effect.draw(env.ctx, env.video, env.atlas, defaults, 0.32, false)
    assert.ok(env.counts.clip >= 1)
    assert.ok(env.counts.drawImage >= 1)
    assert.ok(env.counts.stroke > 0)
  }

  // Portal Effect (triangle frosted glass + glow beams)
  {
    const effect = new Effects()
    const env = createMockDrawEnv()
    const frame = hands([raw('portal')], 16 / 9)
    for (let i = 0; i <= 3; i++) effect.sample(frame, 16 / 9, defaults, i * 0.05)
    assert.equal(effect.active(0.15), 'Energy Portal')
    effect.draw(env.ctx, env.video, env.atlas, defaults, 0.16, false)
    assert.ok(env.counts.clip >= 1)
    assert.ok(env.counts.drawImage >= 1)
    assert.ok(env.counts.stroke > 0)
  }
})
