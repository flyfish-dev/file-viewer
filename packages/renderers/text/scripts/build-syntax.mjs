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

async function buildLazyGroup({ entry, directory, name, modules, gzipLimit, receiptPath }) {
  const noticePath = 'dist/' + name + '.THIRD_PARTY_LICENSES.txt'
  const { metafile, outputFiles } = await build({
    absWorkingDir: packageRoot,
    entryPoints: ['src/' + entry + '.ts'],
    outdir: dist,
    chunkNames: directory + '/[name]',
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

  // The only eager chunk allowed here contains esbuild's shared helpers.
  // Check actual graph edges, not just the presence of separate output files.
  const prefix = 'dist/' + directory + '/'
  const loader = metafile.outputs['dist/' + entry + '.js']
  assert.deepEqual(
    loader.imports.filter(item => item.kind === 'dynamic-import').map(item => item.path).sort(),
    modules.map(file => prefix + file + '.js').sort()
  )
  const shared = prefix + 'chunk.js'
  assert(loader.imports.every(item => item.kind === 'dynamic-import' || item.path === shared))
  assert.deepEqual(Object.keys(metafile.outputs[shared].inputs), [])
  for (const output of Object.values(metafile.outputs)) {
    assert(!output.imports.some(item => item.external), 'Unbundled ' + name + ' dependency')
  }
  const gzip = outputFiles.reduce((total, file) => total + gzipSync(file.contents).length, 0)
  assert(gzip <= gzipLimit, name + ' exceeds its compressed budget: ' + gzip)

  await rm(join(dist, directory), { recursive: true, force: true })
  await mkdir(join(dist, directory), { recursive: true })
  for (const file of outputFiles) await writeFile(file.path, file.contents)
  const files = Object.keys(metafile.inputs)
  await writeBundleInventory(files, join(packageRoot, '.build/' + name + '-inputs.json'), { base: packageRoot })
  const inputs = files.map(path => resolve(packageRoot, path).replaceAll('\\', '/'))
  await writeBundleNotices(
    { inputs: Object.fromEntries(inputs.map(path => [path, {}])) },
    join(packageRoot, noticePath)
  )
  await writePrebundledNoticeReceipt({
    packageRoot,
    runtimePaths: Object.keys(metafile.outputs),
    noticePath,
    receiptPath
  })
  console.log('[renderer-text] ' + name + ': ' + gzip + ' bytes gzip')
}

// No exported types reference these internal highlight.js declarations.
await rm(join(dist, 'syntaxHighlight.d.ts'), { force: true })
await rm(join(dist, 'syntaxImports.d.ts'), { force: true })
await buildLazyGroup({
  entry: 'syntaxImports',
  directory: 'syntaxGrammars',
  name: 'syntax',
  modules: ['core', 'data', 'documents', 'managed', 'native', 'php', 'scripting', 'tooling', 'web'],
  gzipLimit: 64 * 1024
})
// Only the browser formatter and selected parsers ship. The legacy IIFE uses
// neither the parser chunks nor their notice, so keep its receipt separate.
await buildLazyGroup({
  entry: 'prettyPrint',
  directory: 'prettyPrintPlugins',
  name: 'prettyPrint',
  modules: ['standalone', 'babel', 'estree', 'typescript', 'postcss', 'html', 'markdown', 'yaml', 'graphql', 'plugin'],
  gzipLimit: 700 * 1024,
  receiptPath: 'dist/prettyPrint-notices.json'
})
