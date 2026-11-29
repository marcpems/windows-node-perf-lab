const a = require('node:assert/strict');
const fs = require('node:fs');
const file = require('node:path');
const { pathToFileURL } = require('node:url');
const os = require('node:os');
const many = (n, fn) => Array.from({ length:n }, (_, i) => fn(i));
const words = many(120, i => `entry-${i}`).join(' ');
const src = many(150, i => `export const item${i}: number = ${i};`).join('\n');
if(process.argv[3]==='native'){
  const cp=require('node:child_process'),original=cp.spawnSync;
  cp.spawnSync=function(...args){
    const r=Reflect.apply(original,this,args);
    for(const line of String(r.stderr||'').split(/\r?\n/)){
      if(/^NODE_PERF_JSON_V1=\[[0-9,[\]\s]*\]$/.test(line))process.stderr.write(line+'\n');
    }
    return r;
  };
}

async function work(id) {
  if(fs.existsSync('build-operation.cjs')){
    const b=require('./build-operation.cjs');
    for(const dir of b.clean)fs.rmSync(file.join('checkout',dir),{force:true,recursive:true});
    const p=require('node:child_process').spawnSync(process.execPath,b.argv,{cwd:file.resolve('checkout'),timeout:110000,encoding:'utf8',env:{...process.env,PATH:file.dirname(process.execPath)+';'+process.env.PATH,NODE_ENV:'production'},maxBuffer:4000000});
    if(p.status!==0)throw Error(String(p.stderr||p.stdout||p.error).slice(-1800));
    for(const out of b.outputs){const stat=fs.statSync(file.join('checkout',out));a.ok(stat.isFile()&&stat.size>100,'expected build output missing');if(process.argv[3]==='verify')(globalThis.checkedOutputs??=[]).push({out,size:stat.size});}return;
  }
  if(fs.existsSync('source-operation.cjs')&&require('./source-operation.cjs').runner!=='api'){
    const meta=require('./source-operation.cjs');let passed=0,testBodyMs=0;
    if(meta.runner==='node'){
      const ts=meta.files.some(x=>/\.[mc]?tsx?$/.test(x));
      const cp=require('node:child_process').spawnSync(process.execPath,[...(ts?['--import','tsx']:[]),'--test','--test-reporter=tap',meta.test],{encoding:'utf8',timeout:30000,maxBuffer:1500000});
      if(cp.status!==0)throw Error(String(cp.stdout+cp.stderr).slice(-1800));
      passed=Number(/^# pass (\d+)/m.exec(cp.stdout)?.[1]);
    }else{
      const {startVitest}=await import('vitest/node');
      const ctx=await startVitest('test',[meta.test],{watch:false,run:true,globals:true,include:[meta.test],config:false,passWithNoTests:false,reporters:['dot'],pool:'threads',poolOptions:{threads:{singleThread:true}},maxWorkers:1,minWorkers:1,environment:meta.environment||'node',setupFiles:meta.jestSpies?['./test-spies.mjs']:[],cache:false});
      try{
        const files=ctx?.state.getFiles()||[];
        const inspect=t=>{if(t.result?.state==='fail')throw Error(t.result.errors?.[0]?.message||'upstream assertion failed');if(t.type==='test'&&t.result?.state==='pass'){passed++;testBodyMs+=t.result.duration||0;if(['verify','rollup-verify'].includes(process.argv[3]))(globalThis.caseNames??=[]).push(t.name);}for(const x of t.tasks||[])inspect(x);};
        files.forEach(inspect);
      }finally{await ctx?.close();}
    }
    a.ok(passed>0,'no upstream assertions passed');globalThis.passedCases=passed;if(meta.runner!=='node')globalThis.testBodyMs=testBodyMs;return;
  }
  switch (id) {
    case 'react': {
      const R = require('react'), D = require('react-dom/server');
      const out = D.renderToStaticMarkup(R.createElement('ul', null, many(750, i => R.createElement('li', {key:i}, `row ${i}`))));
      a.ok(out.endsWith('<li>row 749</li></ul>')); break;
    }
    case 'typescript': {
      const ts = require('typescript'); const out = ts.transpileModule(src, { compilerOptions:{module:ts.ModuleKind.CommonJS} }).outputText;
      a.ok(out.includes('exports.item149 = 149;')); break;
    }
    case 'prettier': {
      const p = require('prettier'); const out = await p.format(many(240,i=>`const value${i}={n:${i},ok:true}`).join('\n'), {parser:'babel'});
      a.ok(out.includes('const value239 = { n: 239, ok: true };')); break;
    }
    case 'express': {
      const x = require('express')(); x.get('/items/:id',(req,res)=>res.json({item:Number(req.params.id)}));
      const s = x.listen(0,'127.0.0.1'); await require('node:events').once(s,'listening');
      try { for(let i=0;i<32;i++) a.deepEqual(await(await fetch(`http://127.0.0.1:${s.address().port}/items/${i}`)).json(),{item:i}); }
      finally{s.closeAllConnections();await new Promise(r=>s.close(r));} break;
    }
    case 'webpack': {
      const compiler=require('webpack')({mode:'production',context:process.cwd(),entry:'./index.js',output:{path:file.resolve('bundle'),filename:'app.js'},optimization:{minimize:false}});
      const stats=await new Promise((ok,no)=>compiler.run((e,s)=>e?no(e):ok(s)));
      a.equal(stats.hasErrors(),false); a.ok(fs.readFileSync('bundle/app.js','utf8').includes('result-token'));await new Promise(r=>compiler.close(r));break;
    }
    case 'three': {
      const T=require('three'), scene=new T.Scene();for(let i=0;i<250;i++){const m=new T.Mesh(new T.BoxGeometry(1,2,3),new T.MeshBasicMaterial({color:0x114488}));m.position.set(i,0,0);scene.add(m);}
      scene.updateMatrixWorld();const rev=new T.ObjectLoader().parse(scene.toJSON());a.equal(rev.children[249].position.x,249);break;
    }
    case 'svelte': {
      const c=require('svelte/compiler'), result=c.compile(`<script>let n = 2;</script><ul>{#each Array(n) as _, i}<li>{i}</li>{/each}</ul>`,{generate:'server'});
      a.ok(result.js.code.includes('li'));break;
    }
    case 'mongoose': {
      const m=require('mongoose');const Model=m.model('Record',new m.Schema({name:{type:String,required:true},n:Number,labels:[String]}));
      for(let i=0;i<400;i++){const d=new Model({name:`item-${i}`,n:String(i),labels:['blue']});a.equal(d.validateSync(),undefined);a.equal(d.toObject().n,i);}break;
    }
    case 'vue2': {
      const Vue=require('vue'), renderer=require('vue-server-renderer').createRenderer();
      const html=await renderer.renderToString(new Vue({render:h=>h('section',many(400,i=>h('span',String(i))))}));a.ok(html.includes('<span>399</span>'));break;
    }
    case 'vue3': {
      const {compile}=require('@vue/compiler-dom'); const out=compile(`<ol><li v-for="(v,i) in values" :key="i">{{v.name}}</li></ol>`,{mode:'module'});a.ok(out.code.includes('renderList'));break;
    }
    case 'axios': {
      const http=require('node:http'),x=require('axios');const s=http.createServer((q,r)=>{r.setHeader('content-type','application/json');r.end('{"ok":1}');}).listen(0,'127.0.0.1');await require('node:events').once(s,'listening');
      try{for(let i=0;i<32;i++)a.equal((await x.get(`http://127.0.0.1:${s.address().port}/`,{proxy:false})).data.ok,1);}finally{s.closeAllConnections();await new Promise(r=>s.close(r));}break;
    }
    case 'tailwind': {
      const c=await require('tailwindcss').compile('@tailwind utilities;');const css=c.build(['flex','inline','grid','underline','text-center']);a.ok(css.includes('display: grid'));break;
    }
    case 'babel': {
      const b=require('@babel/core');const out=b.transformSync(src,{filename:'work.ts',configFile:false,babelrc:false,plugins:[require('@babel/plugin-transform-typescript').default]});a.ok(out.code.includes('item149 = 149'));a.ok(!out.code.includes(': number'));break;
    }
    case 'echarts': {
      const e=require('echarts'),chart=e.init(null,null,{renderer:'svg',ssr:true,width:640,height:320});
      chart.setOption({xAxis:{type:'category',data:many(100,i=>String(i))},yAxis:{},series:[{type:'bar',data:many(100,i=>i%23)}]});const svg=chart.renderToSVGString();chart.dispose();a.ok(svg.includes('<svg')&&svg.includes('<path'));break;
    }
    case 'chart': {
      const {Chart}=require('chart.js/auto');const {createCanvas}=require('@napi-rs/canvas');const canvas=createCanvas(500,250);
      const c=new Chart(canvas,{type:'line',data:{labels:many(100,String),datasets:[{label:'Example',data:many(100,i=>Math.sin(i))}]},options:{responsive:false,animation:false}});a.equal(c.getDatasetMeta(0).data.length,100);a.ok(canvas.toBuffer('image/png').length>3000);c.destroy();break;
    }
    case 'angular': {
      const {parseTemplate}=await import('@angular/compiler');const t=parseTemplate(many(120,i=>`<div *ngIf="shown" [title]="user.name">{{ user.name }} ${i}</div>`).join(''),'page.html');a.equal(t.errors,null);a.equal(t.nodes.length,120);break;
    }
    case 'mui': case 'antd': case 'ionic': {
      if(id==='ionic'){const {createAnimation}=await import('@ionic/core');const anim=createAnimation('fade').duration(500).fromTo('opacity','0','1');a.equal(anim.getDuration(),500);break;}
      const R=require('react'),D=require('react-dom/server');const W=id==='mui'?require('@mui/material/Button').default:require('antd').Button;
      const html=D.renderToString(R.createElement('main',null,many(60,i=>R.createElement(W,{key:i},`action-${i}`))));a.ok(html.includes('action-59')&&html.includes('<button'));break;
    }
    case 'nestjs':{
      require('reflect-metadata');const {Module}=require('@nestjs/common'),{NestFactory}=require('@nestjs/core');class App{};Module({providers:[{provide:'items',useFactory:()=>many(90,i=>({id:i}))}]})(App);const ctx=await NestFactory.createApplicationContext(App,{logger:false,abortOnError:false});a.equal(ctx.get('items')[89].id,89);await ctx.close();break;
    }
    case 'fastify':{
      const app=require('fastify')();app.get('/items/:id',{schema:{response:{200:{type:'object',properties:{id:{type:'integer'}}}}}},async req=>({id:+req.params.id}));
      for(let i=0;i<100;i++){const res=await app.inject({method:'GET',url:`/items/${i}`});a.equal(res.json().id,i);}await app.close();break;
    }
    case 'router':{
      const {matchRoutes}=require('react-router');const defs=many(120,i=>({path:`/catalog/${i}/:sku`,id:`r${i}`}));
      for(let i=0;i<120;i++){const m=matchRoutes(defs,`/catalog/${i}/item`);a.equal(m[0].route.id,`r${i}`);a.equal(m[0].params.sku,'item');}break;
    }
    case 'tanquery':{
      const {QueryClient}=require('@tanstack/query-core');const q=new QueryClient();for(let i=0;i<250;i++)await q.fetchQuery({queryKey:['items',i],queryFn:()=>({index:i})});
      a.equal(q.getQueryData(['items',249]).index,249);await q.invalidateQueries({queryKey:['items']});q.clear();break;
    }
    case 'tantable':{
      const t=require('@tanstack/table-core');const table=t.createTable({data:many(500,i=>({id:i,name:`item-${i}`})),columns:[{accessorKey:'id',id:'id'}],state:{sorting:[{id:'id',desc:true}]},getCoreRowModel:t.getCoreRowModel(),getSortedRowModel:t.getSortedRowModel()});a.equal(table.getSortedRowModel().rows[0].original.id,499);break;
    }
    case 'trpc':{
      const {initTRPC}=require('@trpc/server'),t=initTRPC.create(),service=t.router({item:t.procedure.input(x=>Number(x)).query(({input})=>({id:input}))}).createCaller({});for(let i=0;i<250;i++)a.equal((await service.item(i)).id,i);break;
    }
    case 'vite':{
      const {build}=await import('vite');const out=await build({configFile:false,logLevel:'silent',build:{write:false,minify:false,lib:{entry:file.resolve('index.js'),formats:['es']}}});const o=Array.isArray(out)?out[0]:out;a.ok(o.output[0].code.includes('result-token'));break;
    }
    case 'astro':{
      const {transform}=require('@astrojs/compiler');const out=await transform(`---\nconst name="Alice";\n---\n<main><h1>{name}</h1>${many(90,i=>`<p>${i}</p>`).join('')}</main>`);a.ok(out.code.includes('Alice')&&out.code.includes('<p>89</p>'));break;
    }
    case 'astro-site':{
      fs.mkdirSync('src/pages',{recursive:true});fs.writeFileSync('src/pages/index.astro',`---\nconst entries=Array.from({length:80},(_,i)=>({number:i,title:'article-'+i}));\n---\n<html><body><main><h1>Archive</h1><ol>{entries.map(e=><li data-id={e.number}>{e.title}</li>)}</ol></main></body></html>`);
      process.env.ASTRO_TELEMETRY_DISABLED='1';const {build}=await import('astro');await build({root:process.cwd(),logLevel:'silent',configFile:false});const html=fs.readFileSync('dist/index.html','utf8');a.ok(html.includes('article-79')&&html.includes('<h1>Archive</h1>'));break;
    }
    case 'mermaid':{
      const mer=(await import('mermaid')).default;await mer.parse(`flowchart LR\n${many(120,i=>`N${i} --> N${i+1}`).join('\n')}`);const res=await mer.parse('graph INVALID !!!',{suppressErrors:true});a.equal(res,false);break;
    }
    case 'sequelize':{
      const {Sequelize,DataTypes,Op}=require('sequelize'),db=new Sequelize('postgres://user:pass@localhost/db',{dialectModule:{},logging:false});const M=db.define('Item',{name:DataTypes.STRING});const g=db.getQueryInterface().queryGenerator;for(let i=0;i<200;i++){const q=g.selectQuery(M.tableName,{where:{name:{[Op.like]:`test-${i}%`}},limit:5},M);a.ok(q.includes(`test-${i}%`));}await db.close();break;
    }
    case 'typeorm':{
      require('reflect-metadata');const {DataSource,EntitySchema}=require('typeorm');const entity=new EntitySchema({name:'Item',columns:{id:{type:Number,primary:true},label:{type:String}}});const db=new DataSource({type:'sqljs',entities:[entity],synchronize:true});await db.initialize();await db.getRepository('Item').insert(many(150,i=>({id:i,label:`item-${i}`})));a.equal((await db.getRepository('Item').findOneByOrFail({id:149})).label,'item-149');await db.destroy();break;
    }
    case 'prisma':{
      const {getDMMF}=require('@prisma/internals');const doc=await getDMMF({datamodel:`datasource db {\n provider = "sqlite"\n url = "file:local.db"\n}\nmodel Item {\n id Int @id\n name String\n}`});a.equal(doc.datamodel.models[0].fields[1].name,'name');break;
    }
    case 'yarn': case 'pnpm':{
      const cli=id==='yarn'?'node_modules/yarn/bin/yarn.js':'node_modules/pnpm/bin/pnpm.cjs';const {spawnSync}=require('node:child_process');
      const p=spawnSync(process.execPath,[cli,...(id==='yarn'?['config','list','--json']:['list','--json','--depth=0'])],{encoding:'utf8',timeout:30000});a.equal(p.status,0);a.ok(p.stdout.includes(id==='yarn'?'registry':id));break;
    }
    case 'jest':{
      const {runCLI}=require('jest');fs.writeFileSync('cart.test.js','const total=xs=>xs.reduce((a,x)=>a+x,0);test("invoice total",()=>expect(total([2,4,8])).toBe(14));');const {results}=await runCLI({runInBand:true,cache:false,config:'{"testEnvironment":"node"}',_:[],$0:'jest'},[process.cwd()]);a.equal(results.numPassedTests,1);break;
    }
    case 'socketio':{
      const {Server}=require('socket.io'),{io}=require('socket.io-client'),http=require('node:http').createServer(),s=new Server(http);http.listen(0,'127.0.0.1');await require('node:events').once(http,'listening');s.on('connection',client=>client.on('echo',(v,cb)=>cb(v)));const c=io(`http://127.0.0.1:${http.address().port}`,{transports:['websocket'],reconnection:false});await require('node:events').once(c,'connect');try{for(let i=0;i<50;i++)a.equal(await c.timeout(1000).emitWithAck('echo',i),i);}finally{c.close();await new Promise(r=>s.close(r));}break;
    }
    case 'next':{
      const {getRouteRegex}=require('next/dist/shared/lib/router/utils/route-regex'),{getRouteMatcher}=require('next/dist/shared/lib/router/utils/route-matcher');for(let i=0;i<250;i++){const matcher=getRouteMatcher(getRouteRegex(`/shop/${i}/[...parts]`));a.deepEqual(matcher(`/shop/${i}/a/b`).parts,['a','b']);}break;
    }
    case 'supabase':{
      const {createClient}=require('@supabase/supabase-js');let calls=0;const c=createClient('http://127.0.0.1:5555','public-test-key',{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(url)=>{calls++;a.ok(String(url).includes('select=id'));return new Response('[{"id":42}]',{headers:{'content-type':'application/json'}});}}});
      for(let i=0;i<100;i++){const {data,error}=await c.from('items').select('id').eq('id',42);a.equal(error,null);a.equal(data[0].id,42);}a.equal(calls,100);break;
    }
    case 'bootstrap':{
      const sass=require('sass');const p=require.resolve('bootstrap/scss/bootstrap.scss');const out=sass.compile(p,{style:'compressed',silenceDeprecations:['import','global-builtin','color-functions','mixed-decls','if-function'],quietDeps:true,logger:sass.Logger.silent});a.ok(out.css.includes('.btn-primary')&&out.css.includes('.container-fluid'));break;
    }
    case 'n8n':{
      const {NodeConnectionType}=require('n8n-workflow');const {Workflow}=require('n8n-workflow');const make=i=>({name:`n${i}`,type:'unit',typeVersion:1,id:String(i),position:[i,0],parameters:{}});const nodes=many(50,make),connections={};for(let i=0;i<49;i++)connections[`n${i}`]={main:[[{node:`n${i+1}`,type:'main',index:0}]]};const w=new Workflow({id:'graph',name:'test',nodes,connections,active:false,nodeTypes:{getByNameAndVersion:()=>({description:{properties:[],inputs:['main'],outputs:['main']}})}});a.equal(w.getParentNodes('n49').length,49);break;
    }
    case 'tauri':{
      const {LogicalPosition,LogicalSize}=await import('@tauri-apps/api/dpi');for(let i=1;i<=2000;i++){const p=new LogicalPosition(i,i+2).toPhysical(2),s=new LogicalSize(i,i+4).toPhysical(2);a.equal(p.x,i*2);a.equal(s.height,(i+4)*2);}break;
    }
    case 'monaco':{
      const {Range}=await import('monaco-editor/esm/vs/editor/common/core/range.js');let r=new Range(1,1,1,5);for(let i=2;i<=3000;i++)r=r.plusRange(new Range(i,1,i,8));a.equal(r.endLineNumber,3000);a.ok(r.containsPosition({lineNumber:25,column:1}));break;
    }
    case 'remix':{
      const {createCookieSessionStorage}=require('@remix-run/node');const s=createCookieSessionStorage({cookie:{name:'example',secrets:['public-benchmark-example'],httpOnly:true}});for(let i=0;i<60;i++){const v=await s.getSession();v.set('item',i);const hdr=await s.commitSession(v);a.equal((await s.getSession(hdr)).get('item'),i);}break;
    }
    case 'vitepress':{
      const {build}=await import('vitepress');fs.mkdirSync('docs',{recursive:true});fs.writeFileSync('docs/index.md','# Reference\n\n'+many(20,i=>`## Topic ${i}\n\nAn example paragraph.`).join('\n'));await build(file.resolve('docs'));a.ok(fs.readFileSync('docs/.vitepress/dist/index.html','utf8').includes('Topic 19'));break;
    }
    case 'red':{
      const {util}=require('@node-red/util');for(let i=0;i<250;i++){const src={topic:'sample',payload:{items:[i]},blob:Buffer.from('abc')},copy=util.cloneMessage(src);copy.payload.items.push(9);a.equal(src.payload.items.length,1);a.equal(copy.blob.toString(),'abc');}break;
    }
    case 'jupyter':{
      const nb=await import('@jupyterlab/nbformat');const cells=many(1200,i=>i%2?{cell_type:'code',source:['x=1'],execution_count:i,outputs:[],metadata:{}}:{cell_type:'markdown',source:['# A'],metadata:{}});a.equal(cells.filter(nb.isCode).length,600);a.equal(cells.filter(nb.isMarkdown).length,600);break;
    }
    case 'vitest':{
      fs.writeFileSync('calculator.test.ts','import {describe,it,expect} from "vitest";describe("tax bands",()=>{it.each([[100,10],[200,20],[500,50]])("checks tax for %s",(x,y)=>expect(x*0.1).toBe(y))});');
      const {startVitest}=await import('vitest/node');const ctx=await startVitest('test',['calculator.test.ts'],{run:true,watch:false,pool:'threads',poolOptions:{threads:{singleThread:true}},reporters:['dot']});try{const cases=ctx.state.getFiles()[0].tasks[0].tasks;a.equal(cases.filter(t=>t.result?.state==='pass').length,3);}finally{await ctx.close();}break;
    }
    case 'parcel':{
      const d=require('@parcel/diagnostic');const text='{\n "build": {"target": "web"}\n}';
      for(let i=0;i<700;i++){const hl=d.generateJSONCodeHighlights(text,[{key:'/build/target',type:'value',message:'expected platform'}]);a.equal(hl[0].start.line,2);a.equal(hl[0].message,'expected platform');}break;
    }
    case 'feature-locale':{
      const c=require('./server/utils/userLocale.js').UserMetaCache;for(let i=0;i<200;i++){c.set(i,{timezone:i%2?'Asia/Tokyo':'UTC',lang:'en'});a.equal(c.get(i).timezone,i%2?'Asia/Tokyo':'UTC');}break;
    }
    case 'feature-lx-lyrics':{
      require('tsx/cjs');const {decodeName}=require('./src/common/utils/lyricUtils/util.ts');for(let i=0;i<1000;i++)a.equal(decodeName(`song ${i} &amp; artist &quot;A&quot;`),`song ${i} & artist "A"`);break;
    }
    case 'feature-pear-lyrics':{
      require('tsx/cjs');const {LRC}=require('./src/plugins/synced-lyrics/parsers/lrc.ts');const lyric=many(120,i=>`[${String(Math.floor(i/60)).padStart(2,'0')}:${String(i%60).padStart(2,'0')}.00]line ${i}`).join('\n');const parsed=LRC.parse(lyric);a.ok(parsed.lines.some(x=>x.text==='line 119'&&x.timeInMs===119000));break;
    }
    case 'feature-twinkle-volume':{
      const {scaleVolume,unscaleVolume}=require('./src/volume-utils.js');for(let i=0;i<=100;i++){const raw=scaleVolume(i,[50,200]);a.equal(raw,2*i);a.ok(Math.abs(unscaleVolume(raw,[50,200])-i)<1e-8);}break;
    }
    case 'locale-twinkle-zh':{
      const Translate=require('./src/Translate.js'),dir='src/localization/';
      const fallback=JSON.parse(fs.readFileSync(dir+'en.json')),desired=JSON.parse(fs.readFileSync(dir+'zh_Hans.json'));
      const translator=new Translate(desired,fallback);a.equal(translator.getString('LANGUAGE'),desired.LANGUAGE);a.match(desired.LANGUAGE,/[^\x00-\xff]/);a.ok(Object.keys(desired).length>100);break;
    }
    case 'format-catalogs':{
      const prettier=require('prettier');for(const lang of ['en','zh-CN']){
        const p=`packages/excalidraw/locales/${lang}.json`,formatted=await prettier.format(fs.readFileSync(p,'utf8'),{filepath:p});
        a.ok(formatted.length>10000&&formatted.includes('"labels":'));if(lang==='zh-CN')a.match(formatted,/[^\x00-\xff]/);
      }break;
    }
    case 'feature-blockbench':{
      require('tsx/cjs');require('./js/util/array_util.js');const {BBYaml}=require('./js/util/yaml.ts');const obj=BBYaml.parse(many(240,i=>`item${i}: ${i}`).join('\n'));a.equal(obj.item239,239);break;
    }
    case 'webui-minifier':{
      fs.mkdirSync('third_party/node',{recursive:true});if(!fs.existsSync('third_party/node/node_modules'))fs.symlinkSync(file.resolve('node_modules'),'third_party/node/node_modules','junction');
      const tools='ui/webui/resources/tools',fixtures=tools+'/tests/minify_js';fs.mkdirSync('out',{recursive:true});
      const p=require('node:child_process').spawnSync(process.execPath,[tools+'/minify_js.js','--in_folder',fixtures,'--out_folder','out','foo.js','bar.js'],{encoding:'utf8',timeout:15000});if(p.status!==0)throw Error(String(p.stderr).slice(-1000));
      for(const n of ['foo','bar'])a.equal(fs.readFileSync(`out/${n}.js`,'utf8'),fs.readFileSync(`${fixtures}/${n}_expected.js`,'utf8'));break;
    }
    case 'zy-templates':{
      const vue=require('vue-template-compiler');let count=0;
      for(const name of ['App','components/Film','components/Play','components/History','components/Setting']){
        const parts=vue.parseComponent(fs.readFileSync(`src/${name}.vue`,'utf8'));a.ok(parts.template?.content);
        const res=vue.compile(parts.template.content);a.deepEqual(res.errors,[]);a.ok(res.render.includes('_c('));count+=res.render.length;
      }
      a.ok(count>4000);break;
    }
    case 'pm2':{
      process.env.PM2_HOME=file.resolve('pm2-state');const c=require('pm2/lib/Common');const doc='apps:\n'+many(40,i=>`  - name: service-${i}\n    script: worker-${i}.js`).join('\n');for(let i=0;i<25;i++)a.equal(c.parseConfig(doc,'ecosystem.yaml').apps[39].name,'service-39');break;
    }
    case 'nodecore':{
      const f='release-api.test.cjs';fs.writeFileSync(f,`const t=require('node:test'),a=require('node:assert/strict');const{URLPattern}=globalThis;t('URL routing',()=>{let p=new URLPattern({pathname:'/book/:id'});a.equal(p.exec('http://localhost/book/42').pathname.groups.id,'42')});t('gzip roundtrip',()=>{const z=require('node:zlib');a.equal(z.gunzipSync(z.gzipSync('abc')).toString(),'abc')});`);
      const p=require('node:child_process').spawnSync(process.execPath,['--test','--test-reporter=tap',f],{encoding:'utf8'});a.equal(p.status,0);a.match(p.stdout,/# pass 2/);break;
    }
    default: throw Error('unknown workload');
  }
}
async function run(){
  const [id,mode] = process.argv.slice(2);
  if(mode==='native'||mode==='native-control'){
    if(mode==='native')await work(id);fs.writeFileSync('metrics.native',process.arch);return;
  }
  const counts={parse:0,stringify:0,parseWide:0,stringifyWide:0}; let session;
  const post=(method,params={})=>new Promise((yes,no)=>session.post(method,params,(err,res)=>err?no(err):yes(res)));
  if(mode==='reach'){
    for (const name of ['parse','stringify']){const fn=JSON[name];JSON[name]=function(...args){
      const out=Reflect.apply(fn,this,args);counts[name]++;const text=name==='parse'?args[0]:out;if(typeof text==='string'&&/[^\x00-\xff]/.test(text))counts[name+'Wide']++;return out;};}
  }
  if(mode==='profile'){session=new(require('node:inspector').Session)();session.connect();await post('Profiler.enable');await post('Profiler.start');}
  const t=performance.now(),cpu=process.cpuUsage();await work(id);const ms=performance.now()-t,c=process.cpuUsage(cpu);
  if(mode==='rollup-verify'){
    const mod=file.resolve('node_modules/rollup/dist/native.js');
    a.ok(require.cache[mod]?.loaded,'expected Rollup native.js was not loaded');
    fs.writeFileSync('rollup-verified.json',JSON.stringify({file:file.relative(process.cwd(),mod),version:require('rollup/package.json').version,sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(mod)).digest('hex'),caseNames:globalThis.caseNames}));
  }
  let top,profileSamples;
  if(session){
    const {profile}=await post('Profiler.stop');session.disconnect();
    const nodes=new Map(profile.nodes.map(x=>[x.id,x.callFrame]));const totals={};
    for(const n of profile.samples||[]){const f=nodes.get(n);let u=f.url.replaceAll('\\','/');u=u.includes('/node_modules/')?'pkg:'+u.split('/node_modules/').pop():u.startsWith('node:')?u:u?'driver/other':'runtime';const key=`${u}:${f.functionName||'(anonymous)'}`;totals[key]=(totals[key]||0)+1;}
    profileSamples=profile.samples?.length||0;top=Object.entries(totals).sort((a,b)=>b[1]-a[1]).slice(0,20);
  }
  fs.writeFileSync('metrics.json', JSON.stringify({ms,cpuMs:(c.user+c.system)/1000,arch:process.arch,version:process.version,passedCases:globalThis.passedCases,caseNames:globalThis.caseNames,checkedOutputs:globalThis.checkedOutputs,testBodyMs:globalThis.testBodyMs,...(mode==='reach'?{counts}:{}),...(top?{top,profileSamples}:{})}));
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
