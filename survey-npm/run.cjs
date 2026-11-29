'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { performance } = require('node:perf_hooks')
const { createHash } = require('node:crypto')
const patch = require('./patch.cjs')

const [out, stage = 'all'] = process.argv.slice(2)
assert(out && !fs.existsSync(out))
assert.equal(process.platform, 'win32')
assert.equal(process.version, 'v26.13.1')
const src = path.join(path.dirname(process.execPath), 'node_modules', 'npm')
assert.equal(require(path.join(src, 'package.json')).version, '11.20.0')
const work = fs.mkdtempSync(path.resolve('npm-ab-'))
const at = (...p) => path.join(work, ...p)
const report = { arch: process.arch, node: process.version, npm: '11.20.0',
  exeSha256: createHash('sha256').update(fs.readFileSync(process.execPath)).digest('hex'),
  diagnostic: [], checks: 0, pairs: [] }
const slots = [at('a'), at('b')], fixture = at('project')
const probe = path.join(__dirname, 'probe.cjs'), semantic = path.join(__dirname, 'semantics.cjs')
const env = { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec,
  PATH: path.dirname(process.execPath), TEMP: at('temp'), TMP: at('temp'),
  USERPROFILE: at('home'), HOME: at('home'), LOCALAPPDATA: at('local'), APPDATA: at('app'),
  npm_config_cache: at('cache'), npm_config_userconfig: at('user.npmrc'),
  npm_config_globalconfig: at('global.npmrc'), npm_config_prefix: at('prefix'),
  npm_config_update_notifier: 'false', npm_config_logs_max: '0',
  npm_config_ignore_scripts: 'true', npm_config_offline: 'true',
  NODE_DISABLE_COMPILE_CACHE: '1', NO_COLOR: '1', CI: 'true' }
const cli = slot => path.join(slot, 'bin', 'npm-cli.js')
const commands = { query: ['query', '*'], list: ['ls', '--depth=0', '--json'],
  pkg: ['pkg', 'get', 'name'], explicit: ['pkg', 'get', 'name', '--local-address=127.0.0.1'],
  version: ['--version'], nodeControl: null }
