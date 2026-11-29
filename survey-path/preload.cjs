'use strict';
const path = require('node:path').win32;
const original = path.resolve;
const mode = process.env.WIN_PATH_PROBE;
if (!['stock', 'candidate', 'counts', 'verify'].includes(mode)) throw Error('mode');
const counts = { single: 0, child: 0, fallback: 0 };
// Conservative subset: a normalized drive-absolute path, not UNC/device,
// relative, drive-relative or a name requiring component normalization.
function plain(s) {
  return typeof s === 'string' && /^[a-z]:\\/i.test(s) && !s.endsWith('\\') &&
    !s.includes('/') && !s.includes('\\\\') && !s.includes('\\.');
}
function leaf(s) {
  return typeof s === 'string' && s.length !== 0 && !/[\\/:]/.test(s) && s !== '.' && s !== '..';
}
if (mode !== 'stock') {
  path.resolve = function resolve(base, name) {
    let kind = 'fallback';
    if (arguments.length === 1 && plain(base)) kind = 'single';
    else if (arguments.length === 2 && leaf(name) && plain(base)) kind = 'child';
    if (mode === 'counts') {
      counts[kind]++;
      return Reflect.apply(original, this, arguments);
    }
    if (kind === 'single') return base;
    if (kind === 'child') return base + '\\' + name;
    return Reflect.apply(original, this, arguments);
  };
}
if (mode === 'counts') process.on('exit', () => process.stderr.write('PATH_PROBE=' + JSON.stringify(counts) + '\n'));
module.exports = original;
