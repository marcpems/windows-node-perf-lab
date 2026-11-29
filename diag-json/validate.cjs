'use strict';
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const exe = process.argv[2];
const code = `
const assert=require('node:assert/strict');
for (const input of ['中'.repeat(4096),'中"'.repeat(2048),'文'.repeat(99)+'\\n','simple', '文\\ud800']) {
  // Cons strings can take a legitimate slow fallback. Exercise the fast path
  // with a flat string and preserve even unpaired surrogate code units.
  const s=Buffer.from(input,'utf16le').toString('utf16le');
  const o={message:s};
  for(let i=0;i<8;i++){
    const js=JSON.stringify(o),slow=JSON.stringify(o,null,1);
    assert.equal(JSON.parse(js).message,s); assert.equal(JSON.parse(slow).message,s);
  }
}`;
for(const flag of ['0','1']){
  const p=cp.spawnSync(exe,['-e',code],{encoding:'utf8',env:{...process.env,NODE_PERF_JSON_COUNTS:flag}});
  assert.ifError(p.error);assert.equal(p.status,0,p.stderr);
  if(flag==='0'){assert.equal(p.stderr,'');continue;}
  const rows=JSON.parse(p.stderr.trim().match(/^NODE_PERF_JSON_V1=(.*)$/)[1]);
  for (const r of rows) {assert.equal(r.length,9);assert.ok(r.every(Number.isSafeInteger));}
  for (const stage of [0,1,2,3,4,5,6,7,9,10]) assert.ok(rows.some(r=>r[0]===stage),`missing ${stage}`);
  assert.ok(rows.some(r=>r[0]===9 && r[1]===2 && r[7]>0 && r[8]>0));
}
console.log('Native JSON routes and output verified (diagnostic off/on).');
