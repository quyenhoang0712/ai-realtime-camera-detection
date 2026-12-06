import {readFileSync} from 'node:fs'
import {classify} from './intent.mjs'
const model=JSON.parse(readFileSync(new URL('./model.json',import.meta.url),'utf8'))
const text=process.argv.slice(2).join(' ')
if (!text.trim()) {
  console.error('node predict.mjs "vào phòng lab kiểu gì"')
  process.exitCode=1
} else console.log(JSON.stringify(classify(model,text),null,2))
