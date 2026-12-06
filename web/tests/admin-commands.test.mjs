import assert from 'node:assert/strict'
import test from 'node:test'
import { adminCommands, parseAdminCommand } from '../src/admin/commands.ts'

test('root commands resolve only complete, registered words', () => {
  for (const command of adminCommands) assert.equal(parseAdminCommand(command)?.command, command)
  assert.deepEqual(parseAdminCommand('  LOGS  '), { command: 'logs', page: 'errors' })
  for (const input of ['', 'help extra', 'unknown', 'overview\nrefresh']) assert.equal(parseAdminCommand(input), null)
})
