'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const os = require('node:os');
const {createHash} = require('node:crypto');
const digest = x=>createHash('sha256').update(x).digest('hex');
const file = require.resolve('rollup').replace(/[\\/]rollup\.js$/,path.sep+'native.js');
const stock = fs.readFileSync(file,'utf8');
const from = "base: isMingw32() ? 'win32-x64-gnu' : 'win32-x64-msvc'";
assert.equal(stock.split(from).length,2);
const lazy = stock.replace(from, "get base() { return isMingw32() ? 'win32-x64-gnu' : 'win32-x64-msvc'; }");
const variants = {stock,lazy};
const argv = {
  rollup:['node_modules/rollup/dist/bin/rollup','entry.js','--format','cjs','--silent'],
  vite:['node_modules/vite/bin/vite.js','build','--logLevel','error'],
  noop:['-e',''],
};
const expected = new Map(), rows=[], trace={};
function run(id,diag=false) {
  const args=diag?['-r','./trace.cjs',...argv[id]]:argv[id];
  if(id==='vite' && fs.existsSync('dist')) {
    for (const f of fs.readdirSync('dist/assets')) fs.unlinkSync(path.join('dist/assets',f));
    fs.unlinkSync('dist/index.html');
  }
  const t=process.hrtime.bigint();
  const r=cp.spawnSync(process.execPath,args,{cwd:__dirname,encoding:'utf8',timeout:60000,
    env:{...process.env,NODE_DISABLE_COMPILE_CACHE:'1',NO_COLOR:'1'}});
  const ms=Number(process.hrtime.bigint()-t)/1e6;
  assert.ifError(r.error);assert.equal(r.status,0,r.stderr);
  let value=r.stdout;
  if(id==='vite') {
    assert.ok(fs.existsSync('dist/index.html'));
    const files=fs.readdirSync('dist/assets').sort();
    assert.ok(files.some(n=>n.endsWith('.js')));
    value=JSON.stringify(files.map(n=>[n,digest(fs.readFileSync(path.join('dist/assets',n)))]))+fs.readFileSync('dist/index.html');
  }
  if(id==='rollup'){
    const out=cp.execFileSync(process.execPath,['-e',value],{encoding:'utf8'});assert.equal(out.trim(),'6');
  }
  const hash=digest(value); if(!expected.has(id))expected.set(id,hash);assert.equal(hash,expected.get(id));
  if(diag) return Number(r.stderr.match(/^ROLLUP_REPORT_CHILDREN=(\d+)$/m)[1]);
  return ms;
}
assert.equal(process.cwd(),__dirname);
try {
  for (const [k,v] of Object.entries(variants)) {
    fs.writeFileSync(file,v);trace[k]={};
    for(const id of Object.keys(argv)) {trace[k][id]=run(id,true);run(id);}
  }
  for(const id of ['rollup','vite']) {
    assert.equal(trace.stock[id],1);
    assert.equal(trace.lazy[id],process.arch==='x64'?1:0);
  }
  for(let round=0;round<16;++round){
    const order=round%2?['lazy','stock']:['stock','lazy'];
    const byId={};
    for(const k of order){
      fs.writeFileSync(file,variants[k]);
      for(const id of round%2?Object.keys(argv).reverse():Object.keys(argv)){
        byId[id]??={id,round};byId[id][k]=run(id);
      }
    }
    rows.push(...Object.values(byId));
  }
  fs.writeFileSync('result.json',JSON.stringify({arch:process.arch,cpu:os.cpus()[0].model,release:os.release(),node:process.version,
    rollup:require('rollup/package.json').version,vite:require('vite/package.json').version,
    hashes:{stock:digest(stock),lazy:digest(lazy)},trace,outputs:Object.fromEntries(expected),rows}),{flag:'wx'});
} finally {fs.writeFileSync(file,stock);}
