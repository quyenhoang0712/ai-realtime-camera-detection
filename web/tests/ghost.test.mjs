import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: { contents: `
    export * from './src/camera/vision/hands'
    export * from './src/camera/vision/ghost/protocol'
    export * from './src/camera/vision/ghost/background'
  `, resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm',
})
const { HandCounts, GhostProtocol, indexOnly, openPalm, CleanBackgroundGate } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const poses = JSON.parse(await readFile(new URL('./hand-fixtures.json', import.meta.url), 'utf8'))
function hand(name = 'count2', label = 'Right', dx = 0, rotation = 0, scale = 1) {
  const points = poses[name].map(([x, y]) => ({
    x: .5 + dx + scale * ((x - .5) * Math.cos(rotation) - (y - .5) * Math.sin(rotation)),
    y: .5 + scale * ((x - .5) * Math.sin(rotation) + (y - .5) * Math.cos(rotation)),
  }))
  return new HandCounts().read([{ points, label, score: .99 }], 1)[0]
}
function hold(engine, hands, from, to, clean = true) {
  for (let now = from; now <= to; now += 100) engine.update(hands, now, clean)
}

test('WGP-01 poses survive frame rotation and scale', () => {
  for (const rotation of [0, .8, 2.8, -1.1]) for (const scale of [.5, 1.3]) {
    assert.ok(indexOnly(hand('count2', 'Right', 0, rotation, scale)))
    assert.ok(openPalm(hand('count5', 'Left', 0, rotation, scale)))
    assert.equal(indexOnly(hand('count3', 'Right', 0, rotation, scale)), false)
    assert.equal(openPalm(hand('count4', 'Right', 0, rotation, scale)), false)
  }
})

test('moving owner holds for five seconds while a second hand enters and order changes', () => {
  const e = new GhostProtocol()
  for (let ms = 0; ms <= 5000; ms += 100) {
    const owner = hand('count2', 'Right', ms / 25000)
    const other = hand('count2', 'Left', -.25)
    e.update(ms === 0 ? [owner] : [other, owner], ms, true)
    if (ms < 5000) assert.equal(e.owner.label, 'Right')
    if (ms < 1000) assert.equal(e.state, 'GESTURE_DETECTED')
    else if (ms < 3000) assert.equal(e.state, 'CHARGING')
    else if (ms < 5000) assert.equal(e.state, 'DISSOLVING')
    if (ms === 4000) assert.equal(e.dissolve(ms), .5)
  }
  assert.equal(e.state, 'GHOST_ACTIVE')
})

test('a changed pose, a missing owner or a sample gap cancels a partial dissolve', () => {
  for (const interrupt of [e => e.update([hand('count0')], 4400, true),
    e => e.update([hand('count2', 'Left')], 4400, true), e => e.tick(4800)]) {
    const e = new GhostProtocol()
    hold(e, [hand()], 0, 4300)
    interrupt(e)
    assert.equal(e.state, 'IDLE')
    assert.equal(e.dissolve(4800), 0)
    assert.equal(e.owner, null)
    e.update([hand()], 4851, true)
    assert.notEqual(e.state, 'GHOST_ACTIVE')
  }
})

test('missing plate blocks activation; active ghost survives hand loss and requires a continuous open palm', () => {
  const e = new GhostProtocol()
  hold(e, [hand()], 0, 5500, false)
  assert.equal(e.state, 'IDLE')
  hold(e, [hand()], 5600, 10600)
  e.tick(15000)
  assert.equal(e.state, 'GHOST_ACTIVE')
  hold(e, [hand('count5')], 15100, 15900)
  e.update([], 16000, true)
  hold(e, [hand('count5')], 16100, 17000)
  assert.equal(e.state, 'GHOST_ACTIVE')
  e.update([hand('count5')], 17100, true)
  assert.equal(e.state, 'RESTORING')
  assert.equal(e.dissolve(17400), .5)
  e.tick(17700)
  assert.equal(e.state, 'IDLE')
})

test('Escape restores immediately and cooldown prevents immediate retrigger', () => {
  const e = new GhostProtocol()
  hold(e, [hand()], 0, 5000)
  e.cancel(5050)
  e.update([hand()], 5150, true)
  assert.equal(e.state, 'IDLE')
  assert.equal(e.dissolve(5150), 0)
})

test('plate admission requires a continuous empty interval, rejects even a small uncertain foreground', () => {
  const gate = new CleanBackgroundGate(), empty = new Uint8ClampedArray(256)
  for (let t = 0; t < 1500; t += 100) assert.equal(gate.observe(empty, true, t), false)
  const uncertain = empty.slice()
  uncertain[100] = 26
  assert.equal(gate.observe(uncertain, true, 1500), false)
  assert.equal(gate.observe(empty, false, 1600), false)
  for (let t = 1700; t < 3200; t += 100) assert.equal(gate.observe(empty, true, t), false)
  assert.equal(gate.observe(empty, true, 3200), true)
  assert.equal(gate.observe(empty, true, 4000), false)
})
