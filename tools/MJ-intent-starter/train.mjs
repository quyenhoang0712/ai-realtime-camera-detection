import {readFileSync,writeFileSync} from 'node:fs'
import {classify,features,normalize} from './intent.mjs'

const load = filename => readFileSync(new URL(filename,import.meta.url),'utf8').trim().split(/\r?\n/).map((line,i)=>{
  const [intent,text] = line.split('\t')
  if (!intent || !normalize(text ?? '')) throw new Error(filename+': invalid row '+(i+1))
  return {intent,text}
})
const train = load('./train.tsv')
const test = load('./test.tsv')
const labels = [...new Set(train.map(r=>r.intent))].sort()
if (labels.length < 2 || labels.includes('unknown')) throw new Error('Use at least two train labels; unknown is reserved.')
const seen = new Set()
for (const r of [...train,...test]) {
  const k = normalize(r.text)
  if (seen.has(k)) throw new Error('Duplicate normalized text (train or test): '+r.text)
  seen.add(k)
}
if(test.some(r=>r.intent!=='unknown'&&!labels.includes(r.intent))) throw new Error('Unknown test label.')

const vocab = new Set()
const totals = labels.map(()=>0), rows = labels.map(()=>0), counts = labels.map(()=>new Map())
for (const {intent,text} of train) {
  const i=labels.indexOf(intent)
  rows[i]++
  for (const [f,n] of features(text)) {
    vocab.add(f)
    counts[i].set(f,(counts[i].get(f)??0)+n)
    totals[i]+=n
  }
}
const weights = Object.fromEntries([...vocab].sort().map(f => [
  f, counts.map((c,i)=>Number(Math.log(((c.get(f)??0)+1)/(totals[i]+vocab.size)).toFixed(5)))
]))
const model = {format:'mj-intent-nb-v1',labels,weights,prior:rows.map(n=>Math.log(n/train.length)),
  minScore:0.42,minMargin:0.12,minCoverage:0.32}
writeFileSync(new URL('./model.json',import.meta.url),JSON.stringify(model)+'\n')
const results = test.map(r=>({...r,...{prediction:classify(model,r.text)}}))
const known = results.filter(r=>r.intent!=='unknown'), unknown=results.filter(r=>r.intent==='unknown')
const correct=rs=>rs.filter(r=>r.intent===r.prediction.intent).length
const metrics={trainRows:train.length,testRows:test.length,knownCorrect:correct(known),knownTotal:known.length,
  unknownRejected:correct(unknown),unknownTotal:unknown.length,results}
writeFileSync(new URL('./evaluation.json',import.meta.url),JSON.stringify(metrics,null,2)+'\n')
console.log(JSON.stringify({...metrics,results:undefined}))
