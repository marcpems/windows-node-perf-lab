'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

const shapes = ['clean', 'ascii', 'latin1', 'mixed', 'q2', 'q4', 'q8', 'q16', 'q64', 'q256'];
function text(shape) {
  const gap = Number(shape.slice(1));
  const seed = shape.startsWith('q') ? '水'.repeat(gap - 1) + '"' :
    { clean: '水', ascii: 'node', latin1: 'café', mixed: '東京\n"\\' }[shape];
  return seed.repeat(Math.ceil(4096 / seed.length)).slice(0, 4096);
}
function check() {
  const hash = crypto.createHash('sha256');
  for (const shape of shapes) {
    const raw = text(shape);
    for (const length of [0, 1, 7, 8, 15, 16, 17, 127, 4096]) {
      for (const tail of ['', '\0\n"\\', '\ud800', '\udfff', '🎈', 'é']) {
        const s = raw.slice(0, length) + tail;
        const obj = { message: s, id: 1 };
        for (const value of [s, obj, [s], { [s]: s }]) {
          const json = JSON.stringify(value);
          assert.deepEqual(JSON.parse(json), value);
          hash.update(JSON.stringify([json]) + '\n');
        }
      }
    }
  }
  for (const invalid of ['"水\\x"', '"水\n"', '"水\\u08xx"', '"水\\"', '{"水":}']) {
    assert.throws(() => JSON.parse(invalid), SyntaxError);
  }
  return hash.digest('hex');
}
function sample(op, container, shape, warmMs, timeMs) {
  const s = text(shape);
  const input = container === 'object' ? { message: s, id: 1 } : s;
  const json = JSON.stringify(input);
  assert.deepEqual(JSON.parse(json), input);
  const work = op === 'stringify' ? () => JSON.stringify(input).length :
    container === 'object' ? () => JSON.parse(json).message.length : () => JSON.parse(json).length;
  const expected = op === 'stringify' ? json.length : s.length;
  function run(ms) {
    let ops = 0, sum = 0, ns;
    const start = process.hrtime.bigint();
    do {
      for (let i = 0; i < 128; i++) sum += work();
      ops += 128;
      ns = Number(process.hrtime.bigint() - start);
    } while (ns < ms * 1e6);
    assert.equal(sum, expected * ops);
    return { ops, ns };
  }
  run(warmMs);
  return run(timeMs);
}
function driver(stock, candidate, mode, outfile) {
  const ops = mode === 'split' ? ['stringify','parse'] : ['parse','stringify'];
  const rows = [], bins = [stock, candidate].map(p => path.resolve(p));
  const digest = bins.map(bin => execFileSync(bin,[__filename,'check'],{encoding:'utf8'}).trim());
  assert.equal(digest[0],digest[1]);
  const all = ops.flatMap((op, index) => ['bare', 'object'].flatMap(container =>
    (index === 0 ? shapes : ['clean','q2','q8','latin1']).map(shape => [op,container,shape])));
  const rounds = 8;
  for (let round = 0; round < rounds; round++) {
    // Rotate then reverse case order, and counterbalance AB/BA for every case.
    for (let j = 0; j < all.length; j++) {
      const idx = (round * 5 + (round % 2 ? all.length - 1 - j : j)) % all.length;
      const [op,container,shape] = all[idx];
      const order = (round + idx) % 2 ? [1,0] : [0,1];
      const row = {round,op,container,shape,order};
      for (const k of order) {
        row[k ? 'candidate' : 'stock'] = JSON.parse(execFileSync(bins[k],
          [__filename,'sample',op,container,shape,500,1100],{encoding:'utf8'}));
      }
      rows.push(row);
    }
    console.log(`round ${round + 1}/${rounds}`);
  }
  const binaries = bins.map(bin => ({
    sha256: crypto.createHash('sha256').update(fs.readFileSync(bin)).digest('hex'),
    config: JSON.parse(execFileSync(bin,['-p',
      'JSON.stringify({arch:process.arch,version:process.version,v8:process.versions.v8,flags:Object.fromEntries(Object.entries(process.config.variables).filter(([k])=>/lto|pgo|temporal|asm|arch|snapshot|code_cache/.test(k)))})'],{encoding:'utf8'})),
  }));
  assert.equal(binaries[0].config.arch,binaries[1].config.arch);
  fs.writeFileSync(outfile,JSON.stringify({ mode,host:os.cpus()[0].model,logical:os.cpus().length,
    os:os.release(),digest,binaries,warmMs:500,sampleMs:1100,rows }),{flag:'wx'});
}
const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'check') console.log(check());
else if (cmd === 'sample') console.log(JSON.stringify(sample(...args)));
else if (cmd === 'run') driver(...args);
else throw Error('expected check, sample or run');
