'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const [root, variant, scenario] = process.argv.slice(2)
const net = globalThis.syntheticNetwork
const config = path.join(root, 'node_modules', '@npmcli', 'config', 'lib')
const { getTypesFromDefinitions } = require(config)
const { definitions, defaults, flatten } = require(path.join(config, 'definitions'))
const key = 'local-address', def = definitions[key]
const types = () => getTypesFromDefinitions(definitions).types
const t = types(), lazy = variant === 'lazy'
assert.equal(net.count(), lazy ? 0 : 1)
assert.equal(defaults[key], null)
assert.equal(flatten({ [key]: null }).localAddress, null)
const desc = def.describe()
assert.equal(net.count(), lazy ? 0 : 1)
if (scenario === 'change') {
  net.change('next')
  assert.deepEqual(t[key], lazy ? [null, '198.51.100.1'] : [null, '192.0.2.1', '2001:db8::1', '192.0.2.1'])
  const first = t[key]
  net.change('down')
  assert.equal(first, t[key])
  assert.deepEqual(types()[key], lazy ? [null] : first)
  net.change('first')
  assert.deepEqual(types()[key], [null, '192.0.2.1', '2001:db8::1', '192.0.2.1'])
} else {
  const before = net.count()
  const usage = def.usage
  assert.equal(net.count() - before, lazy ? 1 : 0)
  process.stdout.write(JSON.stringify({ usage, type: t[key], desc, flattened: flatten({ [key]: '192.0.2.1' }) }))
}
