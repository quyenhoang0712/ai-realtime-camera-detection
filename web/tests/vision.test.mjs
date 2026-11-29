import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { build } from 'esbuild'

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
const { HandCounts, recognize, defaults, Effects } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const raw = (pose, mirror = false, xOffset = 0) => ({
  label: 'Right',
  score: .96,
  points: poses[pose].map(([x, y]) => ({ x: (mirror ? 1 - x : x) + xOffset, y })),
})
const hands = (inputs, aspect = 1) => new HandCounts().read(inputs, aspect)
const gesture = (inputs, aspect = 1, settings = defaults) => recognize(hands(inputs, aspect), aspect, settings, false)

test('counts 0–5, mirrored, unknown and two same-label hands', () => {
  for (let n = 0; n <= 5; n++) for (const mirror of [false, true]) assert.equal(hands([raw('count' + n, mirror)])[0].count, n)
  const counts = new HandCounts()
  const a = raw('count2', false, -.1), b = raw('count5', false, .1)
  for (const list of [[a, b], [b, a], [a, b]]) assert.deepEqual(counts.read(list, 1).map(h => h.count), list.map(h => h === a ? 2 : 5))
  assert.equal(hands([{ ...a, score: .15 }])[0].count, null)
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
  assert.equal(gesture([raw('count5', false, -.2), raw('count5', false, .2)], 16 / 9).kind, 'cube')
  assert.equal(gesture([raw('fingerHeart')], 1, { ...defaults, heart: false, portal: false }), null)
  assert.equal(gesture([raw('portal')], 16 / 9, { ...defaults, portal: false }), null)
  assert.equal(gesture([raw('count5', false, -.2), raw('count5', false, .2)], 16 / 9, { ...defaults, cube: false }), null)
})

test('holds require multiple recent frames and stop after tracking loss', () => {
  for (const [pose, name, delay] of [['fingerHeart', 'Heart', .4], ['portal', 'Energy Portal', .04]]) {
    const effect = new Effects(), frame = hands([raw(pose)])
    effect.sample(frame, 1, defaults, 0)
    assert.equal(effect.active(0), '')
    for (let i = 1; i <= Math.ceil(delay / .05) + 1; i++) effect.sample(frame, 1, defaults, i * .05)
    assert.equal(effect.active(delay + .05), name)
    effect.sample([], 1, defaults, 1.1)
    assert.equal(effect.active(1.1), '')
    effect.sample(frame, 1, defaults, 1.2)
    assert.equal(effect.active(1.2), '')
  }

  const cubeEffect = new Effects()
  const pair = hands([raw('count5', false, -.2), raw('count5', false, .2)], 16 / 9)
  cubeEffect.sample(pair, 16 / 9, defaults, 0)
  assert.equal(cubeEffect.active(0), '')
  for (let i = 1; i <= 4; i++) cubeEffect.sample(pair, 16 / 9, defaults, i * .05)
  assert.equal(cubeEffect.active(.20), 'Energy Cube')
})
