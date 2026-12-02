import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/terminal/commands';
      export * from './src/rooms/registry';
      export * from './src/transition/types';
      export * from './src/transition/ErrorFlood';
      export * from './src/transition/GlitchEffect';
      export * from './src/transition/PhysicsCollapse';
      export * from './src/transition/AdaptiveQuality';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})

const {
  runTerminalCommand,
  autocompleteCommand,
  getInlineSuggestion,
  ROOM_REGISTRY,
  ACTIVE_ROOMS,
  resolveRoomTarget,
  getRoom,
  isTransitionRunning,
  isTerminalVisiblePhase,
  isSceneMountedPhase,
  phaseAtElapsedMs,
  computeFloodLineCount,
  generateOverloadLogs,
  computeAcceleratedFloodVisibleCount,
  corruptLineText,
  computeGlitchFrame,
  VoxelCollapseSimulation,
  computeAdaptiveQuality,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

test('room registry exposes active node_01 / workspace and offline node_02 / personal', () => {
  assert.equal(ACTIVE_ROOMS.length, 1)
  assert.equal(ACTIVE_ROOMS[0].id, 'node_01')
  assert.equal(ROOM_REGISTRY.length, 2)
  assert.equal(ROOM_REGISTRY[0].shortPath, '01 / workspace')
  assert.equal(ROOM_REGISTRY[0].status, 'active')
  assert.equal(ROOM_REGISTRY[1].shortPath, '02 / personal')
  assert.equal(ROOM_REGISTRY[1].status, 'offline')

  assert.equal(resolveRoomTarget('').id, 'node_01')
  assert.equal(resolveRoomTarget('01').id, 'node_01')
  assert.equal(resolveRoomTarget('1').id, 'node_01')
  assert.equal(resolveRoomTarget('workspace').id, 'node_01')
  assert.equal(resolveRoomTarget('vision').id, 'node_01')
  assert.equal(resolveRoomTarget('personal').id, 'node_02')
  assert.equal(resolveRoomTarget('02').id, 'node_02')
  assert.equal(resolveRoomTarget('nonexistent'), null)
})

test('terminal V2 command registry handles joinroom, cd, rooms, history, neofetch, and offline room guard', () => {
  assert.equal(runTerminalCommand('help').kind, 'output')
  assert.match(runTerminalCommand('about').lines[0].text, /softlab/)
  assert.match(runTerminalCommand('ls').lines[1].text, /01 \/ workspace/)
  assert.match(runTerminalCommand('rooms').lines[2].text, /02 \/ personal/)
  assert.equal(runTerminalCommand('whoami').lines[0].text, 'guest@softlab')
  assert.equal(runTerminalCommand('clear').kind, 'clear')
  assert.equal(runTerminalCommand('exit').kind, 'output')
  assert.equal(runTerminalCommand('secret').kind, 'output')
  assert.ok(runTerminalCommand('date').lines[0].text.length > 0)

  const neofetch = runTerminalCommand('neofetch')
  assert.equal(neofetch.kind, 'output')
  assert.ok(neofetch.lines.some(l => l.text.includes('casablanca')))

  const emptyHist = runTerminalCommand('history', 'en', false, [])
  assert.equal(emptyHist.kind, 'output')
  const populatedHist = runTerminalCommand('history', 'en', false, ['ls', 'joinroom 01'])
  assert.ok(populatedHist.lines.some(l => l.text.includes('joinroom 01')))

  // Language commands
  assert.equal(runTerminalCommand('language').kind, 'output')
  assert.equal(runTerminalCommand('lang').kind, 'output')
  const switchVi = runTerminalCommand('lang vi')
  assert.equal(switchVi.kind, 'set-lang')
  assert.equal(switchVi.lang, 'vi')
  const switchEn = runTerminalCommand('lang en')
  assert.equal(switchEn.kind, 'set-lang')
  assert.equal(switchEn.lang, 'en')

  // Unified room navigation commands
  assert.equal(runTerminalCommand('enterroom').kind, 'room-selector')
  assert.equal(runTerminalCommand('enterroom 01').roomId, 'node_01')
  assert.equal(runTerminalCommand('enterroom workspace').roomId, 'node_01')
  assert.equal(runTerminalCommand('enterroom vision').roomId, 'node_01')
  assert.equal(runTerminalCommand('joinroom').roomId, 'node_01')
  assert.equal(runTerminalCommand('joinroom 01').roomId, 'node_01')
  assert.equal(runTerminalCommand('joinroom workspace').roomId, 'node_01')
  assert.equal(runTerminalCommand('cd workspace').roomId, 'node_01')
  assert.equal(runTerminalCommand('enter').roomId, 'node_01')
  assert.equal(runTerminalCommand('enter vision').roomId, 'node_01')
  assert.equal(runTerminalCommand('01', 'en', true).roomId, 'node_01')
  assert.equal(runTerminalCommand('workspace', 'vi', true).roomId, 'node_01')
  assert.equal(runTerminalCommand('back', 'en', true).kind, 'back')

  // Offline node_02 / personal must NEVER navigate
  const offlineCd = runTerminalCommand('cd personal')
  assert.equal(offlineCd.kind, 'output')
  assert.equal(offlineCd.lines[0].tone, 'amber')
  assert.match(offlineCd.lines[0].text, /OFFLINE/)

  const offlineJoin = runTerminalCommand('joinroom 02')
  assert.equal(offlineJoin.kind, 'output')
  assert.equal(offlineJoin.lines[0].tone, 'amber')

  const invalidNode = runTerminalCommand('enter mars')
  assert.equal(invalidNode.kind, 'output')
  assert.equal(invalidNode.lines[0].tone, 'error')

  const typoCmd = runTerminalCommand('joinroo')
  assert.equal(typoCmd.kind, 'output')
  assert.equal(typoCmd.lines[0].tone, 'error')
  assert.match(typoCmd.lines[1].text, /joinroom/)
})

test('terminal autocomplete and inline suggestion complete commands, languages, and room targets', () => {
  assert.equal(autocompleteCommand('he'), 'help')
  assert.equal(autocompleteCommand('join'), 'joinroom')
  assert.equal(autocompleteCommand('neo'), 'neofetch')
  assert.equal(autocompleteCommand('enterr'), 'enterroom')
  assert.equal(autocompleteCommand('enterroom v'), 'enterroom vision')
  assert.equal(autocompleteCommand('joinroom w'), 'joinroom workspace')
  assert.equal(autocompleteCommand('cd p'), 'cd personal')
  assert.equal(autocompleteCommand('enter v'), 'enter vision')
  assert.equal(autocompleteCommand('lang v'), 'lang vi')
  assert.equal(autocompleteCommand('sec'), 'secret')
  assert.equal(getInlineSuggestion('join'), 'room')
})

test('transition state machine maps timeline phases and visibility cleanly', () => {
  assert.equal(isTransitionRunning('idle'), false)
  assert.equal(isTransitionRunning('connecting'), true)
  assert.equal(isTransitionRunning('overload'), true)
  assert.equal(isTransitionRunning('glitch'), true)
  assert.equal(isTransitionRunning('collapse'), true)
  assert.equal(isTransitionRunning('reveal'), true)
  assert.equal(isTransitionRunning('completed'), false)

  assert.equal(isTerminalVisiblePhase('idle'), true)
  assert.equal(isSceneMountedPhase('connecting'), true)
  assert.equal(isSceneMountedPhase('idle'), false)

  assert.equal(phaseAtElapsedMs(100), 'connecting')
  assert.equal(phaseAtElapsedMs(900), 'overload')
  assert.equal(phaseAtElapsedMs(2000), 'glitch')
  assert.equal(phaseAtElapsedMs(3000), 'collapse')
  assert.equal(phaseAtElapsedMs(4300), 'reveal')
  assert.equal(phaseAtElapsedMs(5000), 'completed')
})

test('error flood and glitch helpers scale line budgets and corrupt text deterministically', () => {
  const desktopCount = computeFloodLineCount({
    viewportHeight: 900,
    terminalBodyHeight: 440,
    fontSizePx: 14,
    lineHeightPx: 21,
    isMobile: false,
  })
  assert.ok(desktopCount >= 36 && desktopCount <= 100)

  const logs = generateOverloadLogs(desktopCount, 'en')
  assert.equal(logs.length, desktopCount)
  assert.equal(logs[logs.length - 1].level, 'fatal')
  assert.ok(computeAcceleratedFloodVisibleCount(0.5, logs.length) < computeAcceleratedFloodVisibleCount(0.95, logs.length))

  const glitched = corruptLineText('terminal boundary corrupted', 0.8, 3, 2)
  assert.equal(glitched.length, 'terminal boundary corrupted'.length)
  const frame = computeGlitchFrame(0.6, 5)
  assert.ok(typeof frame.jitterX === 'number' && typeof frame.chromaPx === 'number')
})

test('voxel collapse physics releases bottom-up, simulates gravity and bounces, and clears debris', () => {
  const quality = computeAdaptiveQuality(760, 520)
  assert.ok(quality.voxelCount >= 200)

  const sim = new VoxelCollapseSimulation({
    cols: 12,
    rows: 10,
    worldCenterX: 0,
    worldCenterY: 0,
    worldW: 4,
    worldH: 3,
    frontZ: 0,
    cellW: 4 / 12,
    cellH: 3 / 10,
    cellD: 0.25,
    floorY: -3.2,
    durationSec: 2.2,
  })

  // Bottom row releases before top row
  const topRelease = sim.releaseAt[0]
  const bottomRelease = sim.releaseAt[(10 - 1) * 12]
  assert.ok(bottomRelease <= topRelease)

  let remaining = sim.count
  for (let i = 0; i < 150; i++) {
    remaining = sim.step(1 / 60)
  }
  assert.ok(remaining < sim.count)
  assert.ok(getRoom('node_01').status === 'active')
})
