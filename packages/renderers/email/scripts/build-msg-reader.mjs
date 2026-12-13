import { build } from 'esbuild'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { writePrebundledNoticeReceipt } from '../../../build-support/prebundled-notices.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')
const chunks = join(dist, 'msg-codecs')
await rm(chunks, { recursive: true, force: true })
const result = await build({
  absWorkingDir: root,
  entryPoints: ['src/msgReader.ts'],
  outdir: dist,
  chunkNames: 'msg-codecs/[name]',
  platform: 'browser',
  target: 'es2019',
  format: 'esm',
  charset: 'utf8',
  bundle: true,
  splitting: true,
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
      }
    }
  ]
})

// Only the reader and its split chunks are runtime entries. Its CJS sources,
// internal declarations and build dependencies must not be installed twice.
for (const file of [
  'msgCodec.js',
  'msgLegacy.js',
  'msgReader.d.ts',
  'msgCodec.d.ts',
  'msgLegacy.d.ts'
]) {
  await rm(join(dist, file), { force: true })
}
const owners = new Map()
let legacyBytes = 0
for (const [file, output] of Object.entries(result.metafile.outputs)) {
  if (output.imports.some((item) => item.external))
    throw new Error('External MSG import in ' + file)
  if (output.entryPoint === 'src/msgReader.ts') {
    if (
      output.bytes > 80 * 1024 ||
      !output.imports.some((item) => item.kind === 'dynamic-import')
    ) {
      throw new Error('MSG reader exceeded its budget or no longer defers legacy tables')
    }
  } else legacyBytes += output.bytes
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
