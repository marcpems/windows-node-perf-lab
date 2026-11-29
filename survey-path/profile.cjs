'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const [npmDir,tsDir,out] = process.argv.slice(2);
const work = fs.mkdtempSync(path.join(os.tmpdir(),'node-cli-prof-'));
const total = {};
try {
  for (const id of ['npm','tsc']) {
    const ticks = new Map(), frames = new Map();
    for (let rep=0; rep<4; ++rep) {
      const cwd=id==='npm'?npmDir:tsDir;
      const args=id==='npm'?['bin/npm-cli.js','query','*','--offline','--loglevel=silent']:
        ['bin/tsc','--noEmit','--pretty','false','--typeRoots',work,'lib/lib.es2022.d.ts'];
      const file=id+rep+'.cpuprofile';
      const r=cp.spawnSync(process.execPath,['--cpu-prof','--cpu-prof-dir',work,'--cpu-prof-name',file,...args],{
        cwd,encoding:'utf8',timeout:120000,maxBuffer:32*1024*1024,env:{...process.env,NODE_DISABLE_COMPILE_CACHE:'1',npm_config_update_notifier:'false'}});
      assert.ifError(r.error);assert.equal(r.status,0,r.stderr);
      if(id==='npm') assert.ok(JSON.parse(r.stdout).length>10); else assert.equal(r.stdout,'');
      const p=JSON.parse(fs.readFileSync(path.join(work,file)));const byId=new Map(p.nodes.map(n=>[n.id,n.callFrame]));
      assert.ok(p.samples.length>0);
      for (const s of p.samples) {
        const f=byId.get(s), u=f.url;
        const group=u.startsWith('node:')?u:u.includes('typescript')?'typescript':
          /[\\/]node_modules[\\/]/.test(u)?'packages':u?'other-script':(f.functionName||'(unattributed)');
        ticks.set(group,(ticks.get(group)||0)+1);
        const key=group+' / '+(f.functionName||'(anonymous)');
        frames.set(key,(frames.get(key)||0)+1);
      }
      fs.unlinkSync(path.join(work,file));
    }
    const ranked=m=>Object.fromEntries([...m].sort((a,b)=>b[1]-a[1]).slice(0,20));
    total[id]={samples:[...ticks.values()].reduce((a,b)=>a+b),groups:ranked(ticks),frames:ranked(frames)};
  }
  fs.writeFileSync(out,JSON.stringify(total),{flag:'wx'});
} finally { fs.rmdirSync(work); }
