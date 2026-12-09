import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/camera/vision/hands'
      export * from './src/camera/vision/gesture/index'
      export * from './src/camera/vision/ghost/protocol'
      export * from './src/core/index'
      export * from './src/core/ghostIntegration'
      export { executeDevCommand } from './src/rooms/node_01/vision/workspaces/devTerminalEngine'
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})

const {
  HandCounts,
  GestureProtocolRuntime,
  createDefaultGestureRegistry,
  GhostProtocol,
  createCoreEngine,
  softlabCore,
  registerGhostCoreModule,
  executeDevCommand,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

const poses = JSON.parse(await readFile(new URL('./hand-fixtures.json', import.meta.url), 'utf8'))

function makeHand(name = 'count2', { label = 'Right', score = 0.96, dx = 0, dy = 0, scale = 1 } = {}) {
  const points = poses[name].map(([x, y]) => ({
    x: 0.5 + dx + scale * (x - 0.5),
    y: 0.5 + dy + scale * (y - 0.5),
  }))
  return new HandCounts().read([{ points, label, score }], 1)[0]
}

test('SGP-001 POINTER detects extended index finger without firing unrelated commands; SGP-003 HELLO is reserved', () => {
  const core = createCoreEngine()
  let dispatched = 0
  core.commands.register({
    id: 'vision.ghost',
    description: 'Ghost',
    execute: () => { dispatched++; return { ok: true, code: 'OK', message: 'ok' } },
  })

  // Ghost ineligible -> SGP-001 POINTER activates cleanly, zero command dispatches
  const rt = new GestureProtocolRuntime({ core, isGhostEligible: () => false })
  const snap = rt.observe([makeHand('count2')], 1, 1000)
  assert.equal(snap.activeId, 'SGP-001')
  assert.equal(snap.phase, 'DETECTED')
  assert.equal(dispatched, 0)

  // SGP-003 HELLO is registered but disabled/reserved
  const hello = rt.registry.get('SGP-003')
  assert.ok(hello)
  assert.equal(hello.enabled, false)
})

test('SGP-002 GHOST executes full lifecycle through Core Engine V1 and rejects incorrect/unstable/low-confidence poses', () => {
  const core = createCoreEngine()
  const protocol = new GhostProtocol()
  let bgReady = true

  core.events.emit('room.enter', 'room', { roomId: 'node_01', attempt: 1 }, { timestamp: 0 })
  core.events.emit('camera.started', 'vision', { facing: 'user', width: 1280, height: 720 }, { timestamp: 10 })
  registerGhostCoreModule(core, {
    getState: () => protocol.state,
    isBackgroundReady: () => bgReady,
    activateProgrammatic: now => protocol.activate(now, bgReady),
    deactivateProgrammatic: now => { protocol.cancel(now); return true },
  })

  const rt = new GestureProtocolRuntime({ core, isGhostEligible: () => bgReady })

  // Incorrect gestures & low confidence never trigger SGP-002
  for (const bad of [
    makeHand('count0'),
    makeHand('count3'),
    makeHand('count5'),
    makeHand('count2', { score: 0.4 }),
  ]) {
    const s = rt.observe([bad], 1, 100)
    assert.equal(s.activeId, null)
    assert.equal(s.phase, 'IDLE')
  }

  // Unstable rapid jitter rejected by validator
  rt.observe([makeHand('count2', { dx: 0 })], 1, 200)
  const unstable = rt.observe([makeHand('count2', { dx: 0.45 })], 1, 216)
  assert.notEqual(unstable.phase, 'EXECUTED')
  rt.reset()

  // Valid 5-second monotonic hold -> DETECTED -> CHARGING -> CONFIRMED -> EXECUTED -> COOLDOWN
  const seenPhases = new Set()
  for (let t = 1000; t <= 6000; t += 100) {
    const s = rt.observe([makeHand('count2')], 1, t)
    seenPhases.add(s.phase)
  }
  assert.ok(seenPhases.has('DETECTED'))
  assert.ok(seenPhases.has('CHARGING'))
  assert.ok(seenPhases.has('COOLDOWN'))
  assert.equal(protocol.state, 'GHOST_ACTIVE')
  assert.equal(core.state.getState().ghostActive, true)
  assert.ok(core.logger.list().some(e => e.type === 'vision.ghost.activated'))
})

test('Interrupted hold, tracking loss, and frame-rate variation (15/30/60 FPS) behave deterministically', () => {
  // 1) Interrupted hold at 4.2s resets cleanly
  {
    const core = createCoreEngine()
    const rt = new GestureProtocolRuntime({ core, isGhostEligible: () => true })
    for (let t = 0; t <= 4200; t += 100) rt.observe([makeHand('count2')], 1, t)
    assert.equal(rt.getSnapshot(4200).phase, 'CHARGING')
    rt.observe([makeHand('count0')], 1, 4300)
    assert.notEqual(rt.getSnapshot(4300).activeId, 'SGP-002')
  }

  // 2) Tracking loss > 350ms cancels active hold
  {
    const core = createCoreEngine()
    const rt = new GestureProtocolRuntime({ core, isGhostEligible: () => true })
    for (let t = 0; t <= 3500; t += 100) rt.observe([makeHand('count2')], 1, t)
    rt.tick(3900)
    assert.notEqual(rt.getSnapshot(3900).activeId, 'SGP-002')
  }

  // 3) Frame-rate invariance across 15 FPS, 30 FPS, 60 FPS
  for (const dt of [1000 / 15, 1000 / 30, 1000 / 60]) {
    const core = createCoreEngine()
    const rt = new GestureProtocolRuntime({ core, isGhostEligible: () => true })
    let confirmedAt = -1
    for (let t = 0; t <= 5200; t += dt) {
      const s = rt.observe([makeHand('count2')], 1, t)
      if (s.lastConfirmedId === 'SGP-002' && confirmedAt < 0) confirmedAt = t
    }
    assert.ok(confirmedAt >= 5000 && confirmedAt <= 5000 + dt + 1, `dt=${dt}, confirmedAt=${confirmedAt}`)
  }
})

test('Repeated activation is blocked until cooldown expires and pose is released; gesture conflict resolves by priority', () => {
  const core = createCoreEngine()
  let executions = 0
  core.commands.register({
    id: 'vision.ghost',
    description: 'Ghost',
    execute: () => { executions++; return { ok: true, code: 'OK', message: 'ok' } },
  })

  const rt = new GestureProtocolRuntime({ core, isGhostEligible: () => true })

  // First 5s hold triggers once
  for (let t = 0; t <= 5000; t += 100) rt.observe([makeHand('count2')], 1, t)
  assert.equal(executions, 1)

  // Holding continuously for another 6s without releasing MUST NOT re-trigger
  for (let t = 5100; t <= 11500; t += 100) rt.observe([makeHand('count2')], 1, t)
  assert.equal(executions, 1)

  // Release pose to re-arm, then hold another 5s -> triggers 2nd time
  rt.observe([], 1, 11600)
  for (let t = 12000; t <= 17000; t += 100) rt.observe([makeHand('count2')], 1, t)
  assert.equal(executions, 2)

  // Priority conflict: SGP-002 (priority 100) always wins over SGP-001 (priority 10) when Ghost is eligible
  const registry = createDefaultGestureRegistry({ isGhostEligible: () => true })
  assert.equal(registry.listEnabled()[0].id, 'SGP-002')
})

test('Camera shutdown, Room exit/re-entry, and DevTerminal ghost permission validation work cleanly', () => {
  softlabCore.reset()

  // DevTerminal `ghost on` routes cleanly to Core Router -> rejected when Room 01 / camera off (not bypassed)
  const ghostAction = executeDevCommand('ghost on', 'en', {
    cameraStatus: 'standby',
    modelStatus: 'idle',
    backend: 'idle',
    inferenceFps: 0,
    renderFps: 60,
    latencyMs: 0,
    stages: [],
  })
  assert.deepEqual(ghostAction, { type: 'ghost', action: 'activate' })
  const routed = softlabCore.router.dispatch('vision.ghost', { action: ghostAction.action, trigger: 'terminal' }, 'terminal')
  assert.equal(routed.ok, false)
  assert.match(routed.code, /NOT_FOUND|PERMISSION_DENIED/)

  // DevTerminal `gesture` command inspects protocol state
  const info = executeDevCommand('gesture', 'en', {
    cameraStatus: 'live',
    modelStatus: 'ready',
    backend: 'worker · wasm/cpu',
    inferenceFps: 24,
    renderFps: 60,
    latencyMs: 18,
    stages: [],
  })
  assert.equal(info.type, 'append')
  assert.ok(info.lines.some(l => l.text.includes('SGP-001 POINTER')))

  // Room exit / re-entry & camera shutdown reset runtime cleanly
  const core = createCoreEngine()
  const rt = new GestureProtocolRuntime({ core, isGhostEligible: () => true })
  for (let cycle = 1; cycle <= 5; cycle++) {
    core.events.emit('room.enter', 'room', { roomId: 'node_01', attempt: cycle }, { timestamp: cycle * 2000 })
    core.events.emit('camera.started', 'vision', { facing: 'user', width: 1280, height: 720 }, { timestamp: cycle * 2000 + 10 })
    rt.observe([makeHand('count2')], 1, cycle * 2000 + 50)
    assert.equal(rt.getSnapshot(cycle * 2000 + 50).activeId, 'SGP-002')
    core.events.emit('camera.stopped', 'vision', { reason: 'exit' }, { timestamp: cycle * 2000 + 100 })
    core.events.emit('room.exit', 'room', { roomId: 'node_01' }, { timestamp: cycle * 2000 + 110 })
    rt.reset()
    assert.equal(rt.getSnapshot(cycle * 2000 + 120).phase, 'IDLE')
    assert.equal(core.state.getState().cameraLive, false)
  }
})
