import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

// Reproduce the browser-only ESM projection of the exact upstream factory.
// This keeps all native WASM bytes and C/JS library functions unchanged. The
// only adaptation selects the dedicated browser Worker backend statically and
// replaces the upstream registration with one private Worker-scope symbol.
const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('Usage: node prepare-browser-factory.mjs stock-libheif.js output-libheif.js');
const stock = readFileSync(input, 'utf8');
const stockSHA = createHash('sha256').update(stock).digest('hex');
assert.equal(stockSHA, 'e6cc9fe5a303876738d579b1f9d825284788afa46337ec1717d3e68e5f1b47e7');
const nodeSetup = 'var ENVIRONMENT_IS_NODE=typeof process=="object"&&typeof process.versions=="object"&&typeof process.versions.node=="string";';
const browserSetup = 'var ENVIRONMENT_IS_WEB=typeof window=="object";var ENVIRONMENT_IS_WORKER=typeof importScripts=="function";';
assert.equal(stock.split(browserSetup).length, 2);
const registration = "if (typeof exports === 'object' && typeof module === 'object')\n  module.exports = libheif;\nelse if (typeof define === 'function' && define['amd'])\n  define([], () => libheif);";
assert.equal(stock.split(nodeSetup).length, 2);
assert.equal(stock.split(registration).length, 2);
// The stock post.js convenience classes HeifImage and HeifDecoder have no
// declarations in the generated public .d.ts and are not called by this
// renderer. The low-level typed libheif C/Embind API remains intact, including
// fourcc, all enum aliases, exports, color management and the native binary.
// Drop only those obsolete, otherwise always-retained JS wrappers.
const highLevelStart = stock.indexOf('function StringToArrayBuffer(str)');
const highLevelEnd = stock.indexOf('var fourcc=function(s)', highLevelStart);
assert.ok(highLevelStart >= 0 && highLevelEnd > highLevelStart);
assert.ok(stock.slice(highLevelStart, highLevelEnd).includes('HeifDecoder.prototype.decode'));
const highLevelRegistration = 'Module.HeifImage=HeifImage;Module.HeifDecoder=HeifDecoder;';
assert.equal(stock.split(highLevelRegistration).length, 2);
const browserFactory = (stock.slice(0, highLevelStart) + stock.slice(highLevelEnd))
  .replace(highLevelRegistration, '')
  .replace(nodeSetup, 'var ENVIRONMENT_IS_NODE=false;')
  .replace(browserSetup, 'var ENVIRONMENT_IS_WEB=false;var ENVIRONMENT_IS_WORKER=true;')
  .replace(registration, 'globalThis[Symbol.for("file-viewer/heif/factory")] = libheif;');
// Prefer an explicit source-level revision notice over obscuring this adapter.
const notice = '// Browser Worker script projection by File Viewer; see source/prepare-browser-factory.mjs and THIRD_PARTY_NOTICES.md.\n';
writeFileSync(output, notice + browserFactory);
console.log(createHash('sha256').update(notice + browserFactory).digest('hex'));
