import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `export * from './src/terminal/commands'; export * from './src/rooms/registry'; export * from './src/terminal/flow'`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})

const {
  runTerminalCommand,
  autocompleteCommand,
  ROOM_REGISTRY,
  resolveRoomTarget,
  isEnteringFlow,
  computeLoadingProgress,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

test('room registry exposes only active node_01 / vision', () => {
  assert.equal(ROOM_REGISTRY.length, 1)
  assert.equal(ROOM_REGISTRY[0].id, 'node_01')
  assert.equal(ROOM_REGISTRY[0].code, '01')
  assert.equal(ROOM_REGISTRY[0].path, 'node_01 / vision')
  assert.equal(resolveRoomTarget('').id, 'node_01')
  assert.equal(resolveRoomTarget('01').id, 'node_01')
  assert.equal(resolveRoomTarget('1').id, 'node_01')
  assert.equal(resolveRoomTarget('vision').id, 'node_01')
  assert.equal(resolveRoomTarget('nonexistent'), null)
})

test('whitelisted terminal commands, room selection, and bilingual language commands', () => {
  assert.equal(runTerminalCommand('help').kind, 'output')
  assert.match(runTerminalCommand('about').lines[0].text, /softlab/)
  assert.match(runTerminalCommand('ls').lines[1].text, /node_01 \/ vision/)
  assert.equal(runTerminalCommand('whoami').lines[0].text, 'guest')
  assert.equal(runTerminalCommand('clear').kind, 'clear')
  assert.equal(runTerminalCommand('exit').kind, 'output')
  assert.equal(runTerminalCommand('secret').kind, 'output')
  assert.ok(runTerminalCommand('date').lines[0].text.length > 0)

  // Language commands
  const listLang = runTerminalCommand('language')
  assert.equal(listLang.kind, 'output')
  assert.equal(runTerminalCommand('lang').kind, 'output')
  const switchVi = runTerminalCommand('lang vi')
  assert.equal(switchVi.kind, 'set-lang')
  assert.equal(switchVi.lang, 'vi')
  const switchEn = runTerminalCommand('lang en')
  assert.equal(switchEn.kind, 'set-lang')
  assert.equal(switchEn.lang, 'en')

  // Room selection commands
  assert.equal(runTerminalCommand('enterroom').kind, 'room-selector')
  assert.equal(runTerminalCommand('enterroom 01').roomId, 'node_01')
  assert.equal(runTerminalCommand('enterroom vision').roomId, 'node_01')
  assert.equal(runTerminalCommand('enter').roomId, 'node_01')
  assert.equal(runTerminalCommand('enter vision').roomId, 'node_01')
  assert.equal(runTerminalCommand('01', 'en', true).roomId, 'node_01')
  assert.equal(runTerminalCommand('vision', 'vi', true).roomId, 'node_01')
  assert.equal(runTerminalCommand('back', 'en', true).kind, 'back')

  const invalidNode = runTerminalCommand('enter mars')
  assert.equal(invalidNode.kind, 'output')
  assert.equal(invalidNode.lines[0].tone, 'error')

  const unknownCmd = runTerminalCommand('rm -rf /')
  assert.equal(unknownCmd.kind, 'output')
  assert.equal(unknownCmd.lines[0].tone, 'error')
  assert.match(unknownCmd.lines[0].text, /command not found/)
})

test('terminal autocomplete completes commands, languages, and room targets', () => {
  assert.equal(autocompleteCommand('he'), 'help')
  assert.equal(autocompleteCommand('enterr'), 'enterroom')
  assert.equal(autocompleteCommand('enterroom v'), 'enterroom vision')
  assert.equal(autocompleteCommand('enter v'), 'enter vision')
  assert.equal(autocompleteCommand('lang v'), 'lang vi')
  assert.equal(autocompleteCommand('sec'), 'secret')
})

test('loading flow state machine computes progress and entry lock states cleanly', () => {
  assert.equal(isEnteringFlow('TERMINAL'), false)
  assert.equal(isEnteringFlow('ROOM_SELECTION'), false)
  assert.equal(isEnteringFlow('LOADING'), true)
  assert.equal(isEnteringFlow('SIMULATED_WARNINGS'), true)
  assert.equal(isEnteringFlow('RECOVERY'), true)
  assert.equal(isEnteringFlow('ACCESS_GRANTED'), true)
  assert.equal(isEnteringFlow('LOAD_ERROR'), true)
  assert.equal(isEnteringFlow('ROOM_ACTIVE'), false)

  assert.equal(computeLoadingProgress('LOADING', 2, 0, false), 32)
  assert.equal(computeLoadingProgress('SIMULATED_WARNINGS', 4, 0, false), 64)
  assert.equal(computeLoadingProgress('RECOVERY', 4, 4, false), 96)
  assert.equal(computeLoadingProgress('RECOVERY', 4, 4, true), 100)
  assert.equal(computeLoadingProgress('ACCESS_GRANTED', 4, 4, true), 100)
  assert.equal(computeLoadingProgress('ROOM_ACTIVE', 4, 4, true), 100)
})
