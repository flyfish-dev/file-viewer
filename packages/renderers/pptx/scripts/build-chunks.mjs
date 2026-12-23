import assert from 'node:assert/strict'
import { lstat, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import ts from 'typescript'

const dist = resolve(import.meta.dirname, '../dist')

// Only collapse modules that always load together. Keep worker.js (relative
// URLs), presentation-imports.js (classic script adapter) and playback-media.js
// (shared with the preview) as independent ESM modules.
const groups = {
  viewer: ['document', 'sanitize', 'slide-window', 'styles'],
  presentation: [],
  chart: [],
  'chart-runtime': ['chart-axis-layout', 'chart-config', 'chart-legend', 'chart-placement', 'chart-special', 'chart-text'],
  playback: [
    'playback-camera', 'playback-color', 'playback-dissolve', 'playback-effects',
    'playback-geometry', 'playback-graphics', 'playback-text', 'playback-transitions',
  ],
  'playback-surfaces': ['playback-mesh', 'playback-particles'],
  'playback-morph': [],
  'drawing-duotone': [],
}
const publicModules = new Set(['viewer', 'presentation', 'chart'])
const lazyTargets = {
  viewer: ['./drawing-duotone.js'],
  chart: ['./chart-runtime.js'],
  playback: ['./playback-morph.js', './playback-surfaces.js'],
}
const empty = ['types', 'playback-types', 'chart-types']
const folded = Object.values(groups).flat()
const removed = new Set([...folded, ...empty].map(name => name + '.js'))
assert.equal(removed.size, folded.length + empty.length)

async function readModule(name) {
  const path = join(dist, name)
  const info = await lstat(path)
  assert.ok(info.isFile() && info.nlink === 1 && await realpath(path) === path, path)
  return readFile(path, 'utf8')
}

async function compileGroup([entry, members]) {
  const inputs = [entry, ...members].map(name => name + '.js')
  const result = await build({
    absWorkingDir: dist, entryPoints: [inputs[0]], bundle: true, write: false, metafile: true,
    platform: 'neutral', format: 'esm', target: 'es2019', charset: 'utf8', legalComments: 'inline',
    supported: { 'dynamic-import': true, 'import-meta': true },
    treeShaking: false, minify: true,
    // Bundling alone can rename a class referenced from its own static factory.
    keepNames: publicModules.has(entry),
    plugins: [{
      name: 'pptx-static-siblings',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return
          if (!args.path.startsWith('./') || !inputs.includes(args.path.slice(2))) return { external: true }
          assert.equal(args.kind, 'import-statement', 'A lazy module must keep its own entry: ' + args.path)
        })
      },
    }],
  })
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(Object.keys(result.metafile.inputs).sort(), [...inputs].sort())
  assert.equal(result.outputFiles.length, 1)
  const [{ imports }] = Object.values(result.metafile.outputs)
  const lazy = imports.filter(item => item.kind === 'dynamic-import').map(item => item.path)
  assert.deepEqual(lazy.sort(), lazyTargets[entry] ?? [], entry + ' changed its lazy imports')
  return [inputs[0], result.outputFiles[0].text]
}

const outputs = new Map(await Promise.all(Object.entries(groups).map(compileGroup)))
for (const name of [...outputs.keys(), ...removed]) {
  const code = await readModule(name)
  if (empty.includes(name.slice(0, -3))) assert.equal(code.trim(), 'export {};', name)
  assert.doesNotMatch(code, /@vite-|webpack[A-Z]|[@#]__\w+__|@license|@preserve|copyright|\/\*!/i, name)
}

// Check all retained entry paths, including dynamic imports from modules
// outside these groups, before dropping any original file.
for (const name of await readdir(dist)) {
  if (!name.endsWith('.js') || removed.has(name)) continue
  const code = outputs.get(name) ?? await readModule(name)
  for (const { fileName } of ts.preProcessFile(code, true, true).importedFiles) {
    if (fileName.startsWith('./')) {
      assert.ok(!removed.has(fileName.slice(2)), name + ' references ' + fileName)
    }
  }
}

for (const [name, code] of outputs) await writeFile(join(dist, name), code)
for (const name of removed) await rm(join(dist, name))
const sizes = Object.fromEntries([...outputs].map(([name, code]) => [name, gzipSync(code).length]))
console.log('[pptx] Compressed module sizes (gzip bytes)', sizes)
