import assert from 'node:assert/strict'
import { rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { writeBundleNotices } from '../../../build-support/bundle-notices.mjs'
import { writePrebundledNoticeReceipt } from '../../../build-support/prebundled-notices.mjs'

const packageRoot = resolve(import.meta.dirname, '..')
const runtimePath = 'dist/runtime.js'
const noticePath = 'dist/patch.THIRD_PARTY_LICENSES.txt'
// The HTML formatter uses precompiled templates. Leave the optional UI and
// its complete language pack out. Share pako with the host on Git bundle loads.
const { metafile, outputFiles } = await build({
  entryPoints: [join(packageRoot, 'src/runtime.ts')],
  outfile: join(packageRoot, runtimePath),
  platform: 'browser',
  target: 'es2019',
  format: 'esm',
  bundle: true,
  minify: true,
  legalComments: 'inline',
  metafile: true,
  write: false
})

assert.equal(outputFiles.length, 1)
assert.deepEqual(Object.values(metafile.outputs)[0].imports, [])
const gzip = gzipSync(outputFiles[0].contents).length
assert(gzip <= 24 * 1024, `Patch runtime exceeds 24 KiB gzip: ${gzip}`)
await writeFile(outputFiles[0].path, outputFiles[0].contents)
await rm(join(packageRoot, 'dist/runtime.d.ts'), { force: true })
const inputs = Object.keys(metafile.inputs)
const inventory = await writeBundleInventory(inputs, join(packageRoot, '.build/runtime-inputs.json'))
assert(!inventory.packages.some(owner => owner.name === 'highlight.js'))
await writeBundleNotices(metafile, join(packageRoot, noticePath))
await writePrebundledNoticeReceipt({ packageRoot, runtimePaths: [runtimePath], noticePath })
console.log(`[text-tools] Patch formatter: ${gzip} bytes gzip`)
