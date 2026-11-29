'use strict';
const cp = require('node:child_process');
const original = cp.spawnSync;
let calls = 0;
cp.spawnSync = function(file, args) {
  if(file===process.execPath && Array.isArray(args) && args.some(a=>typeof a==='string' && a.includes('getReport().header'))) ++calls;
  return Reflect.apply(original,this,arguments);
};
process.on('exit',()=>process.stderr.write(`ROLLUP_REPORT_CHILDREN=${calls}\n`));
