import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs';
import { writeBundleNotices } from '../../../build-support/bundle-notices.mjs';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const result = await build({
  bundle: true,
  entryPoints: [resolve(packageDir, 'src/worker-entry.ts')],
  format: 'esm',
  minify: true,
  metafile: true,
  outfile: resolve(packageDir, 'dist/worker/pptx.worker.js'),
  platform: 'browser',
  target: ['es2019'],
});
// Consumers can copy this single file to their own origin. All parser codecs
// must be available there even when no other dependencies are installed.
const outputs = Object.values(result.metafile.outputs);
assert.equal(outputs.length, 1, 'PPTX parser must have a single Worker entry');
assert.equal(outputs[0].imports.length, 0, 'PPTX Worker must not load external modules');
await writeBundleInventory(Object.keys(result.metafile.inputs), resolve(packageDir, '.build/worker-inputs.json'));
await writeBundleNotices(result.metafile, resolve(packageDir, 'dist/worker.THIRD_PARTY_LICENSES.txt'));
