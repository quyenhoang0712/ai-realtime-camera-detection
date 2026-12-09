import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/core/index'
      export * from './src/core/ghostIntegration'
      export * from './src/camera/vision/ghost/protocol'
      export { runTerminalCommand } from './src/terminal/executor'
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})

const {
  createCoreEngine,
  softlabCore,
  registerGhostCoreModule,
  GhostProtocol,
  runTerminalCommand,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

test('Core EventBus dispatches typed events, supports subscribe/unsubscribe, and isolates listener errors', () => {
  const core = createCoreEngine()
  const received = []
  let errorsCaught = 0
  const coreWithErr = createCoreEngine({ onError: () => { errorsCaught++ } })

  const unsub = core.events.on('system.ready', e => received.push(e))
  const emitted = core.events.emit('system.ready', 'system', { version: '2.0', mode: 'native' }, { timestamp: 1000 })
  assert.equal(emitted.type, 'system.ready')
  assert.equal(emitted.source, 'system')
  assert.equal(emitted.timestamp, 1000)
  assert.equal(received.length, 1)
  assert.equal(core.state.getState().systemReady, true)

  unsub()
  core.events.emit('system.ready', 'system', { version: '2.0', mode: 'native' }, { timestamp: 2000 })
  assert.equal(received.length, 1)

  // Error isolation: throwing subscriber must not break healthy subscriber
  const healthy = []
  coreWithErr.events.on('room.enter', () => { throw new Error('boom') })
  coreWithErr.events.on('room.enter', e => healthy.push(e.payload.roomId))
  coreWithErr.events.emit('room.enter', 'room', { roomId: 'node_01', attempt: 1 })
  assert.equal(errorsCaught, 1)
  assert.deepEqual(healthy, ['node_01'])
})

test('Core EventBus enforces duplicate suppression, recursion guard, flood cap, and privacy sanitization', () => {
  const core = createCoreEngine({ maxLogEntries: 20 })

  // Duplicate suppression
  const first = core.events.emit('camera.started', 'vision', { facing: 'user', width: 1280, height: 720 }, { dedupeKey: 'cam:start', dedupeWindowMs: 500, timestamp: 1000 })
  const dup = core.events.emit('camera.started', 'vision', { facing: 'user', width: 1280, height: 720 }, { dedupeKey: 'cam:start', dedupeWindowMs: 500, timestamp: 1200 })
  const afterWindow = core.events.emit('camera.started', 'vision', { facing: 'user', width: 1280, height: 720 }, { dedupeKey: 'cam:start', dedupeWindowMs: 500, timestamp: 1600 })
  assert.ok(first)
  assert.equal(dup, null)
  assert.ok(afterWindow)

  // Recursion guard
  let depthRuns = 0
  core.events.on('terminal.command.executed', () => {
    depthRuns++
    core.events.emit('terminal.command.executed', 'terminal', { command: 'loop', ok: true, source: 'root' }, { timestamp: 2000 })
  })
  core.events.emit('terminal.command.executed', 'terminal', { command: 'loop', ok: true, source: 'root' }, { timestamp: 2000 })
  assert.ok(depthRuns <= 6)

  // Privacy sanitization & bounded logger
  const dirtyPayload = { goal: 'observe', action: 'look', animation: 'idle', landmarks: [1, 2, 3], bitmap: 'raw' }
  const logged = core.events.emit('pip.action.selected', 'pip', dirtyPayload, { timestamp: 3000 })
  assert.equal('landmarks' in logged.payload, false)
  assert.equal('bitmap' in logged.payload, false)
  assert.ok(core.logger.size() <= 20)

  // Read-only PIP view has no emit method
  assert.equal('emit' in core.readOnlyEvents, false)
})

test('Core CommandRegistry & CommandRouter validate commands, payloads, permissions, and duplicate execution', () => {
  const core = createCoreEngine()
  assert.equal(core.router.dispatch('missing.cmd', {}, 'terminal').code, 'NOT_FOUND')

  let runs = 0
  core.commands.register({
    id: 'test.action',
    description: 'Test command',
    permissions: ['vision.camera'],
    dedupeMs: 300,
    validate: v => Boolean(v && typeof v === 'object' && typeof v.flag === 'boolean'),
    execute: () => {
      runs++
      return { ok: true, code: 'OK', message: 'done' }
    },
  })

  // Invalid payload rejected
  assert.equal(core.router.dispatch('test.action', { flag: 'nope' }, 'terminal', 1000).code, 'INVALID_PAYLOAD')
  // Permission denied when camera offline
  assert.equal(core.router.dispatch('test.action', { flag: true }, 'terminal', 1000).code, 'PERMISSION_DENIED')

  // Bring camera live -> succeeds
  core.events.emit('camera.started', 'vision', { facing: 'user', width: 640, height: 480 }, { timestamp: 1100 })
  assert.equal(core.router.dispatch('test.action', { flag: true }, 'terminal', 1200).code, 'OK')
  assert.equal(runs, 1)

  // Duplicate within 300ms suppressed
  assert.equal(core.router.dispatch('test.action', { flag: true }, 'terminal', 1300).code, 'DUPLICATE_IGNORED')
  assert.equal(runs, 1)
})

test('Ghost vertical integration routes gesture & Terminal commands through Core Router with permission checks', () => {
  const core = createCoreEngine()
  const protocol = new GhostProtocol()
  let bgReady = false

  const controller = {
    getState: () => protocol.state,
    isBackgroundReady: () => bgReady,
    activateProgrammatic: now => protocol.activate(now, bgReady),
    deactivateProgrammatic: now => {
      if (protocol.state === 'IDLE') return false
      protocol.cancel(now)
      return true
    },
  }

  registerGhostCoreModule(core, controller, 'vision:ghost')

  // Blocked when not in Room 01 or camera off
  assert.equal(core.router.dispatch('vision.ghost', { action: 'activate', trigger: 'terminal' }, 'terminal', 1000).code, 'PERMISSION_DENIED')

  // Enter Room 01 + start camera, but background plate not captured yet -> still blocked
  core.events.emit('room.enter', 'room', { roomId: 'node_01', attempt: 1 }, { timestamp: 1100 })
  core.events.emit('camera.started', 'vision', { facing: 'user', width: 1280, height: 720 }, { timestamp: 1200 })
  assert.equal(core.router.dispatch('vision.ghost', { action: 'activate', trigger: 'terminal' }, 'terminal', 1300).code, 'PERMISSION_DENIED')

  // Background plate ready -> gesture.detected triggers Router -> Ghost Controller -> State -> Event Logger
  bgReady = true
  core.events.emit(
    'gesture.detected',
    'vision',
    { gesture: 'index_hold', handLabel: 'Right', state: 'GHOST_ACTIVE', progress: 1 },
    { timestamp: 2000 },
  )
  assert.equal(protocol.state, 'GHOST_ACTIVE')
  assert.equal(core.state.getState().ghostActive, true)
  assert.ok(core.logger.list().some(e => e.type === 'vision.ghost.activated' && e.payload.trigger === 'gesture'))

  // Deactivate via Terminal through Router
  const off = core.router.dispatch('vision.ghost', { action: 'deactivate', trigger: 'terminal' }, 'terminal', 2600)
  assert.equal(off.ok, true)
  assert.equal(protocol.state, 'IDLE')
  assert.equal(core.state.getState().ghostActive, false)
  assert.ok(core.logger.list().some(e => e.type === 'vision.ghost.deactivated' && e.payload.trigger === 'terminal'))

  // Terminal executor `ghost status` routes cleanly without crashing when singleton has no active room
  softlabCore.reset()
  const res = runTerminalCommand('ghost status', 'en')
  assert.equal(res.kind, 'output')
  assert.match(res.lines[0].text, /ghost: IDLE/i)
})

test('Lifecycle cleanup prevents listener or command accumulation across 10 repeated Room 01 enter/exit cycles', () => {
  const core = createCoreEngine()
  const baseListeners = core.events.listenerCount()

  for (let i = 1; i <= 10; i++) {
    const protocol = new GhostProtocol()
    core.events.emit('room.enter', 'room', { roomId: 'node_01', attempt: i }, { timestamp: i * 1000 })
    registerGhostCoreModule(
      core,
      {
        getState: () => protocol.state,
        isBackgroundReady: () => true,
        activateProgrammatic: now => protocol.activate(now, true),
        deactivateProgrammatic: now => { protocol.cancel(now); return true },
      },
      'vision:ghost',
    )
    assert.equal(core.commands.has('vision.ghost'), true)

    core.events.emit('room.exit', 'room', { roomId: 'node_01' }, { timestamp: i * 1000 + 500 })
    core.lifecycle.disposeScope('vision:ghost')
    assert.equal(core.commands.has('vision.ghost'), false)
    assert.equal(core.events.listenerCount(), baseListeners)
    assert.equal(core.state.getState().activeRoom, null)
  }
})