const args = (slot, key) => commands[key] ? [cli(slot), ...commands[key], '--offline', '--loglevel=silent'] : ['-e', 'void 0']
function run (argv, extra = {}) {
  const start = performance.now()
  const r = spawnSync(process.execPath, argv, { cwd: fixture, env: { ...env, ...extra },
    encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 32 * 1024 * 1024 })
  const ms = performance.now() - start
  assert.ifError(r.error)
  return { ms, status: r.status, stdout: r.stdout, stderr: r.stderr }
}
const compare = (a, b, label) => {
  // Arborist's async tree load can insert the same graph edges in different
  // orders in two *stock* runs. Compare every field, but order edge sets.
  if (label === 'query') {
    for (const r of [a, b]) {
      const nodes = JSON.parse(r.stdout)
      assert(nodes.length > 10)
      for (const node of nodes) {
        node.from.sort()
        node.to.sort()
      }
      r.stdout = JSON.stringify(nodes)
    }
  }
  for (const k of ['status', 'stdout', 'stderr']) assert(a[k] === b[k], `${label}: ${k} mismatch`)
  ++report.checks
}
try {
  for (const d of ['home', 'temp', 'local', 'app', 'prefix']) fs.mkdirSync(at(d))
  for (const f of ['user.npmrc', 'global.npmrc']) fs.writeFileSync(at(f), '')
  for (const p of [...slots, fixture]) fs.cpSync(src, p, { recursive: true })
  // The bundled project can have missing development dependencies; use a valid
  // installed production tree, without network, installs or lifecycle scripts.
  const pkgPath = path.join(fixture, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath))
  delete pkg.devDependencies
  delete pkg.workspaces
  fs.writeFileSync(pkgPath, JSON.stringify(pkg))
  const patches = slots.map(patch)
  const select = lazyIndex => patches.forEach((files, i) => {
    for (const [file, stock, lazy] of files) fs.writeFileSync(file, i === lazyIndex ? lazy : stock)
  })
  select(1)
  if (stage !== 'time') {
    for (const state of ['first', 'empty', 'down']) {
      for (const scenario of ['stable', ...(state === 'first' ? ['change'] : [])]) {
        const results = slots.map((slot, i) => run(['-r', probe, semantic, slot, i ? 'lazy' : 'stock', scenario],
          { PROBE_MODE: 'mock', PROBE_STATE: state }))
        assert(results.every(r => r.status === 0), 'metadata ' + state + '/' + scenario)
        compare(...results, 'metadata')
      }
    }
    // Compare CLI output and warnings byte for byte, using the *same* slot
    // for both variants so differences in error paths cannot be hidden.
    for (const [state, source, value] of [
      ['first','flag','192.0.2.1'], ['first','flag','2001:db8::1'],
      ['first','flag','198.51.100.1'], ['first','flag','null'],
      ['empty','env','192.0.2.1'], ['down','rc','192.0.2.1'],
      ['first','env','2001:db8::1'], ['first','rc','192.0.2.1'],
    ]) {
      fs.writeFileSync(at('user.npmrc'), source === 'rc' ? 'local-address=' + value : '')
      const results = [1, 0].map(lazySlot => {
        select(lazySlot)
        return run(['-r', probe, cli(slots[0]), 'config', 'get', 'local-address',
          ...(source === 'flag' ? ['--local-address=' + value] : [])],
        { PROBE_MODE: 'mock', PROBE_STATE: state, ...(source === 'env' ? { npm_config_local_address: value } : {}) })
      })
      assert.equal(results[0].status, 0)
      // config get reads unvalidated file/env strings; argv is cleaned by nopt.
      const rejected = source === 'flag' && value === '198.51.100.1'
      assert.equal(results[0].stderr.includes('invalid config'), rejected, 'expected validation warning')
      assert.equal(results[0].stdout.trim(), rejected ? 'null' : value)
      compare(...results, 'config')
    }
    for (const [state, value] of [['first', '192.0.2.1'], ['first', '198.51.100.1'], ['down', '192.0.2.1']]) {
      const results = [1, 0].map(lazySlot => {
        fs.writeFileSync(at('user.npmrc'), '')
        select(lazySlot)
        const r = run(['-r', probe, cli(slots[0]), 'config', 'set', 'local-address=' + value],
          { PROBE_MODE: 'mock', PROBE_STATE: state })
        r.saved = fs.existsSync(at('user.npmrc')) ? fs.readFileSync(at('user.npmrc'), 'utf8') : null
        return r
      })
      assert.equal(results[0].status, 0)
      assert.equal(results[0].stderr.includes('omitting invalid config values'), state === 'down' || value === '198.51.100.1')
      assert(results[0].saved === results[1].saved)
      compare(...results, 'config set')
    }
    fs.writeFileSync(at('user.npmrc'), '')
    select(1)
    for (const key of ['query', 'explicit']) for (let rep = 0; rep < (key === 'query' ? 4 : 1); ++rep) for (const i of rep % 2 ? [1, 0] : [0, 1]) {
      const r = run(['-r', probe, ...args(slots[i], key)], { PROBE_OUTPUT: at('diag.json') })
      assert.equal(r.status, 0)
      if (key === 'query') assert(JSON.parse(r.stdout).length > 10)
      const d = JSON.parse(fs.readFileSync(at('diag.json')))
      assert.equal(d.calls.configInterfaces || 0, i && key === 'query' ? 0 : 1,
        `${key}/${i}: ${JSON.stringify(d.calls)}`)
      report.diagnostic.push({ key, lazy: !!i, ...d })
    }
  }
  if (stage !== 'verify') {
    const focused = stage === 'explicit-repeat'
    const keys = focused ? ['explicit', 'pkg', 'nodeControl'] : Object.keys(commands)
    const rounds = focused ? 24 : 12
    for (let round = 0; round < rounds; ++round) {
      const lazySlot = round < rounds / 2 ? 1 : 0
      if (round === 0 || round === rounds / 2) {
        select(lazySlot)
        for (const key of keys) for (const slot of slots) run(args(slot, key))
      }
      for (let j = 0; j < keys.length; ++j) {
        const key = keys[(j + round) % keys.length]
        const lazyFirst = (round + keys.indexOf(key)) % 2 === 1
        const pair = {}
        for (const lazy of [lazyFirst, !lazyFirst]) {
          pair[lazy ? 'lazy' : 'stock'] = run(args(slots[lazy ? lazySlot : 1-lazySlot], key))
        }
        assert.equal(pair.stock.status, 0, key)
        compare(pair.stock, pair.lazy, key)
        report.pairs.push({ round, key, lazySlot, lazyFirst, stock: pair.stock.ms, lazy: pair.lazy.ms })
      }
    }
  }
  fs.writeFileSync(out, JSON.stringify(report), { flag: 'wx' })
} finally {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 })
}
