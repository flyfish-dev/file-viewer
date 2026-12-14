import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { writeBundleNotices } from '../../../build-support/bundle-notices.mjs'
import { writePrebundledNoticeReceipt } from '../../../build-support/prebundled-notices.mjs'

const packageRoot = resolve(import.meta.dirname, '..')
const noticePath = 'dist/charts.THIRD_PARTY_LICENSES.txt'
const runtimePath = 'dist/runtime.js'
const { metafile, outputFiles } = await build({
  entryPoints: [join(packageRoot, 'src/runtime.ts')],
  outfile: join(packageRoot, runtimePath),
  platform: 'browser',
  target: 'es2019',
  format: 'esm',
  bundle: true,
  minify: true,
  metafile: true,
  write: false
})

assert.equal(outputFiles.length, 1)
assert.deepEqual(Object.values(metafile.outputs)[0].imports, [])
const bytes = gzipSync(outputFiles[0].contents).length
assert(bytes <= 128 * 1024, `PPTX charts exceed 128 KiB gzip: ${bytes} bytes`)
await writeFile(outputFiles[0].path, outputFiles[0].contents)
await writeBundleInventory(
  Object.keys(metafile.inputs),
  join(packageRoot, '.build/runtime-inputs.json')
)
await writeBundleNotices(metafile, join(packageRoot, noticePath))
await writePrebundledNoticeReceipt({ packageRoot, runtimePaths: [runtimePath], noticePath })
console.log(`[pptx-charts] Lazy chart runtime: ${bytes} bytes gzip`)
