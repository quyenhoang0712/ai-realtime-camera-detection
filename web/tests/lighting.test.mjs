import assert from 'node:assert/strict'
import test from 'node:test'
import { localDaypart } from '../src/scene/lighting.ts'

test('Auto uses local hours, including the minutes before each change and midnight', () => {
  for (const [hour, minute, expected] of [
    [0, 0, 'night'], [5, 59, 'night'], [6, 0, 'morning'], [9, 59, 'morning'],
    [10, 0, 'day'], [16, 59, 'day'], [17, 0, 'sunset'], [18, 59, 'sunset'],
    [19, 0, 'night'], [23, 59, 'night'],
  ]) {
    assert.equal(localDaypart(new Date(2026, 4, 10, hour, minute)), expected)
  }
})
