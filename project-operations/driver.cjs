const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=__dirname, arch=process.argv[2], ids=process.argv.slice(3), pkgs=require('./packages.json');
const sources=fs.existsSync(path.join(root,'sources.json'))?require('./sources.json'):{};
const builds=fs.existsSync(path.join(root,'builds.json'))?require('./builds.json'):{};
const basedir=path.join(process.env.RUNNER_TEMP,'work-samples');
fs.mkdirSync(basedir,{recursive:true});
const safeEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|PATHEXT|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|SYSTEMDRIVE|HOMEDRIVE|HOMEPATH|TEMP|TMP|COMSPEC|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|PROGRAMFILES(?:\(X86\))?|WINDIR)$/i.test(k)));
Object.assign(safeEnv,{CI:'true',NO_COLOR:'1',DO_NOT_TRACK:'1',NODE_NO_WARNINGS:'1',NPM_CONFIG_FETCH_RETRIES:'1',NPM_CONFIG_UPDATE_NOTIFIER:'false'});
const rows=[],lockfiles={},machine={arch,cpu:os.cpus()[0].model,logical:os.cpus().length,os:os.release(),image:process.env.ImageVersion,sha:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID};
const sha = p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function cmd(exe,args,cwd,timeout,env=safeEnv){
 const t=performance.now(),p=spawnSync(exe,args,{cwd,timeout,env,encoding:'utf8',maxBuffer:5e6});
 if(p.error?.code==='ETIMEDOUT'&&Number.isInteger(p.pid)&&p.pid>0&&process.env.GITHUB_ACTIONS==='true'){
  const kill=`$all=Get-CimInstance Win32_Process;$todo=@(${p.pid});$keep=@();while($todo.Count){$next=@($all|Where-Object {$_.ParentProcessId -in $todo -and $_.ProcessId -notin $keep}|ForEach-Object ProcessId);$keep+=@($todo);$todo=$next};foreach($n in $keep){if($n -ne ${p.pid}){Stop-Process -Id $n -Force -ErrorAction SilentlyContinue}}`;
  spawnSync('pwsh',['-NoProfile','-NonInteractive','-Command',kill],{timeout:10000,env:safeEnv});
 }
 if(p.status!==0) throw Error(`${p.error?.message||p.status}: ${String(p.stderr||p.stdout).slice(-2000)}`);
 return performance.now()-t;
}
const bins=process.env.OPS_EXE_MAP?JSON.parse(process.env.OPS_EXE_MAP):Object.fromEntries(fs.readdirSync('bins').filter(x=>x.endsWith('.exe')).map(x=>[x.slice(0,-4),path.resolve('bins',x)]));
const vars=Object.keys(bins).filter(x=>x!=='counts').sort();if(!vars.length&&!bins.counts)throw Error('missing runtimes');
const hashes=Object.fromEntries(Object.entries(bins).map(([v,p])=>[v,sha(p)]));
const exe=path.join(basedir,'runtime','node.exe');fs.mkdirSync(path.dirname(exe),{recursive:true});
const save=()=>{
 const data=Buffer.from(JSON.stringify({version:3,machine,variants:hashes,lockfiles,rows}));
 const k=crypto.randomBytes(32),iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',k,iv),ct=Buffer.concat([c.update(data),c.final()]);
 fs.writeFileSync('samples.enc',JSON.stringify({iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),key:crypto.publicEncrypt({key:fs.readFileSync(path.join(root,'public.pem')),oaepHash:'sha256'},k).toString('base64'),data:ct.toString('base64')}));
};
function isolateProfiles(dir,rootPid){
 const result=[],all=fs.readdirSync(dir).filter(x=>x.endsWith('.cpuprofile'));
 for(const name of all.slice(0,64)){
  const p=path.join(dir,name);if(fs.statSync(p).size>32e6){result.push({skipped:'over 32 MB'});continue;}
  const data=JSON.parse(fs.readFileSync(p));const nodes=new Map(data.nodes.map(n=>[n.id,n.callFrame])),hits={};
  for(const id of data.samples||[]){
   const f=nodes.get(id);if(!f)continue;let url=f.url.replaceAll('\\','/');
   url=url.includes('/node_modules/')?'pkg:'+url.split('/node_modules/').pop():url.startsWith('node:')?url:url.includes('/checkout/')?'project:'+url.split('/checkout/').pop():url?'source/driver/other':'runtime';
   const key=`${url}:${f.functionName||'(anonymous)'}`;hits[key]=(hits[key]||0)+1;
  }
  const parts=name.split('.'),group=(Number(parts[3])===rootPid?'measuring-process':'child-process')+'/'+(Number(parts[4])?'worker':'main');
  result.push({group,total:(data.samples||[]).length,top:Object.entries(hits).sort((a,b)=>b[1]-a[1]).slice(0,16)});
 }
 return {fileCount:all.length,isolates:result};
}
for (const id of ids){
 let row={id,samples:[],diagnostics:{}},phase='setup';rows.push(row);
 const dir=path.join(basedir,id);
 try{
  const volume=fs.statfsSync(basedir);if(volume.bavail*volume.bsize<3*1024**3)throw Error('below 3 GiB disk reserve; not starting operation');
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({name:'operation-sample',version:'1.0.0',private:true}));
  const source=sources[id],build=builds[id];let installDir=dir;
  if(build){
   if(!/^[\w.-]+\/[\w.-]+$/.test(build.repo)||!/^[0-9a-f]{40}$/.test(build.sha))throw Error('invalid checkout');
   row.source=build;phase='source checkout';cmd('curl.exe',['-fsSL','--max-time','60','--max-filesize','100000000','-o','source.zip',`https://codeload.github.com/${build.repo}/zip/${build.sha}`],dir,65000);
   cmd('python',[path.join(root,'extract.py'),'source.zip','checkout'],dir,60000);
   installDir=path.join(dir,'checkout');fs.writeFileSync(path.join(dir,'build-operation.cjs'),'module.exports='+JSON.stringify(build));phase='locked installation';
   if(build.replaceMirrors){
    const f=path.join(installDir,'package-lock.json'),lock=JSON.parse(fs.readFileSync(f)),replacements=new Map();row.originalLockSha=sha(f);
    for(const [k,v] of Object.entries(lock.packages||{})){
     if(!v.resolved||!v.integrity||!build.replaceMirrors.includes(new URL(v.resolved).hostname))continue;
     const pkg=v.name||k.split('node_modules/').pop(),last=pkg.split('/').pop();
     if(!/^[@\w/.-]+$/.test(pkg)||!/^[\w.-]+$/.test(v.version))throw Error('invalid locked mirror package');
     replacements.set(v.resolved,`https://registry.npmjs.org/${pkg}/-/${last}-${v.version}.tgz`);
    }
    const remap=o=>{if(!o||typeof o!=='object')return;if(replacements.has(o.resolved)&&o.integrity)o.resolved=replacements.get(o.resolved);Object.values(o).forEach(remap);};remap(lock);fs.writeFileSync(f,JSON.stringify(lock));row.remappedLockedURLs=replacements.size;
   }
  }
  if(source){
   if(!/^[\w.-]+\/[\w.-]+$/.test(source.repo)||!/^[0-9a-f]{40}$/.test(source.sha)||source.files.length>20)throw Error('source bounds');
   const pinnedBlobs=id==='unit-vscode'&&source.sha==='3559324635beb4b6f039d0f8dbc3dcacea9c0519'?{
    'extensions/copilot/src/util/node/test/anomalyDetection.spec.ts':'6d871898f77b5c7f51136493f735bb06d653507c',
    'extensions/copilot/src/util/common/anomalyDetection.ts':'67914e39320039ef4e9752735b66282bb7e9bda6'}:null;
   const gitSource=!pinnedBlobs&&['unit-vscode','webui-minifier'].includes(id);
   let gitdir;
   if(gitSource){
    gitdir=path.join(dir,'source-objects');fs.mkdirSync(gitdir);
    cmd('git',['init','-q'],gitdir,10000);
    cmd('git',['remote','add','origin',`https://github.com/${source.repo}.git`],gitdir,10000);
    cmd('git',['config','remote.origin.promisor','true'],gitdir,10000);
    cmd('git',['config','remote.origin.partialclonefilter','tree:0'],gitdir,10000);
    cmd('git',['-c','credential.helper=','fetch','--quiet','--depth=1','--no-tags','--filter=tree:0','origin',source.sha],gitdir,90000,{...safeEnv,GIT_TERMINAL_PROMPT:'0'});
    row.gitBlobs={};
   }
   for(const f of source.files){
    if(!/^[@\w./-]+$/.test(f)||f.includes('..')||f.startsWith('/'))throw Error('file scope');
    const dst=path.join(dir,f);fs.mkdirSync(path.dirname(dst),{recursive:true});
    if(pinnedBlobs){
      const oid=pinnedBlobs[f];if(!oid)throw Error('unknown prior attested path');
      const api=`https://api.github.com/repos/${source.repo}/git/blobs/${oid}`,raw=`https://raw.githubusercontent.com/${source.repo}/${source.sha}/${f}`;
      const hashed=()=>{const bytes=fs.readFileSync(dst);return crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')===oid;};
      try{cmd('curl.exe',['-fsSL','--max-time','30','--max-filesize','100000','-o',dst,raw],dir,35000);if(!hashed())throw Error('source hash mismatch');}
      catch(e){cmd('curl.exe',['-fsSL','--max-time','30','--max-filesize','100000','-H','Accept: application/vnd.github.raw+json','-o',dst,api],dir,35000);if(!hashed())throw Error('blob API hash mismatch');}
      (row.gitBlobs??={})[f]=oid;
    }else if(gitSource){
     const read=(...args)=>{const p=spawnSync('git',['-c','credential.helper=','--no-pager',...args],{cwd:gitdir,timeout:60000,maxBuffer:120000,env:{...safeEnv,GIT_TERMINAL_PROMPT:'0'}});if(p.status!==0)throw Error('bounded public Git object fetch failed: '+String(p.stderr||p.error).slice(-200));return p.stdout;};
     if(read('rev-parse','FETCH_HEAD').toString().trim()!==source.sha)throw Error('commit mismatch');
     const oid=read('rev-parse',`${source.sha}:${f}`).toString().trim();if(!/^[0-9a-f]{40}$/.test(oid))throw Error('invalid blob');
     const bytes=read('cat-file','blob',oid);if(bytes.length>100000||crypto.createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')!==oid)throw Error('blob verification failed');
     row.gitBlobs[f]=oid;fs.writeFileSync(dst,bytes);
    }else cmd('curl.exe',['-fsSL','--max-time','20','--max-filesize','100000','--retry','1','-o',dst,`https://raw.githubusercontent.com/${source.repo}/${source.sha}/${f}`],dir,46000);
   }
   fs.writeFileSync(path.join(dir,'source-operation.cjs'),'module.exports='+JSON.stringify(source));row.source=source;
   if(source.jestSpies)fs.writeFileSync(path.join(dir,'test-spies.mjs'),`import {vi} from 'vitest';globalThis.jest=vi;`);
   if(source.imports){const p=path.join(dir,'package.json');fs.writeFileSync(p,JSON.stringify({...JSON.parse(fs.readFileSync(p)),imports:source.imports}));}
  }
  const tool=source?.runner==='node'&&!source.files.some(x=>/\.[mc]?tsx?$/.test(x))?[]:['node','api'].includes(source?.runner)?['tsx@4.20.6']:['vitest@3.2.4'];
  const pkg=build?[]:source?[...tool,...source.packages]:pkgs[id]; if(!pkg||!pkg.every(x=>/^[@\w/.-]+@[\w.-]+$/.test(x)))throw Error('invalid package list');
  row.packageSpecs=pkg;
  const installBudget=build&&arch==='arm64'&&['build-uptime-kuma','build-fluent-reader','build-fluent-processes','build-caprine'].includes(id)?720000:build?360000:180000;
  row.installMs=cmd(process.env.ComSpec,['/d','/c','npm.cmd',build?'ci':'install','--ignore-scripts','--no-audit','--no-fund','--legacy-peer-deps','--save-exact',...pkg],installDir,installBudget);
  row.lockSha=sha(path.join(installDir,'package-lock.json'));
  if(!lockfiles[row.lockSha])lockfiles[row.lockSha]=require('node:zlib').gzipSync(fs.readFileSync(path.join(installDir,'package-lock.json'))).toString('base64');
  if(!build)row.resolved=Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(dir,'package-lock.json'))).packages).filter(([k])=>k).map(([k,v])=>[k,[v.version,v.integrity]]));
  fs.copyFileSync(path.join(root,'tasks.cjs'),path.join(dir,'tasks.cjs'));
  if(id==='webpack'||id==='vite'){
   fs.writeFileSync(path.join(dir,'index.js'),Array.from({length:80},(_,i)=>`import {v as v${i}} from "./part${i}.js";`).join('\n')+'\nconsole.log("result-token",'+Array.from({length:80},(_,i)=>`v${i}`).join('+')+');');
   for(let i=0;i<80;i++)fs.writeFileSync(path.join(dir,`part${i}.js`),`export const v=${i};`);
  }
  const run=(v,mode,round,env=safeEnv)=>{
   fs.copyFileSync(bins[v],exe);const m=path.join(dir,'metrics.json');fs.rmSync(m,{force:true});
   const wall=cmd(exe,['tasks.cjs',id,mode],dir,build?160000:60000,env);const metrics=JSON.parse(fs.readFileSync(m));
   if(metrics.arch!==arch)throw Error('non-native runtime');
   return {v,round,wall,...metrics};
  };
  if(process.env.STUDY==='cohort-dual'){
   phase='cohort experiment';const setup={...row};rows.pop();
   for(const study of ['snapshot-proxy','rollup-cohort']){
    const r={...setup,study,diagnostics:{},samples:[]};rows.push(r);
    try {require('./study.cjs')({arch,bins,build,dir,exe,hashes,id,installDir,row:r,run,safeEnv,sha,study});r.status='ok';}
    catch(e){r.status='failed';r.phase=phase;r.error=e.message;}save();
   }continue;
  }
  if(['snapshot-proxy','snapshot-exact','rollup-cohort'].includes(process.env.STUDY)){
   phase='cohort experiment';require('./study.cjs')({arch,bins,build,dir,exe,hashes,id,installDir,row,run,safeEnv,sha,study:process.env.STUDY});
   row.status='ok';continue;
  }
  if(process.env.OPS_ROLLUP_PAIR==='1'){
   phase='Rollup paired verification';const a=require('node:assert/strict');a.equal(id,'unit-open-webui');
   const mod=path.join(dir,'node_modules','rollup','dist','native.js'),stock=fs.readFileSync(mod,'utf8');
   const from="base: isMingw32() ? 'win32-x64-gnu' : 'win32-x64-msvc'";
   a.equal(stock.split(from).length,2);
   const variants={stock,lazy:stock.replace(from,"get base() { return isMingw32() ? 'win32-x64-gnu' : 'win32-x64-msvc'; }")};
   const inputs=()=>Object.fromEntries(source.files.map(f=>[f,sha(path.join(dir,f))]));
   const evidence=row.diagnostics.rollup={inputs:inputs(),variants:{},pairs:[]};let names;
   for(const [k,text] of Object.entries(variants)){
    fs.writeFileSync(mod,text);run('release','rollup-verify',-1);
    const loaded=JSON.parse(fs.readFileSync(path.join(dir,'rollup-verified.json')));
    a.equal(loaded.sha256,sha(mod));a.equal(loaded.version,'4.69.0');a.equal(loaded.caseNames.length,4);if(names)a.deepEqual(names,loaded.caseNames);names=loaded.caseNames;evidence.variants[k]=loaded;
   }
   phase='Rollup paired timing';
   for(let i=0;i<10;i++){const pair={round:i};for(const k of i%2?['lazy','stock']:['stock','lazy']){
    fs.writeFileSync(mod,variants[k]);a.equal(sha(mod),evidence.variants[k].sha256);const val=run('release','time',i);a.equal(val.passedCases,4);pair[k]=val;
   }evidence.pairs.push(pair);}
   a.deepEqual(evidence.inputs,inputs());a.equal(sha(path.join(dir,'package-lock.json')),row.lockSha);
   row.status='diagnostic-ok';continue;
  }
  if(process.env.OPS_PROFILE_ONLY==='1'){
   phase='process-tree profiling';const pd=path.join(dir,'private-prof');fs.mkdirSync(pd);
   fs.copyFileSync(bins.release,exe);const cp=spawnSync(exe,['tasks.cjs',id,'profile-tree'],{cwd:dir,timeout:build?160000:60000,env:{...safeEnv,NODE_OPTIONS:`--cpu-prof --cpu-prof-dir=${pd}`},encoding:'utf8',maxBuffer:5e6});
   if(cp.status!==0)throw Error(String(cp.stderr||cp.error).slice(-1000));
   const m=JSON.parse(fs.readFileSync(path.join(dir,'metrics.json')));if(m.arch!==arch)throw Error('wrong architecture');
   row.diagnostics.processTree=isolateProfiles(pd,cp.pid);if(!row.diagnostics.processTree.fileCount)throw Error('no CPU profile');
   row.status='diagnostic-ok';continue;
  }
  if(bins.counts){
   phase='native JSON diagnostic';
   fs.copyFileSync(bins.counts,exe);const m=path.join(dir,'metrics.native');
   const collect=(mode)=>{
    fs.rmSync(m,{force:true});const diag=spawnSync(exe,['tasks.cjs',id,mode],{cwd:dir,timeout:build?120000:45000,env:{...safeEnv,NODE_PERF_JSON_COUNTS:'1'},encoding:'utf8',maxBuffer:8e6});
    if(diag.status!==0||!fs.existsSync(m)||fs.readFileSync(m,'utf8')!==arch)throw Error('native diagnostic failed assertion or architecture');
    const tables=String(diag.stderr).split(/\r?\n/).filter(x=>x.startsWith('NODE_PERF_JSON_V1=')).map(x=>JSON.parse(x.slice('NODE_PERF_JSON_V1='.length)));
    if(!tables.every(t=>Array.isArray(t)&&t.every(r=>Array.isArray(r)&&r.length===9&&r.every(x=>Number.isSafeInteger(x)&&x>=0))))throw Error('invalid numeric native counters');return tables;
   };
   row.diagnostics.native={empty:collect('native-control'),tables:collect('native'),scope:'process lifetime, including startup; captured child stderr forwarded for owned synchronous child launches; other child output may be omitted'};
  }
  if(vars.length){
  phase='functional assertion';for(const v of vars)run(v,'warm',-1);
  phase='timing';const nr=vars.length===1?(build?3:5):6;
  for(let r=0;r<nr;r++){const order=vars.map((_,j)=>vars[(j+Math.floor(r/2))%vars.length]);if(r%2)order.reverse();
   for(const v of order)row.samples.push(run(v,'time',r));}
  phase='diagnostics';const v=vars.includes('stock')?'stock':vars[0];
  for(const mode of (build||process.env.OPS_MATCHED_ONLY==='1'?[]:['reach','profile'])) {try{row.diagnostics[mode]=run(v,mode,-1);}catch(e){row.diagnostics[mode]={error:e.message};}}
  if(vars.includes('stock')&&!(arch==='x64'&&process.env.OPS_MATCHED_ONLY==='1')&&['typescript','prettier','pnpm'].includes(id)){
   const args=id==='typescript'?['node_modules/typescript/bin/tsc','--noEmit','--skipLibCheck','input.ts']:
    id==='prettier'?['node_modules/prettier/bin/prettier.cjs','--check','input.ts']:['node_modules/pnpm/bin/pnpm.cjs','list','--json','--depth=0'];
   fs.writeFileSync(path.join(dir,'input.ts'),'export const count: number = 42;\n');fs.copyFileSync(bins.stock,exe);
   const invoke=off=>cmd(exe,off?['--no-node-snapshot',...args]:args,dir,30000);
   try{invoke(false);invoke(true);row.snapshot=[];for(let i=0;i<8;i++){const pair={round:i};for(const off of (i%2?[true,false]:[false,true]))pair[off?'offMs':'onMs']=invoke(off);row.snapshot.push(pair);}}
   catch(e){row.snapshotError=e.message;}
  }
  }
  row.status='ok';
 }catch(e){row.status='failed';row.phase=phase;row.error=e.message;}finally{
  save();try{fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});}catch(e){row.cleanupWarning=e.code;}
 }
 console.log(`${id}: ${row.status}`);save();
}
