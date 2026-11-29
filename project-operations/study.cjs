const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),cp=require('node:child_process');
module.exports=({arch,bins,build,dir,exe,hashes,id,installDir,row,run,safeEnv,sha,study})=>{
 const mode=row.study=study,proxy=mode==='snapshot-proxy',rollup=mode==='rollup-cohort';
 if(rollup)return require('./rollup-study.cjs')({arch,bins,dir,exe,id,installDir,row,run,safeEnv,sha});
 const arms=proxy?{off:'stock',on:'stock'}:{baseline:'baseline',candidate:'candidate'};
 const probe=path.join(__dirname,'probe.cjs'), cache={};
 row.gates={};row.diagnostics={};row.startup=[];
 for(const [arm,v] of Object.entries(arms)){
  const opts=arm==='off'?'--no-node-snapshot':'';
  const env={...safeEnv,PATH:path.dirname(exe)+';'+process.env.PATH,NODE_OPTIONS:opts,NODE_DISABLE_COMPILE_CACHE:'1'};
  cache[arm]=env;fs.copyFileSync(bins[v],exe);
  const expr=`const b=require('internal/test/binding').internalBinding,u=b('builtins').getCacheUsage();
    console.log(JSON.stringify({version:process.version,arch:process.arch,snapshot:process.config.variables.node_use_node_snapshot,
    codeCache:process.config.variables.node_use_node_code_cache,options:process.env.NODE_OPTIONS,
    enabled:require('internal/options').getOptionValue('--node-snapshot'),compiledInSnapshot:[...u.compiledInSnapshot]}))`;
  const gate=row.gates[arm]=JSON.parse(cp.execFileSync(exe,['--expose-internals','-e',expr],{env,encoding:'utf8'}));
  assert.equal(gate.arch,arch);assert.equal(gate.enabled,arm!=='off');
  assert.equal(gate.snapshot,arm!=='baseline');assert.equal(gate.compiledInSnapshot.length>0,arm==='on'||arm==='candidate');
  if(!proxy){assert.equal(arch,'arm64');assert.equal(gate.version,'v26.13.1');assert.equal(gate.codeCache,false);}
  const dest=path.join(dir,'diag-'+arm);fs.mkdirSync(dest);
  const check=run(v,'verify',-1,{...env,NODE_OPTIONS:(opts+' --require '+JSON.stringify(probe)).trim(),PROBE_DIR:dest});
  const records=fs.readdirSync(dest).flatMap(f=>fs.readFileSync(path.join(dest,f),'utf8').trim().split('\n').map(JSON.parse));
  assert(records.length);assert(records.every(r=>r.arch===arch&&r.exe.toLowerCase()===exe.toLowerCase()&&r.snapshot===gate.snapshot&&r.options.includes('--no-node-snapshot')===(arm==='off')));
  row.diagnostics[arm]={check,records};
 }
 const [a,b]=Object.keys(arms);const expected=row.diagnostics[a].check.passedCases;
 assert.equal(row.diagnostics[b].check.passedCases,expected);
 assert.deepEqual(row.diagnostics[b].check.caseNames,row.diagnostics[a].check.caseNames);
 for(let i=0;i<6;i++)for(const arm of i%2?[b,a]:[a,b]){
  const v=arms[arm],sample=run(v,'time',i,cache[arm]);
  assert.equal(sample.passedCases,expected);row.samples.push({...sample,arm});
  const t=performance.now();cp.execFileSync(exe,['-e',''],{env:cache[arm]});row.startup.push({arm,round:i,wall:performance.now()-t});
 }
 assert.equal(sha(path.join(installDir,'package-lock.json')),row.lockSha);
};
