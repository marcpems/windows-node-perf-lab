const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const original='f4be1600637eba54dbb6ac90f36b6f0f3044aee66790e9ec754bda9534ceeb00',patched='7185c6c2a17d4cb28445b88346a0fbe8e124ef09ef9d842379c40ee20be68907';
const integrities={
 '4.69.0':'sha512-EPuUg13X8CVxepomdqiQd4jepJXcXIoAqt3dJhJKzZwr6mI0MmWaK69GytKERYd/p719ZSTeMgDuQkixdyka3w==',
 '4.68.8':'sha512-IHx4DeeTGhoAPke6p1Wlg0JEQFyQoZQQjEe1iD+nhEERk7eoeHK9zyOpVJiGc54Z1MCgI96rN1tD7Ttub8XyPA=='
};
module.exports=({arch,dir,exe,id,installDir,row,run,safeEnv,sha})=>{
 const a=row.rollup={locked:[],patched:[],diagnostics:{}},lock=path.join(installDir,'package-lock.json');
 const entries=JSON.parse(fs.readFileSync(lock)).packages||{},files=[];
 for(const [rel,meta] of Object.entries(entries).filter(([k])=>/(?:^|\/)node_modules\/rollup$/.test(k))){
  const p=path.resolve(installDir,rel,'dist','native.js');assert(p.startsWith(installDir+path.sep));
  const verified=integrities[meta.version]===meta.integrity&&!!meta.integrity&&fs.existsSync(p)&&sha(p)===original;
  a.locked.push({rel,version:meta.version,integrity:meta.integrity,sha:fs.existsSync(p)?sha(p):null,verified});
  if(verified)files.push(p);
 }
 const env={...safeEnv,PATH:path.dirname(exe)+';'+process.env.PATH,NODE_DISABLE_COMPILE_CACHE:'1'};
 const probe=path.join(__dirname,'probe.cjs');
 function diag(arm){
  const dest=path.join(dir,'check-'+arm);fs.mkdirSync(dest);
  const check=run('release','verify',-1,{...env,NODE_OPTIONS:'--require '+JSON.stringify(probe),PROBE_DIR:dest,PROBE_ROLLUP:'1'});
  const records=fs.readdirSync(dest).flatMap(f=>fs.readFileSync(path.join(dest,f),'utf8').trim().split('\n').map(JSON.parse));
  assert(records.some(r=>r.kind==='runtime'));
  return a.diagnostics[arm]={check,records};
 }
 const base=diag('stock'),loads=base.records.filter(r=>r.kind==='loader-source'||(r.kind==='require'&&/[/\\]rollup[/\\]dist[/\\]native\.js$/.test(r.target)));
 const active=files.filter(p=>loads.some(r=>p.toLowerCase()===r.target.toLowerCase()));
 const control=['react','typescript','nodecore'].includes(id)&&!loads.length&&!a.locked.length;
 if(!active.length&&!control){a.disposition=loads.length?'observed-unpatchable-loader':'no-verified-reach';return;}
 const from="base: isMingw32() ? 'win32-x64-gnu' : 'win32-x64-msvc'",to="get base() {\n\t\t\t\treturn isMingw32() ? 'win32-x64-gnu' : 'win32-x64-msvc';\n\t\t\t}";
 const mods=active.map(p=>{const stock=fs.readFileSync(p,'utf8');assert.equal(stock.split(from).length,2);return {p,stock,lazy:stock.replace(from,to)};});
 const write=arm=>{for(const m of mods){fs.writeFileSync(m.p,m[arm]);assert.equal(sha(m.p),arm==='stock'?original:patched);}};
 write('lazy');const lazy=diag('lazy');
 assert.equal(base.check.passedCases,lazy.check.passedCases);
 assert.deepEqual(base.check.caseNames,lazy.check.caseNames);
 const kind=(side,k)=>side.records.filter(r=>r.kind===k);
 if(!control){
  for(const p of active)assert(lazy.records.some(r=>r.target===p&&['loader-source','require'].includes(r.kind)));
  const set=d=>[...new Set(kind(d,'binding').map(r=>r.target.toLowerCase()))].sort();
  assert(set(base).length);assert.deepEqual(set(base),set(lazy));
  const probes=d=>kind(d,'report-spawn').filter(r=>active.some(p=>r.stack.includes(p))).length;
  assert(probes(base)>0);assert.equal(probes(lazy)>0,arch==='x64');
 }
 a.patched=active.map(p=>({rel:path.relative(installDir,p),original,patched}));a.disposition=control?'untouched-control':'verified-loaded-pair';
 for(let i=0;i<6;i++)for(const arm of i%2?['lazy','stock']:['stock','lazy']){
  write(arm);const sample=run('release','time',i,env);assert.equal(sample.passedCases,base.check.passedCases);row.samples.push({...sample,arm});
 }
 assert.equal(sha(lock),row.lockSha);
};
