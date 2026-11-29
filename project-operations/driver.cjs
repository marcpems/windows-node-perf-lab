const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=__dirname, arch=process.argv[2], ids=process.argv.slice(3), pkgs=require('./packages.json');
const sources=fs.existsSync(path.join(root,'sources.json'))?require('./sources.json'):{};
const basedir=path.join(process.env.RUNNER_TEMP,'work-samples');
fs.mkdirSync(basedir,{recursive:true});
const safeEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|PATHEXT|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|SYSTEMDRIVE|HOMEDRIVE|HOMEPATH|TEMP|TMP|COMSPEC|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|PROGRAMFILES(?:\(X86\))?|WINDIR)$/i.test(k)));
Object.assign(safeEnv,{CI:'true',NO_COLOR:'1',DO_NOT_TRACK:'1',NODE_NO_WARNINGS:'1',NPM_CONFIG_FETCH_RETRIES:'1',NPM_CONFIG_UPDATE_NOTIFIER:'false'});
const rows=[],machine={arch,cpu:os.cpus()[0].model,logical:os.cpus().length,os:os.release(),image:process.env.ImageVersion,sha:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID};
const sha = p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function cmd(exe,args,cwd,timeout){
 const t=performance.now(),p=spawnSync(exe,args,{cwd,timeout,env:safeEnv,encoding:'utf8',maxBuffer:5e6});
 if(p.status!==0) throw Error(`${p.error?.message||p.status}: ${String(p.stderr||p.stdout).slice(-2000)}`);
 return performance.now()-t;
}
const vars=fs.readdirSync('bins').filter(x=>x.endsWith('.exe')).map(x=>x.slice(0,-4)).sort();
const exe=path.join(basedir,'runtime','node.exe');fs.mkdirSync(path.dirname(exe),{recursive:true});
const save=()=>{
 const data=Buffer.from(JSON.stringify({version:1,machine,variants:Object.fromEntries(vars.map(v=>[v,sha(path.resolve('bins',v+'.exe'))])),rows}));
 const k=crypto.randomBytes(32),iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',k,iv),ct=Buffer.concat([c.update(data),c.final()]);
 fs.writeFileSync('samples.enc',JSON.stringify({iv:iv.toString('base64'),tag:c.getAuthTag().toString('base64'),key:crypto.publicEncrypt({key:fs.readFileSync(path.join(root,'public.pem')),oaepHash:'sha256'},k).toString('base64'),data:ct.toString('base64')}));
};
for (const id of ids){
 let row={id,samples:[],diagnostics:{}},phase='setup';rows.push(row);
 const dir=path.join(basedir,id);
 try{
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({name:'operation-sample',version:'1.0.0',private:true}));
  const source=sources[id];
  if(source){
   if(!/^[\w.-]+\/[\w.-]+$/.test(source.repo)||!/^[0-9a-f]{40}$/.test(source.sha)||source.files.length>20)throw Error('source bounds');
   for(const f of source.files){
    if(!/^[@\w./-]+$/.test(f)||f.includes('..')||f.startsWith('/'))throw Error('file scope');
    const dst=path.join(dir,f);fs.mkdirSync(path.dirname(dst),{recursive:true});
    cmd('curl.exe',['-fsSL','--max-time','20','--max-filesize','100000','--retry','1','-o',dst,`https://raw.githubusercontent.com/${source.repo}/${source.sha}/${f}`],dir,46000);
   }
   fs.writeFileSync(path.join(dir,'source-operation.json'),JSON.stringify(source));row.source=source;
  }
  const pkg=source?[...(source.runner==='node'?['tsx@4.20.6']:['vitest@3.2.4']),...source.packages]:pkgs[id]; if(!pkg||!pkg.every(x=>/^[@\w/.-]+@[\w.-]+$/.test(x)))throw Error('invalid package list');
  row.packageSpecs=pkg;
  row.installMs=cmd(process.env.ComSpec,['/d','/c','npm.cmd','install','--ignore-scripts','--no-audit','--no-fund','--legacy-peer-deps','--save-exact',...pkg],dir,150000);
  row.lockSha=sha(path.join(dir,'package-lock.json'));
  row.resolved=Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(dir,'package-lock.json'))).packages).filter(([k])=>k).map(([k,v])=>[k,[v.version,v.integrity]]));
  fs.copyFileSync(path.join(root,'tasks.cjs'),path.join(dir,'tasks.cjs'));
  if(id==='webpack'||id==='vite'){
   fs.writeFileSync(path.join(dir,'index.js'),Array.from({length:80},(_,i)=>`import {v as v${i}} from "./part${i}.js";`).join('\n')+'\nconsole.log("result-token",'+Array.from({length:80},(_,i)=>`v${i}`).join('+')+');');
   for(let i=0;i<80;i++)fs.writeFileSync(path.join(dir,`part${i}.js`),`export const v=${i};`);
  }
  const run=(v,mode,round)=>{
   fs.copyFileSync(path.resolve('bins',v+'.exe'),exe);const m=path.join(dir,'metrics.json');fs.rmSync(m,{force:true});
   const wall=cmd(exe,['tasks.cjs',id,mode],dir,45000);const metrics=JSON.parse(fs.readFileSync(m));
   if(metrics.arch!==arch)throw Error('non-native runtime');
   return {v,round,wall,...metrics};
  };
  phase='functional assertion';for(const v of vars)run(v,'warm',-1);
  phase='timing';const nr=vars.length===1?5:6;
  for(let r=0;r<nr;r++){const order=vars.map((_,j)=>vars[(j+Math.floor(r/2))%vars.length]);if(r%2)order.reverse();
   for(const v of order)row.samples.push(run(v,'time',r));}
  phase='diagnostics';const v=vars.includes('stock')?'stock':vars[0];
  for(const mode of ['reach','profile']) {try{row.diagnostics[mode]=run(v,mode,-1);}catch(e){row.diagnostics[mode]={error:e.message};}}
  row.status='ok';
 }catch(e){row.status='failed';row.phase=phase;row.error=e.message;}finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});}
 console.log(`${id}: ${row.status}`);save();
}
