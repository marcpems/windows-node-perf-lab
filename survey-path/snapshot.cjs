'use strict';
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const [exe,npmDir,tsDir,out] = process.argv.slice(2);
const env = {...process.env,NODE_DISABLE_COMPILE_CACHE:'1',npm_config_update_notifier:'false'};
const config = JSON.parse(cp.execFileSync(exe,['-p',
  'JSON.stringify({arch:process.arch,version:process.version,snapshot:process.config.variables.node_use_node_snapshot,builtinCache:process.config.variables.node_use_node_code_cache})'],{encoding:'utf8',env}));
assert.equal(config.arch,process.arch); assert.equal(config.snapshot,true,'Requires an embedded snapshot');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'node-snap-ab-'));
const cases = {
  noop: [tmp,['-e','']],
  npm: [npmDir,['bin/npm-cli.js','query','*','--offline','--loglevel=silent']],
  tsc: [tsDir,['bin/tsc','--noEmit','--pretty','false','--typeRoots',tmp,'lib/lib.es2022.d.ts']],
};
let npmCount;
function run(id,enabled) {
  const [cwd,args]=cases[id]; const start=process.hrtime.bigint();
  const r=cp.spawnSync(exe,enabled?args:['--no-node-snapshot',...args],{env,cwd,timeout:120000,encoding:'utf8',maxBuffer:32*1024*1024});
  const ms=Number(process.hrtime.bigint()-start)/1e6;
  assert.ifError(r.error); assert.equal(r.status,0,r.stderr);
  if(id==='npm'){const n=JSON.parse(r.stdout).length;assert.ok(n>10);npmCount??=n;assert.equal(n,npmCount);}
  else assert.equal(r.stdout,'');
  return ms;
}
try {
  const rows=[];
  for(let round=-2;round<16;++round){
    for (const id of round%2?Object.keys(cases).reverse():Object.keys(cases)){
      const row={round,id}; for(const mode of round%2?['on','off']:['off','on']) row[mode]=run(id,mode==='on');
      if(round>=0)rows.push(row);
    }
  }
  const sha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  fs.writeFileSync(out,JSON.stringify({config,sha256,cpu:os.cpus()[0].model,release:os.release(),rows}),{flag:'wx'});
} finally {fs.rmdirSync(tmp);}
