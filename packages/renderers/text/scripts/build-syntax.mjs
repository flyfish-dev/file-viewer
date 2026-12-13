import assert from 'node:assert/strict'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { writeBundleNotices } from '../../../build-support/bundle-notices.mjs'
import { writePrebundledNoticeReceipt } from '../../../build-support/prebundled-notices.mjs'

const packageRoot = resolve(import.meta.dirname, '..')
const dist = join(packageRoot, 'dist')
const grammars = join(dist, 'syntaxGrammars')
const noticePath = 'dist/syntax.THIRD_PARTY_LICENSES.txt'
const { metafile, outputFiles } = await build({
  absWorkingDir: packageRoot,
  entryPoints: ['src/syntaxImports.ts'],
  outdir: dist,
  chunkNames: 'syntaxGrammars/[name]',
  platform: 'browser',
  target: 'es2019',
  format: 'esm',
  bundle: true,
  splitting: true,
  minify: true,
  legalComments: 'inline',
  metafile: true,
  write: false
})

// Only the resolver and esbuild's shared helpers may be loaded before a
// language is requested. No entry can rely on an installed grammar package.
const entry = metafile.outputs['dist/syntaxImports.js']
assert.equal(entry.imports.filter(item => item.kind === 'dynamic-import').length, 9)
for (const output of Object.values(metafile.outputs)) {
  assert(!output.imports.some(item => item.external), 'Unbundled syntax dependency')
}
const gzip = outputFiles.reduce((total, file) => total + gzipSync(file.contents).length, 0)
assert(gzip <= 64 * 1024, `Syntax grammars exceed 64 KiB gzip: ${gzip}`)

// Replace the private tsc output as one set, including stale declaration
// imports of highlight.js. No exported types reference these implementation files.
await rm(grammars, { recursive: true, force: true })
await rm(join(dist, 'syntaxHighlight.d.ts'), { force: true })
await rm(join(dist, 'syntaxImports.d.ts'), { force: true })
await mkdir(grammars, { recursive: true })
for (const file of outputFiles) await writeFile(file.path, file.contents)
const files = Object.keys(metafile.inputs)
await writeBundleInventory(files, join(packageRoot, '.build/syntax-inputs.json'), { base: packageRoot })
const inputs = files.map(path => resolve(packageRoot, path).replaceAll('\\', '/'))
await writeBundleNotices(
  { inputs: Object.fromEntries(inputs.map(path => [path, {}])) },
  join(packageRoot, noticePath)
)
await writePrebundledNoticeReceipt({
  packageRoot,
  runtimePaths: Object.keys(metafile.outputs),
  noticePath
})
console.log(`[renderer-text] Syntax engine and eight grammar groups: ${gzip} bytes gzip`)
