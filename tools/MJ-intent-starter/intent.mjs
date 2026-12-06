// Shared by training and browser inference. No network, DOM or Node APIs.
export function normalize(text) {
  return String(text).slice(0, 300).toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ').trim()
}

export function features(text) {
  const words = normalize(text).split(' ').filter(Boolean)
  const f = new Map()
  for (const word of words) {
    f.set('w:'+word, 2)
    const bounded = '^'+word+'$'
    for (const n of [3, 4]) {
      for (let i=0; i+n<=bounded.length; i++) f.set('c:'+bounded.slice(i,i+n), 1)
    }
  }
  return f
}

export function classify(model, text) {
  const f = [...features(text)]
  const known = f.filter(([key]) => Object.hasOwn(model.weights, key))
  const fallback = {intent:'unknown', score:0}
  if (!known.length || known.length / f.length < model.minCoverage) return fallback
  const scores = model.prior.slice()
  for (const [key, weight] of known) {
    model.weights[key].forEach((x,i) => { scores[i] += weight*x })
  }
  // Average evidence keeps repeated character fragments from making scores too extreme.
  const evidence = scores.map((x,i) => (x-model.prior[i]) / Math.sqrt(known.length) + model.prior[i])
  const max = Math.max(...evidence)
  const totals = evidence.map(x=>Math.exp(x-max))
  const denom = totals.reduce((a,b)=>a+b,0)
  const ranked = totals.map((x,i)=>({i, p:x/denom})).sort((a,b)=>b.p-a.p)
  const [first, second] = ranked
  const accepted = first.p >= model.minScore && first.p-second.p >= model.minMargin
  return {intent:accepted ? model.labels[first.i] : 'unknown', score:Number(first.p.toFixed(3))}
}
