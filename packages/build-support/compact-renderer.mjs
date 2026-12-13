import assert from 'node:assert/strict'
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

// Use only exact, relative exclusions. Never traverse globs, assets or a
// third-party dependency. tsc still emits the units for independent tests.
function modules(files, suffix) {
  const paths = files.filter(rule => rule.startsWith('!dist/') && rule.endsWith(suffix))
    .map(rule => rule.slice('!dist/'.length, -suffix.length))
  for (const path of paths) assert.match(path, /^(?:[\w-]+\/)*[\w-]+$/)
  assert.equal(new Set(paths).size, paths.length)
  return paths
}

export async function compactRenderer(directory) {
  const root = await realpath(directory)
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const names = modules(pkg.files, '.d.ts')
  // The parser is lazy and internal, but its result types are part of the API.
  if (pkg.name === '@file-viewer/renderer-eda') names.push('edaParser')
  const dist = join(root, 'dist')
  const leaves = new Set(modules(pkg.files, '.js').map(name => join(dist, name + '.js')))
  const entries = []
  for (const name of names) {
    const file = join(dist, name + '.js')
    const info = await lstat(file)
    assert.ok(info.isFile() && info.nlink === 1 && await realpath(file) === file, file)
    assert.ok((await lstat(join(root, 'src', name + '.ts'))).isFile(), name)
    const source = await readFile(file, 'utf8')
    // Do not silently strip bundler directives, attribution or pure annotations.
    assert.doesNotMatch(source, /@vite-|webpack[A-Z]|[@#]__\w+__|@license|@preserve|copyright|\/\*!/i, file)
    if (!leaves.has(file)) entries.push(file)
  }
  assert.ok(entries.length && entries.length + leaves.size === names.length)
  // Collapse a leaf only into its sole static sibling. Keep shared modules,
  // package imports and every dynamic import as native ESM boundaries.
  const folded = new Set()
  const result = await build({
    absWorkingDir: root, entryPoints: entries, outbase: dist, outdir: dist,
    write: false, bundle: true, platform: 'neutral', format: 'esm',
    charset: 'utf8', target: 'esnext', legalComments: 'inline', logLevel: 'silent',
    minifyWhitespace: true, minifyIdentifiers: true, treeShaking: false,
    plugins: [{
      name: 'single-owner-leaves',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return
          const file = resolve(args.resolveDir, args.path)
          if (!args.path.startsWith('.') || !leaves.has(file)) return { external: true }
          assert.ok(args.kind === 'import-statement' && dirname(file) === args.resolveDir &&
            !folded.has(file) && !leaves.has(args.importer), 'Expected one static owner of ' + file)
          folded.add(file)
          return { path: file }
        })
      },
    }],
  })
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(folded, leaves)
  assert.deepEqual(new Set(result.outputFiles.map(o => o.path)), new Set(entries))
  for (const { path, contents } of result.outputFiles) await writeFile(path, contents)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await compactRenderer(process.cwd())
}
