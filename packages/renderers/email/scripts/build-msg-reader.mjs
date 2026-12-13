import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { writePrebundledNoticeReceipt } from '../../../build-support/prebundled-notices.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')
const require = createRequire(import.meta.url)
const tables = new Set(['sbcs-data', 'sbcs-data-generated'].map(name =>
  require.resolve('iconv-lite/encodings/' + name + '.js')
))
const chunks = join(dist, 'msg-codecs')
await rm(chunks, { recursive: true, force: true })
const result = await build({
  absWorkingDir: root,
  entryPoints: ['src/msgReader.ts', 'src/msgLegacy.ts'],
  outdir: dist,
  platform: 'browser',
  target: 'es2019',
  format: 'esm',
  charset: 'utf8',
  bundle: true,
  minify: true,
  legalComments: 'inline',
  metafile: true,
  plugins: [
    {
      name: 'msg-native-codepages',
      setup(builder) {
        builder.onResolve({ filter: /^iconv-lite$/ }, ({ importer }) => {
          if (importer.endsWith('DataStream.js')) return { path: join(root, 'src/msgCodec.ts') }
        })
        // These two inputs export data literals. Read them as ESM without
        // executing the dependency or shipping a CommonJS loader in the table.
        builder.onLoad({ filter: /[\\/]sbcs-data(-generated)?\.js$/ }, async ({ path }) => {
          assert.ok(tables.delete(path), 'Unexpected MSG code page input: ' + path)
          const source = await readFile(path, 'utf8')
          const assignment = /^module\.exports = \{/gm
          assert.equal(source.match(assignment)?.length, 1, 'Review the iconv-lite table format')
          return { contents: source.replace(assignment, 'export default {'), loader: 'js' }
        })
      }
    }
  ]
})

// Both entries are lazy in the emitted renderer. Bundling them independently
// keeps the reader from making a round trip for a shared CommonJS bootstrap.
const runtime = await readFile(join(dist, 'msg.js'), 'utf8')
assert.equal(tables.size, 0, 'The MSG tables must include both iconv-lite sources')
for (const name of ['msgReader', 'msgLegacy']) {
  const path = './' + name + '.js'
  assert.equal(runtime.split(path).length, 2, 'Unexpected MSG runtime link: ' + path)
  assert.ok(runtime.includes('import("' + path + '")'), 'MSG entry must remain lazy: ' + path)
}
assert.deepEqual(Object.keys(result.metafile.outputs).sort(), ['dist/msgLegacy.js', 'dist/msgReader.js'])
for (const file of [
  'msgCodec.js',
  'msgReader.d.ts',
  'msgCodec.d.ts',
  'msgLegacy.d.ts'
]) {
  await rm(join(dist, file), { force: true })
}
const owners = new Map()
let legacyBytes = 0
for (const [file, output] of Object.entries(result.metafile.outputs)) {
  if (output.imports.length) throw new Error('Unexpected MSG bundle import in ' + file)
  if (output.entryPoint === 'src/msgReader.ts') {
    if (output.bytes > 80 * 1024 || Object.keys(output.inputs).some(path => path.includes('sbcs-data')))
      throw new Error('MSG reader exceeded its budget or no longer defers legacy tables')
  } else if (output.entryPoint === 'src/msgLegacy.ts') legacyBytes += output.bytes
  else throw new Error('Unexpected MSG entry: ' + file)
  for (const input of Object.keys(output.inputs)) {
    const normalized = resolve(root, input).replaceAll('\\', '/')
    const parts = normalized.match(/^(.+\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)
    if (!parts) continue
    const directory = parts[1]
    const { name, version } = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
    owners.set(name + '@' + version, directory)
  }
}
const expected = ['@kenjiuno/msgreader@1.29.0', 'iconv-lite@0.6.3']
if (owners.size !== expected.length || expected.some((id) => !owners.has(id))) {
  throw new Error('Review MSG browser dependencies and licenses: ' + [...owners.keys()].join(', '))
}
if (legacyBytes === 0 || legacyBytes > 64 * 1024)
  throw new Error('Unexpected MSG legacy table size')
const notices = ['MSG preview — bundled third-party licenses\n']
for (const [id, directory] of [...owners].sort()) {
  notices.push(id + '\n' + (await readFile(join(directory, 'LICENSE'), 'utf8')))
}
const noticePath = 'dist/MSG-NOTICES.txt'
await writeFile(join(root, noticePath), notices.join('\n'))
await writeBundleInventory(Object.keys(result.metafile.inputs), join(root, '.build/msg-inputs.json'), {
  base: root
})
await writePrebundledNoticeReceipt({
  packageRoot: root,
  runtimePaths: Object.keys(result.metafile.outputs),
  noticePath
})
