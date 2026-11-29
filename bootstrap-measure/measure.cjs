'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const [baseline, candidate, mode, output] = process.argv.slice(2);
const dir = path.join(process.cwd(), 'timed-bin');
fs.mkdirSync(dir, { recursive: true });
const exe = path.join(dir, 'node.exe');
const env = { ...process.env, NODE_DISABLE_COMPILE_CACHE: '1', NODE_NO_WARNINGS: '1' };
for (const name of ['NODE_OPTIONS','NODE_COMPILE_CACHE','NODE_V8_COVERAGE']) delete env[name];
const usage = `const u=require('internal/test/binding').internalBinding('builtins').getCacheUsage();
console.log(JSON.stringify({snapshot:Array.from(u.compiledInSnapshot).length,
  cached:Array.from(u.compiledWithCache).length,flag:process.config.variables.node_use_node_snapshot}));`;
function run(args) {
  const start = process.hrtime.bigint();
  const p = spawnSync(exe, args, { env, encoding: 'utf8' });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ifError(p.error);
  assert.equal(p.status, 0, p.stderr);
  return { ms, stdout: p.stdout.trim() };
}
const modes = mode === 'aa' ? ['a','b'] : ['baseline','snapshot','off'];
const rows = [], controls = {};
const median = values => {
  const v = [...values].sort((a,b) => a-b), n = v.length;
  return n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2;
};
// Rotate and reverse to balance order in blocks of six. Each executable is
// staged to the same path outside timing, then warmed before measured launches.
for (let round = 0; round < 36; ++round) {
  const shift = round % modes.length;
  const order = modes.slice(shift).concat(modes.slice(0, shift));
  if (modes.length === 3 && Math.floor(round / 3) % 2) order.reverse();
  for (const label of order) {
    fs.copyFileSync(['baseline','a'].includes(label) ? baseline : candidate, exe);
    const flags = label === 'off' ? ['--no-node-snapshot'] : [];
    if (!controls[label]) {
      controls[label] = JSON.parse(run([...flags,'--expose-internals','-e',usage]).stdout);
      if (mode !== 'aa') {
        assert.equal(controls[label].snapshot > 0, label === 'snapshot');
        assert.equal(controls[label].cached, 0);
      }
    }
    run([...flags,'-e','0']);
    const launches = Array.from({length: 3}, () => run([...flags,'-e','0']).ms);
    const rss = Number(run([...flags,'-p','process.memoryUsage.rss()']).stdout);
    assert.ok(Number.isSafeInteger(rss) && rss > 0);
    rows.push({round,label,launches,ms:median(launches),rss});
  }
}
const reference = modes[0], stats = {};
for (const label of modes) {
  const observed = rows.filter(r => r.label === label);
  const ref = rows.filter(r => r.label === reference);
  stats[label] = { medianLaunchMs: median(observed.map(r=>r.ms)), medianRSSBytes: median(observed.map(r=>r.rss)),
    ratioToBaseline:median(observed.map((r,i)=>r.ms/ref[i].ms)),
    rssDifference:median(observed.map((r,i)=>r.rss-ref[i].rss)) };
}
fs.writeFileSync(output, JSON.stringify({controls,stats,rows},null,2));
console.log(stats,controls);
