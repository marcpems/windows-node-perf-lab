'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const seeds = {clean:'中文', mixed:'中文\n"\\', q8:'文'.repeat(7)+'"', latin1:'café'};
const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'child') {
  const [shape,construction,container,n,file] = args;
  const seed = seeds[shape];
  const s = construction === 'overlong-slice' ? seed.repeat(4096).slice(0,4096) :
    construction === 'common-bytes' ? fs.readFileSync(file,'utf8') :
    seed.repeat(Math.ceil(4096/seed.length)).slice(0,4096);
  const value = container === 'bare' ? s : {message:s,id:1};
  let sink=0;
  for(let i=0;i<Number(n);i++) sink+=JSON.stringify(value).length;
  assert.ok(Number(n)===0 || sink>=4096*Number(n));
} else if (cmd === 'run') {
  const [exe,out] = args, rows=[];
  const stages = new Set([8,9,10]); // Scalar dispatch, SIMD dispatch, general-path emit.
  for(const [shape,seed] of Object.entries(seeds)){
    const file=path.resolve(`shape-${shape}.txt`);
    fs.writeFileSync(file,seed.repeat(4096).slice(0,4096),{flag:'wx'});
    try {
      for(const construction of ['minimum-repeat','overlong-slice','common-bytes']){
        for(const container of ['bare','object']){
          for(const n of [0,1,128]){
            const child=cp.spawnSync(exe,[__filename,'child',shape,construction,container,n,file],
              {encoding:'utf8',env:{...process.env,NODE_PERF_JSON_COUNTS:'1'}});
            assert.ifError(child.error);assert.equal(child.status,0);
            const summary=child.stderr.trim();
            const match=summary.match(/^NODE_PERF_JSON_V1=(\[[0-9,[\]]*\])$/);
            assert.ok(!summary || match);
            const counters=summary ? JSON.parse(match[1]) : [];
            for(const r of counters) assert.ok(r.length===9 && r.every(Number.isSafeInteger));
            const longEmits=counters.filter(r=>stages.has(r[0])&&r[3]===4);
            rows.push({shape,construction,container,n,longEmits});
          }
        }
      }
    } finally {fs.unlinkSync(file);}
  }
  fs.writeFileSync(out,JSON.stringify(rows),{flag:'wx'});
} else throw Error('expected run or child');
