const fs = require('node:fs');
const path = require('node:path');
const {threadId} = require('node:worker_threads');
const record = (kind, fields) => fs.appendFileSync(
  path.join(process.env.PROBE_DIR,`${process.pid}-${threadId}.jsonl`),
  JSON.stringify({kind,pid:process.pid,ppid:process.ppid,threadId,...fields})+'\n'
);
record('runtime',{exe:process.execPath,arch:process.arch,options:process.env.NODE_OPTIONS,
  argv:process.execArgv,version:process.version,snapshot:process.config.variables.node_use_node_snapshot,
  codeCache:process.config.variables.node_use_node_code_cache});
if(process.env.PROBE_ROLLUP==='1'){
  const cp=require('node:child_process'),Module=require('node:module');
  const compile=Module.prototype._compile,dlopen=process.dlopen;
  Module.prototype._compile=function(code,filename,...rest){
    if(typeof code==='string'&&code.includes('win32-x64-gnu')&&code.includes('win32-x64-msvc')&&code.includes('getReport'))
      record('loader-source',{target:filename,sha256:require('node:crypto').createHash('sha256').update(code).digest('hex'),
        mentionsRollup:/rollup/i.test(code),rollupPackage:code.includes('@rollup/rollup-'),selector:code.includes('isMingw32')});
    return Reflect.apply(compile,this,arguments);
  };
  process.dlopen=function(module,filename,...rest){
    const result=Reflect.apply(dlopen,this,arguments);
    if(/rollup/i.test(filename))record('binding',{target:filename});
    return result;
  };
  const load=Module._load, sync=cp.spawnSync;
  Module._load=function(spec,parent,...rest){
    const value=Reflect.apply(load,this,[spec,parent,...rest]);
    if(/(?:^|[/\\])native(?:\.js)?$/.test(spec)||spec.startsWith('@rollup/rollup-')){
      const target=Module._resolveFilename(spec,parent);
      if(/[/\\]rollup[/\\]dist[/\\]native\.js$/.test(target)||spec.startsWith('@rollup/rollup-'))
        record('require',{target,from:parent?.filename});
    }
    return value;
  };
  cp.spawnSync=function(exe,args,...rest){
    if(Array.isArray(args)&&args.some(arg=>typeof arg==='string'&&/\bgetReport\s*\(/.test(arg)))
      record('report-spawn',{exe,args,stack:new Error().stack});
    return Reflect.apply(sync,this,arguments);
  };
  Module.syncBuiltinESMExports();
}
