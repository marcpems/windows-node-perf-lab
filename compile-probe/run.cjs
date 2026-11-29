'use strict';
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createHash} = require('node:crypto');
const sha = x=>createHash('sha256').update(x).digest('hex');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'node-cache-study-'));
const types=fs.mkdtempSync(path.join(os.tmpdir(),'empty-ts-types-'));
const cases = {
  prettier:['node_modules/prettier/bin/prettier.cjs','--check','entry.js'],
  tsc:['node_modules/typescript/bin/tsc','--noEmit','--pretty','false','--typeRoots',types,'node_modules/typescript/lib/lib.es2022.d.ts'],
  rollup:['node_modules/rollup/dist/bin/rollup','entry.js','--format','cjs','--silent'],
};
function files(dir) {
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(f=>{
    const p=path.join(dir,f.name);return f.isDirectory()?files(p):[p];
  });
}
const orders=[['off','cold','warm'],['cold','warm','off'],['warm','off','cold'],
              ['warm','cold','off'],['off','warm','cold'],['cold','off','warm']];
const rows=[], hashes={};
function run(id,mode,dir) {
  const env={...process.env};delete env.NODE_COMPILE_CACHE;delete env.NODE_DISABLE_COMPILE_CACHE;
  if(mode==='off') env.NODE_DISABLE_COMPILE_CACHE='1'; else env.NODE_COMPILE_CACHE=dir;
  const start=process.hrtime.bigint(), r=cp.spawnSync(process.execPath,cases[id],{cwd:__dirname,env,encoding:'utf8',timeout:45000});
  const ms=Number(process.hrtime.bigint()-start)/1e6;
  assert.ifError(r.error);assert.equal(r.status,0,r.stderr+' '+r.stdout);
  if(id==='prettier')assert.match(r.stdout,/All matched files use Prettier code style/);
  if(id==='tsc')assert.equal(r.stdout,'');
  if(id==='rollup')assert.equal(cp.execFileSync(process.execPath,['-e',r.stdout],{encoding:'utf8'}).trim(),'2');
  const digest=sha(r.stdout);hashes[id]??=digest;assert.equal(digest,hashes[id]);
  return ms;
}
for(const id of Object.keys(cases)){
  const dir=path.join(root,id);
  fs.mkdirSync(dir);
  for(const mode of ['off','warm','warm'])run(id,mode,dir);
  assert.ok(files(dir).length>0,'Expected warmed cache files');
}
for(let round=0;round<12;round++){
  for(const id of round%2?Object.keys(cases).reverse():Object.keys(cases)){
    const row={round,id};
    for (const mode of orders[round%6]){
      const dir=path.join(root,mode==='cold'?`${id}-${round}`:id);
      if(mode==='cold')fs.mkdirSync(dir);
      row[mode]=run(id,mode,dir);
      if(mode==='cold'){
        const all=files(dir);row.files=all.length;row.bytes=all.reduce((n,p)=>n+fs.statSync(p).size,0);
        assert.ok(row.files>0 && row.bytes>0);
      }
    }
    rows.push(row);
  }
}
fs.writeFileSync('results.json',JSON.stringify({arch:process.arch,os:os.release(),cpu:os.cpus()[0].model,node:process.version,rows,hashes}),{flag:'wx'});
// All cache dirs are confined to the ephemeral runner's private temp directory.
