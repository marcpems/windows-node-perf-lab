'use strict'
const fs = require('node:fs')
const os = require('node:os')
const { Session } = require('node:inspector')
const { performance } = require('node:perf_hooks')
const mode = process.env.PROBE_MODE
const calls = {}, ms = {}, ticks = {}
let state = 'first'
if (mode === 'mock') {
  os.networkInterfaces = () => {
    calls.mock = (calls.mock || 0) + 1
    if (state === 'down') throw new Error('synthetic unavailability')
    if (state === 'empty') return {}
    return { fixture: (state === 'first'
      ? ['192.0.2.1', '2001:db8::1', '192.0.2.1'] : ['198.51.100.1']).map(address => ({ address })) }
  }
  globalThis.syntheticNetwork = {
    change: next => { state = next },
    count: () => calls.mock || 0,
  }
  state = process.env.PROBE_STATE || 'first'
} else {
  for (const key of ['networkInterfaces', 'hostname', 'homedir', 'uptime']) {
    const orig = os[key]
    os[key] = function (...args) {
      const label = key !== 'networkInterfaces' ? key :
        /\bgetLocalAddresses\b[^\r\n]*\([^\r\n]*[\\/]definitions[\\/]definitions\.js:/.test(new Error().stack)
          ? 'configInterfaces' : 'otherInterfaces'
      calls[label] = (calls[label] || 0) + 1
      const t = performance.now()
      try { return Reflect.apply(orig, this, args) } finally {
        ms[label] = (ms[label] || 0) + performance.now() - t
      }
    }
  }
  // The full CPU profile stays in memory. Emit only classified sample counts.
  const s = new Session()
  s.connect()
  const scriptKinds = new Map()
  const kind = url => url === 'node:os' ? 'os' :
    /[\\/]definitions[\\/]definitions\.js$/.test(url) ? 'config' : null
  s.on('Debugger.scriptParsed', ({ params: { url, scriptId } }) => {
    const k = kind(url)
    if (k) scriptKinds.set(scriptId, k)
  })
  s.post('Debugger.enable')
  s.post('Profiler.enable')
  s.post('Profiler.start')
  process.on('exit', () => s.post('Profiler.stop', (err, { profile }) => {
    if (err) throw err
    const parents = new Map(), frames = new Map()
    for (const { id, children = [], callFrame } of profile.nodes) {
      frames.set(id, callFrame)
      for (const child of children) parents.set(child, id)
    }
    ticks.total = profile.samples.length
    for (let id of profile.samples) {
      const leaf = frames.get(id)
      let config = false, iface = false, label = 'otherChecked'
      for (; id; id = parents.get(id)) {
        const f = frames.get(id)
        const k = kind(f.url) || scriptKinds.get(f.scriptId)
        if (f.functionName === 'getLocalAddresses' && k === 'config') config = true
        if (f.functionName === 'networkInterfaces' && k === 'os') iface = true
        for (const k of ['hostname', 'homedir', 'uptime']) if (f.functionName === k) label = k
      }
      if (iface && config) ticks.underConfigInterfaces = (ticks.underConfigInterfaces || 0) + 1
      if (leaf.functionName !== 'checkError' || (kind(leaf.url) || scriptKinds.get(leaf.scriptId)) !== 'os') continue
      if (iface) label = config ? 'configInterfaces' : 'otherInterfaces'
      ticks[label] = (ticks[label] || 0) + 1
    }
    fs.writeFileSync(process.env.PROBE_OUTPUT, JSON.stringify({ calls, ms, ticks }))
    s.disconnect()
  }))
}
