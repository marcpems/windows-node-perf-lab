'use strict'
const fs = require('node:fs')
const assert = require('node:assert/strict')
const median = a => {
  a = [...a].sort((a,b) => a-b)
  return (a[(a.length-1)>>1] + a[a.length>>1]) / 2
}
for (const file of process.argv.slice(2)) {
  const { arch, diagnostic, pairs, checks } = JSON.parse(fs.readFileSync(file))
  const keys = [...new Set(pairs.map(p => p.key))]
  assert.equal(pairs.length, 72)
  assert.equal(checks, pairs.length + 15)
  console.log(arch, 'pairs', pairs.length, 'checks', checks)
  for (const key of ['query', 'explicit']) for (const lazy of [false,true]) {
    const data = diagnostic.filter(d => d.key === key && d.lazy === lazy)
    assert.equal(data.length, key === 'query' ? 4 : 1)
    const sum = k => data.reduce((a,d) => {
      for (const [label,v] of Object.entries(d[k])) a[label] = Math.round(((a[label]||0) + v)*1000)/1000
      return a
    }, {})
    console.log(key, lazy ? 'lazy':'stock', JSON.stringify({ calls: sum('calls'), ms: sum('ms'), ticks: sum('ticks') }))
  }
  for (const key of keys) {
    const p = pairs.filter(v => v.key === key)
    for (const lazySlot of [0,1]) for (const lazyFirst of [true,false]) {
      assert.equal(p.filter(v => v.lazySlot === lazySlot && v.lazyFirst === lazyFirst).length, 3)
    }
    const diff = p.map(v => v.stock-v.lazy).sort((a,b) => a-b)
    const stats = [median(p.map(v=>v.stock)), median(p.map(v=>v.lazy)), median(diff),
      median(p.map(v=>100*(1-v.lazy/v.stock))), diff.filter(v=>v>0).length,
      diff[2],diff[9]]
    console.log(key, ...stats.map(x => x.toFixed(2)))
  }
}
