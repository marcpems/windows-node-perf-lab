'use strict'
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')

// Operate only on in-memory text verified against the pinned distribution.
module.exports = root => {
  const lib = path.join(root, 'node_modules', '@npmcli', 'config', 'lib')
  const edit = (file, hash, replacements) => {
    const bytes = fs.readFileSync(path.join(lib, file))
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), hash)
    const crlf = bytes.includes('\r\n')
    let text = bytes.toString().replaceAll('\r\n', '\n')
    for (const [from, to] of replacements) {
      assert.equal(text.split(from).length, 2)
      text = text.replace(from, () => to)
    }
    return [path.join(lib, file), bytes, crlf ? text.replaceAll('\n', '\r\n') : text]
  }
  return [
    edit('definitions/definitions.js', '476020a357a327be147f8d3c4f15a6e508f677c25a358ad77c609d2c4cc2b710', [
      ['    type: getLocalAddresses(),', "    hint: '<local-address>',"],
      ["  }),\n  location: new Definition", "  }, getLocalAddresses),\n  location: new Definition"],
    ]),
    edit('definitions/definition.js', '2c075846e81dba93d811714fd4058733554869923a9c547b861b85ed1c97574e', [
      ['constructor (key, def)', 'constructor (key, def, getType)'],
      ['class Definition {', `const computed = (obj, key, get) => Object.defineProperty(obj, key, {
  enumerable: true, configurable: true, get,
  set: value => Object.defineProperty(obj, key, {
    enumerable: true, configurable: true, writable: true, value,
  }),
})

class Definition {`],
      ['    this.validate()', `    if (getType) {
      computed(this, 'type', getType)
    }
    this.validate()`],
      ['    if (!this.usage) {', `    if (getType && !this.usage) {
      computed(this, 'usage', () => describeUsage(this))
    } else if (!this.usage) {`],
      ['const describeUsage = def => {', 'const describeUsage = def => {\n  const type = def.type'],
      ...(() => {
        const from = fs.readFileSync(path.join(lib, 'definitions/definition.js'), 'utf8').replaceAll('\r\n', '\n')
        const body = from.slice(from.indexOf("  let key = ''"), from.indexOf('const describeType'))
        return [[body, body.replaceAll('def.type', 'type')]]
      })(),
    ]),
    edit('index.js', '6c62d0afd091ad34f1236c468924b7cc9d789ffd925e52408f5ea28875df418f', [
      ['    types[key] = def.type', `    if (Object.getOwnPropertyDescriptor(def, 'type')?.get) {
      // One consistent allow-list for a config parse, not a process-wide inventory.
      const set = value => Object.defineProperty(types, key, {
        value, writable: true, enumerable: true, configurable: true,
      })
      Object.defineProperty(types, key, {
        enumerable: true, configurable: true, set,
        get: () => {
          const value = def.type
          set(value)
          return value
        },
      })
    } else {
      types[key] = def.type
    }`],
    ]),
  ]
}
