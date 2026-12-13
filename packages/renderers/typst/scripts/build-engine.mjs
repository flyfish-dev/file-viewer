import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { writeBundleNotices } from '../../../build-support/bundle-notices.mjs'
import { writePrebundledNoticeReceipt } from '../../../build-support/prebundled-notices.mjs'
import { sanitizeOfflineAssetText } from '../../../components/web-full/scripts/offline-asset-sanitize.mjs'

const packageRoot = resolve(import.meta.dirname, '..')
const runtimePath = 'dist/engine.js'
const noticePath = 'dist/engine.THIRD_PARTY_LICENSES.txt'
// wasm-bindgen remembers the first module in its JS scope. Make that
// scope local to one asset configuration, including after a failed load.
// The caller always supplies both WASM URLs; never infer a CDN or Node path.
const { metafile, outputFiles } = await build({
  entryPoints: [join(packageRoot, 'src/engine.ts')],
  outfile: join(packageRoot, runtimePath),
  platform: 'browser',
  inject: [join(packageRoot, 'scripts/browser-host.mjs')],
  target: 'es2020',
  bundle: true,
  format: 'iife',
  globalName: 'typst',
  banner: { js: 'export function createTypstEngine(assets) {' },
  footer: { js: 'return typst.createTypstEngine(assets)\n}' },
  define: { 'import.meta.url': 'undefined' },
  legalComments: 'inline',
  minify: true,
  write: false,
  metafile: true
})
assert.equal(outputFiles.length, 1)
assert.deepEqual(Object.values(metafile.outputs)[0].imports, [])
const { output } = sanitizeOfflineAssetText(outputFiles[0].text, runtimePath)
const gzip = gzipSync(output).length
assert(gzip <= 20 * 1024, `Typst browser engine exceeds 20 KiB gzip: ${gzip}`)
const inputs = Object.keys(metafile.inputs)
assert(!inputs.some(path => /\/typst\.ts\/dist\/esm\/(dom[./]|render\/canvas\/view)/.test(path)),
  'Typst preview must not install a second DOM view for thumbnails')
const inventory = await writeBundleInventory(inputs, join(packageRoot, '.build/engine-inputs.json'))
const manifest = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
assert.deepEqual(inventory.packages.map((p) => p.name + '@' + p.version).sort(), [
  '@file-viewer/renderer-typst@' + manifest.version,
  '@myriaddreamin/typst-ts-renderer@0.7.0',
  '@myriaddreamin/typst-ts-web-compiler@0.7.0',
  '@myriaddreamin/typst.ts@0.7.0'
])
await writeBundleNotices(metafile, join(packageRoot, noticePath))
await writeFile(join(packageRoot, runtimePath), output)
await writePrebundledNoticeReceipt({ packageRoot, runtimePaths: [runtimePath], noticePath })
console.log(`[typst] Browser engine: ${gzip} bytes gzip`)
