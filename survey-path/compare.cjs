'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const os = require('node:os');
const [npmDir, tsDir, out, roundsText = '12'] = process.argv.slice(2);
const rounds = Number(roundsText);
assert.ok(Number.isInteger(rounds) && rounds >= 4 && rounds % 2 === 0);
const probe = path.join(__dirname, 'preload.cjs');
// Keep ambient declarations outside the compiler workload.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'win-node-path-'));
const scenarios = {
  'npm-query': { cwd: npmDir, args: ['bin/npm-cli.js', 'query', '*', '--offline', '--loglevel=silent'] },
  'tsc-lib': { cwd: tsDir, args: ['bin/tsc','--noEmit','--pretty','false','--typeRoots',tmp,'lib/lib.es2022.d.ts'] },
};
const rows = [], counts = {};
let npmCount;
function run(id, mode) {
  const {cwd,args} = scenarios[id];
  const t = process.hrtime.bigint();
  const child = cp.spawnSync(process.execPath, ['-r',probe,...args], {
    cwd,encoding:'utf8',timeout:120000,maxBuffer:32*1024*1024,
    env:{...process.env,WIN_PATH_PROBE:mode,NODE_COMPILE_CACHE:'',NODE_DISABLE_COMPILE_CACHE:'1',npm_config_update_notifier:'false'},
  });
  const ms = Number(process.hrtime.bigint()-t)/1e6;
  assert.ifError(child.error); assert.equal(child.status,0,child.stderr + child.stdout.slice(0,2000));
  if (id === 'npm-query') {
    const list = JSON.parse(child.stdout); assert.ok(Array.isArray(list) && list.length > 10);
    if (npmCount === undefined) npmCount = list.length;
    assert.equal(list.length,npmCount);
  } else assert.equal(child.stdout,'');
  if (mode === 'counts') {
    const m = child.stderr.match(/^PATH_PROBE=(\{[^\n]+\})$/m); assert.ok(m,child.stderr);
    counts[id] = JSON.parse(m[1]);
  }
  return ms;
}
try {
  for (const id of Object.keys(scenarios)) { run(id,'counts'); run(id,'stock'); run(id,'candidate'); }
  for (let round=0; round<rounds; ++round) {
    for (const id of round%2 ? Object.keys(scenarios).reverse() : Object.keys(scenarios)) {
      const row={round,id};
      for (const mode of round%2 ? ['candidate','stock'] : ['stock','candidate']) row[mode]=run(id,mode);
      rows.push(row);
    }
  }
  fs.writeFileSync(out,JSON.stringify({arch:process.arch,cpu:os.cpus()[0].model,logical:os.cpus().length,
    release:os.release(),node:process.version,npm:require(path.resolve(npmDir,'package.json')).version,
    typescript:require(path.resolve(tsDir,'package.json')).version,npmCount,counts,rows}),{flag:'wx'});
} finally { fs.rmdirSync(tmp); }
