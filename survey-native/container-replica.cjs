'use strict';
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const seeds = {clean:'中文', mixed:'中文\n"\\', q8:'文'.repeat(7)+'"', latin1:'café'};
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
function sample(op, container, shape, construction, fixture, warm, ms) {
  const seed = seeds[shape];
  const s = construction === 'overlong-slice' ? seed.repeat(4096).slice(0,4096) :
    construction === 'common-bytes' ? fs.readFileSync(path.join(fixture,shape+'.txt'),'utf8') :
    seed.repeat(Math.ceil(4096/seed.length)).slice(0,4096);
  const input = container === 'object' ? {message:s,id:1} : s;
  const jsonFile = path.join(fixture,`${shape}-${container}.json`);
  const json = op !== 'parse' ? null : construction === 'common-bytes' ?
    fs.readFileSync(jsonFile,'utf8') : JSON.stringify(input);
  const work = op === 'stringify' ? () => JSON.stringify(input).length :
    container === 'object' ? () => JSON.parse(json).message.length : () => JSON.parse(json).length;
  const expectedLength = op === 'parse' ? 4096 : fs.readFileSync(jsonFile,'utf8').length;
  function run(limit) {
    let ops=0,sum=0,ns;
    const t=process.hrtime.bigint();
    do {
      for(let j=0;j<128;j++) sum+=work();
      ops+=128; ns=Number(process.hrtime.bigint()-t);
    } while(ns < limit*1e6);
    assert.equal(sum,expectedLength*ops);
    return {ops,ns};
  }
  run(warm);
  const row=run(ms);
  assert.equal(s,fs.readFileSync(path.join(fixture,shape+'.txt'),'utf8'));
  if(op==='stringify') assert.equal(JSON.stringify(input),fs.readFileSync(jsonFile,'utf8'));
  else assert.deepEqual(JSON.parse(json),input);
  return row;
}
function driver(stock,split,out) {
  const bins=[stock,split].map(p=>path.resolve(p)), root=path.dirname(bins[0]);
  // Both slots run at the same executable pathname; the link target changes only between processes.
  const dir=path.join(root,'replica-active'), active=path.join(dir,'node.exe');
  fs.mkdirSync(dir);
  const files={};
  function save(name,str) {
    const bytes=Buffer.from(str,'utf8');
    fs.writeFileSync(path.join(dir,name),bytes,{flag:'wx'});
    files[name]=hash(bytes);
  }
  const cases=[];
  for(const [shape,seed] of Object.entries(seeds)){
    const text=seed.repeat(4096).slice(0,4096);save(shape+'.txt',text);
    for(const container of ['bare','object']){
      save(`${shape}-${container}.json`,JSON.stringify(container==='bare'?text:{message:text,id:1}));
      for(const construction of ['minimum-repeat','overlong-slice','common-bytes'])
        cases.push({op:'stringify',container,shape,construction,pair:'AB'});
      if(shape!=='mixed'){
        for(const construction of ['own-JSON.stringify','common-bytes'])
          cases.push({op:'parse',container,shape,construction,pair:'AB'});
      }
    }
  }
  for(const [op,container,shape] of [['parse','bare','clean'],['parse','object','q8'],
    ['stringify','bare','clean'],['stringify','object','latin1']]){
    cases.push({op,container,shape,construction:'common-bytes',pair:'AA'});
  }
  const rows=[];
  let linked=-1;
  const delayWord=new Int32Array(new SharedArrayBuffer(4));
  for(let round=0;round<8;round++){
    for(let i=0;i<cases.length;i++){
      const idx=(round*7+(round%2?cases.length-1-i:i))%cases.length;
      const c=cases[idx],order=(round+idx)%2?[1,0]:[0,1],r={round,...c,order};
      for(const k of order){
        const next=c.pair==='AA'?0:k;
        if(linked!==next){
          // A completed Windows process can leave its executable briefly locked by a scanner.
          for(let attempt=0;;attempt++){
            try{
              if(fs.existsSync(active)) fs.unlinkSync(active);
              fs.linkSync(bins[next],active);
              break;
            }catch(e){
              if(!['EBUSY','EACCES','EPERM','EEXIST'].includes(e.code)||attempt>=240) throw e;
              Atomics.wait(delayWord,0,0,250);
            }
          }
          linked=next;
        }
        r[k?'candidate':'stock']=JSON.parse(cp.execFileSync(active,[__filename,'sample',
          c.op,c.container,c.shape,c.construction,dir,500,1100],{encoding:'utf8'}));
      }
      rows.push(r);
    }
    fs.writeFileSync(out+'.partial',JSON.stringify({rounds:round+1,rows}));
    console.log(`round ${round+1}/8`);
  }
  fs.writeFileSync(out,JSON.stringify({host:os.cpus()[0].model,logical:os.cpus().length,os:os.release(),
    hashes:bins.map(bin=>hash(fs.readFileSync(bin))),files,warmMs:500,sampleMs:1100,rows}),{flag:'wx'});
  fs.unlinkSync(out+'.partial');
}
const [cmd,...args]=process.argv.slice(2);
if(cmd==='run') driver(...args);
else if(cmd==='sample') console.log(JSON.stringify(sample(...args)));
else throw Error('expected run or sample');
