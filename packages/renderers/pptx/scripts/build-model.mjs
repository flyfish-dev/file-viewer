import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, relative, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import ts from 'typescript'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { writeBundleNotices } from '../../../build-support/bundle-notices.mjs'
import { writePrebundledNoticeReceipt } from '../../../build-support/prebundled-notices.mjs'

const root = resolve(import.meta.dirname, '..')
const output = join(root, 'dist')
const require = createRequire(import.meta.url)
const noticePath = 'dist/model.THIRD_PARTY_LICENSES.txt'

// Link the upstream ESM exports directly. The aggregate Three.js entry
// registers a global engine even when an application owns a different one.
// GLTFLoader, SkeletonUtils and our scene must all use the same classes.
const entry = require.resolve('three/src/Three.js')
const core = require.resolve('three/src/Three.Core.js')
async function coreExports({ path }) {
  if (path !== core) return
  const file = ts.createSourceFile(path, await readFile(path, 'utf8'), ts.ScriptTarget.Latest)
  const exports = file.statements.filter(
    (node) => ts.isExportDeclaration(node) && node.moduleSpecifier
  )
  return { contents: exports.map((node) => node.getText(file)).join('\n') }
}

const { metafile, outputFiles } = await build({
  entryPoints: ['playback-model', 'playback-model-services'].map((name) =>
    join(root, 'src/' + name + '.ts')
  ),
  bundle: true,
  splitting: true,
  minify: true,
  metafile: true,
  platform: 'browser',
  target: 'es2019',
  supported: { 'import-meta': true },
  format: 'esm',
  outdir: output,
  chunkNames: 'model/[name]',
  write: false,
  plugins: [
    {
      name: 'pptx-scene',
      setup(builder) {
        builder.onResolve({ filter: /^three$/ }, () => ({ path: entry }))
        builder.onLoad({ filter: /Three\.Core\.js$/ }, coreExports)
        // The preview already owns this optional drawing helper.
        builder.onResolve({ filter: /^\.\/drawing-duotone$/ }, () => ({
          path: './drawing-duotone.js',
          external: true
        }))
      }
    }
  ]
})

const pathInPackage = (path) => relative(root, resolve(path)).split(sep).join('/')
const runtimePaths = outputFiles.map((file) => pathInPackage(file.path)).sort()
assert.deepEqual(runtimePaths, [
  'dist/model/chunk.js',
  'dist/model/playback-model-clip.js',
  'dist/playback-model-services.js',
  'dist/playback-model.js'
])
const imports = Object.values(metafile.outputs).flatMap((file) => file.imports)
assert.deepEqual(
  imports.filter((item) => item.external).map((item) => item.path),
  ['./drawing-duotone.js']
)
// The worker must not depend on the host's page, a preload helper or a
// separate implementation of Three. This is also the main-thread engine.
const files = new Map(
  Object.entries(metafile.outputs).map(([path, file]) => [pathInPackage(path), file])
)
const engine = files.get('dist/playback-model.js')
assert.deepEqual(
  engine.imports.map((i) => [i.kind, pathInPackage(i.path)]),
  [['import-statement', 'dist/model/chunk.js']]
)
assert.equal(files.get('dist/model/chunk.js').imports.length, 0)
assert(
  imports.some(
    (item) =>
      item.kind === 'dynamic-import' &&
      pathInPackage(item.path) === 'dist/model/playback-model-clip.js'
  )
)
assert(
  outputFiles.every((file) => !file.text.includes('__THREE__')),
  'The model player must not register a global Three.js engine'
)
const bytes = outputFiles.reduce((total, file) => total + gzipSync(file.contents).length, 0)
assert(bytes <= 192 * 1024, `PPTX model playback exceeds 192 KiB gzip: ${bytes} bytes`)

// Remove the unbundled copies of the renderer's internal modules.
const internals = [
  'playback-model-thread',
  'playback-model-backdrop',
  'playback-model-view',
  'playback-model-clip',
  'playback-model-textures',
  'playback-model-timeline'
]
const inputs = Object.keys(metafile.inputs)
const modules = new Set(inputs.map(pathInPackage))
for (const name of internals) assert(modules.has('src/' + name + '.ts'))
for (const name of [...internals, 'playback-model', 'playback-model-services']) {
  if (internals.includes(name)) await rm(join(output, name + '.js'), { force: true })
  await rm(join(output, name + '.d.ts'), { force: true })
}
// The private importer references the model implementation type erased above.
await rm(join(output, 'presentation-imports.d.ts'), { force: true })
await mkdir(join(output, 'model'), { recursive: true })
for (const file of outputFiles) await writeFile(file.path, file.contents)

await writeBundleInventory(inputs, join(root, '.build/model-inputs.json'))
await writeBundleNotices(metafile, join(root, noticePath))
const license = await readFile(resolve(entry, '../../LICENSE'))
assert((await readFile(join(root, noticePath))).includes(license), 'Missing Three.js license')
await writePrebundledNoticeReceipt({ packageRoot: root, runtimePaths, noticePath })
console.log(`[pptx] Lazy model and clip: ${bytes} bytes gzip`)
