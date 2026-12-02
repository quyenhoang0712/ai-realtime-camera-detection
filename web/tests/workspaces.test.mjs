import test from 'node:test'
import assert from 'node:assert/strict'
import { INTERACTIVE_LIST, INTERACTIVE_REGISTRY } from '../src/rooms/node_01/vision/interactions.ts'
import {
  autocompleteDevCommand,
  executeDevCommand,
} from '../src/rooms/node_01/vision/workspaces/devTerminalEngine.ts'

test('interactive registry contains the active studio’s bilingual objects with valid workspaces', () => {
  const activeIds = INTERACTIVE_LIST.map(item => item.id).sort()
  assert.deepEqual(activeIds, [
    'bookshelf', 'clock', 'coffee', 'compute_node', 'hidden_archive', 'lighting_bar',
    'lighting_lamp', 'macbook', 'main_computer', 'notebook', 'speakers',
  ])
  for (const item of INTERACTIVE_LIST) {
    assert.equal(INTERACTIVE_REGISTRY[item.id], item)
    assert.ok(item.name.en.length > 0 && item.name.vi.length > 0)
    assert.ok(item.tooltip.en.length > 0 && item.tooltip.vi.length > 0)
    assert.equal(item.anchor.length, 3)
  }
  assert.equal(INTERACTIVE_REGISTRY.hidden_archive.workspace, 'hidden_archive')
  assert.equal(INTERACTIVE_REGISTRY.compute_node.workspace, 'vehicle_vision')
})

test('dev terminal engine handles whitelisted commands, blocks arbitrary commands, and autocompletes', () => {
  const snapshot = {
    cameraStatus: 'idle',
    modelStatus: 'idle',
    backend: 'idle',
    inferenceFps: 0,
    renderFps: 60,
    latencyMs: 0,
    stages: [{ label: 'Camera Input', detail: 'idle', state: 'idle' }],
  }

  assert.equal(autocompleteDevCommand('pip'), 'pipeline')
  assert.equal(executeDevCommand('clear', 'en', snapshot).type, 'clear')
  assert.equal(executeDevCommand('exit', 'vi', snapshot).type, 'exit')

  const models = executeDevCommand('models', 'en', snapshot)
  assert.equal(models.type, 'append')
  assert.ok(models.lines.some(l => l.text.includes('MediaPipe HandLandmarker')))
  assert.ok(models.lines.some(l => l.text.includes('YOLO11n')))

  const blocked = executeDevCommand('rm -rf /', 'en', snapshot)
  assert.equal(blocked.type, 'append')
  assert.ok(blocked.lines[0].text.includes('not in sandbox whitelist'))
})
