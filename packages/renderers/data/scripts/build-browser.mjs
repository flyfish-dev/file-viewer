import { createRequire } from 'node:module'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { writeBundleNotices } from '../../../build-support/bundle-notices.mjs'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { browserRuntimeOptions } from '../../../build-support/browser-runtime-options.mjs'
import { writePrebundledNoticeReceipt } from '../../../build-support/prebundled-notices.mjs'

const require = createRequire(import.meta.url)
const output = new URL('../dist/vendor/', import.meta.url)
await mkdir(output, { recursive: true })

// Only the browser readers ship. Keep the Avro fixture encoder, Node shims
// and sql.js debug, Worker and asm.js builds out of the runtime package.
const [browserWasm, shippedWasm] = await Promise.all(
  ['sql-wasm-browser.wasm', 'sql-wasm.wasm'].map(name => readFile(require.resolve('sql.js/dist/' + name)))
)
if (!browserWasm.equals(shippedWasm)) {
  throw new Error('The sql.js browser runtime requires a different WASM than the data asset pack.')
}

const readers = [
  ['../src/avro.ts', 'avro.js'],
  ['./parquet-codec.js', 'vendor/parquet.js'],
  ['./psd-codec.js', 'vendor/psd.js'],
  ['sql.js/dist/sql-wasm-browser.js', 'vendor/sql-wasm.cjs']
]
const inputs = {}
for (const [entry, file] of readers) {
  const result = await build({
    entryPoints: [require.resolve(entry)],
    bundle: true,
    platform: 'browser',
    format: file.endsWith('.cjs') ? 'cjs' : 'esm',
    target: 'es2020',
    metafile: true,
    ...browserRuntimeOptions(),
    outfile: fileURLToPath(new URL('../dist/' + file, import.meta.url))
  })
  Object.assign(inputs, result.metafile.inputs)
}
await writeBundleNotices({ inputs }, new URL('data.NOTICE.txt', output))
await writeBundleInventory(Object.keys(inputs), fileURLToPath(new URL('../.build/data-inputs.json', import.meta.url)))
await writePrebundledNoticeReceipt({
  packageRoot: fileURLToPath(new URL('..', import.meta.url)),
  runtimePaths: readers.map(([, file]) => 'dist/' + file),
  noticePath: 'dist/vendor/data.NOTICE.txt'
})
// Remove obsolete Browserify files when rebuilding over a previous release.
await rm(new URL('avsc.cjs', output), { force: true })
await rm(new URL('avsc.NOTICE.txt', output), { force: true })
await rm(new URL('../.build/avsc-inputs.json', import.meta.url), { force: true })
