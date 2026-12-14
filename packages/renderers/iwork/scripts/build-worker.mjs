import assert from 'node:assert/strict'
import { build as buildBundle } from 'esbuild'
import { captureBundleEvidence } from '../../../build-support/bundle-evidence.mjs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const evidence = captureBundleEvidence(buildBundle, packageDir, 'workers')
const workerOutput = resolve(packageDir, 'dist/iwork.worker.js')
const parserOutput = resolve(packageDir, 'dist/iwork.parser.js')

// Keep the Worker self contained for hosts that copy just one URL. Its ESM
// exports also serve the /parser API without duplicating Protobuf and XLSX.
const result = await evidence.build({
  entryPoints: [resolve(packageDir, 'src/iwork.worker.ts')],
  outfile: workerOutput,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2017',
  minify: true,
  legalComments: 'eof'
})
const outputs = Object.values(result.metafile.outputs)
assert.equal(outputs.length, 1)
assert.deepEqual(outputs[0].imports, [])
assert.deepEqual(outputs[0].exports, ['inspectIworkContainer', 'parseIworkDocument'])
const entry = await readFile(parserOutput, 'utf8')
assert.match(entry.replace(/^\/\/.*$/gm, '').trim(), /^export \{ inspectIworkContainer, parseIworkDocument \} from ['"]\.\/iwork\.worker\.js['"];$/)
const worker = await readFile(workerOutput, 'utf8')
await writeFile(workerOutput, worker.replace(/[ \t]+$/gm, ''))
// Type declarations still refer to parser.d.ts. No runtime imports parser.js.
await rm(resolve(packageDir, 'dist/parser.js'), { force: true })
await evidence.finish()
console.log('[renderer-iwork] Built a shared module Worker and ES2017 parser.')
