'use strict';
process.env.WIN_PATH_PROBE = 'verify';
const stock = require('./preload.cjs');
const split = require('node:path').win32.resolve;
const assert = require('node:assert/strict');
function result(fn, args) {
  try { return ['ok', fn(...args)]; } catch (e) { return [e.name, e.code, e.message]; }
}
const args = [undefined, null, 0, {}, '.', '..', '', '\\', '/', 'C:', 'C:\\', 'C:\\a\\b',
  'C:/a/b', '\\\\server\\share', '\\\\?\\C:\\foo', '\\\\.\\pipe\\p', 'D:rel', 'C:\\a\\.\\b',
  'C:\\a\\..\\b', 'C:\\a\\\\b', 'C:\\中文\\e\u0301', 'e.f', '.git', 'trailing.', 'a\n',
  's:t', 'nul\0', 'x/y', 'x\\y', 'a', 'b', 'C:\\a.', 'Z:\\a '];
let n = 0;
function check(v) { assert.deepEqual(result(split,v),result(stock,v)); n++; }
check([]);
for (const a of args) { check([a]); for (const b of args) { check([a,b]); check([null,a,b]); } }
console.log(`equivalent: ${n}`);
