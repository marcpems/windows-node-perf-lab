'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [baseline, candidate, release, output] = process.argv.slice(2).map((p,i) =>
  i < 3 ? JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'')) : p);
function differences(a,b) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return Object.fromEntries(keys.filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]))
    .map(k=>[k,{before:a[k] ?? null,after:b[k] ?? null}]));
}
const pair = differences(baseline, candidate);
const reference = differences(release, baseline);
fs.writeFileSync(output, JSON.stringify({pair, releaseToBaseline:reference},null,2));
assert.ok(Object.hasOwn(pair,'node_use_node_snapshot'));
assert.deepEqual(Object.keys(pair).filter(k=>!['node_snapshot_source','node_use_node_snapshot'].includes(k)), []);
console.log('Pair differences:', Object.keys(pair), 'official to baseline:', Object.keys(reference));
