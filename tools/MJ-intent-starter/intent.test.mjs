import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {classify,normalize} from './intent.mjs'
const model=JSON.parse(readFileSync(new URL('./model.json',import.meta.url),'utf8'))
test('accepts informal Vietnamese room request',()=>{
  assert.equal(classify(model,'vào phòng lab kiểu gì').intent,'enter_room')
})
test('ignores accents and harmless punctuation',()=>{
  assert.equal(normalize('BẬT CAMERA!?'),'bat camera')
})
test('returns no intent for empty or unseen features',()=>{
  assert.equal(classify(model,'').intent,'unknown')
  assert.equal(classify(model,'🦩').intent,'unknown')
})
test('can only predict a known intent or unknown',()=>{
  for (const text of ['rooms','__proto__','camera lỗi','book a hotel']) {
    assert.ok([...model.labels,'unknown'].includes(classify(model,text).intent))
  }
})
