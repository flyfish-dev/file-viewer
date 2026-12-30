import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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

// Only the internal Word viewport utility qualifies for bounded multi-owner
// inlining. A separate network chunk for three tiny stateless functions costs
// more on either cold Word route than compiling the same source into each.
async function assertTinyWordViewport(file, source) {
  assert.ok(Buffer.byteLength(source) <= 1024, 'Word viewport leaf exceeds 1 KiB: ' + file)
  const { default: ts } = await import('typescript')
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  assert.equal(ast.parseDiagnostics.length, 0)
  const names = ast.statements.map(statement => {
    assert.ok(ts.isFunctionDeclaration(statement) && statement.body && !statement.asteriskToken &&
      statement.modifiers?.length === 1 && statement.modifiers[0].kind === ts.SyntaxKind.ExportKeyword,
    'Word viewport leaf must contain only exported function declarations: ' + file)
    return statement.name?.text
  })
  assert.deepEqual(names.sort(), ['clampWordScale', 'isPositiveFinite', 'readWordFitViewport'])
  const inspect = node => {
    assert.ok(node.kind !== ts.SyntaxKind.ImportKeyword, 'Word viewport leaf must not load modules: ' + file)
    ts.forEachChild(node, inspect)
  }
  inspect(ast)
  // Pin the reviewed normalized emitted implementation as well as its shape.
  // Function-only modules could otherwise hide persistent function properties
  // or global mutations, which would split shared state when duplicated.
  const normalized = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed }).printFile(ast)
  assert.equal(createHash('sha256').update(normalized).digest('hex'),
    'cec4bbe6876307f2ac85b8778f11350d4f791784bc858740ab76b598e20d7ef2',
    'Word viewport leaf implementation requires explicit statelessness review')
}

export async function compactRenderer(directory) {
  const root = await realpath(directory)
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const names = modules(pkg.files, '.d.ts')
  // The email entry is also ordinary owned ESM with stable named exports.
  if (pkg.name === '@file-viewer/renderer-email') names.push('index')
  // The parser is lazy and internal, but its result types are part of the API.
  if (pkg.name === '@file-viewer/renderer-eda') names.push('edaParser')
  const dist = join(root, 'dist')
  const leaves = new Set(modules(pkg.files, '.js').map(name => join(dist, name + '.js')))
  const entries = []
  const viewport = join(dist, 'wordViewport.js')
  const sharedLeafOwners = new Map()
  if (pkg.name === '@file-viewer/renderer-word' && leaves.has(viewport)) {
    sharedLeafOwners.set(viewport, new Set([join(dist, 'wordDoc.js'), join(dist, 'wordDocx.js')]))
  }
  for (const name of names) {
    const file = join(dist, name + '.js')
    const info = await lstat(file)
    assert.ok(info.isFile() && info.nlink === 1 && await realpath(file) === file, file)
    assert.ok((await lstat(join(root, 'src', name + '.ts'))).isFile(), name)
    const source = await readFile(file, 'utf8')
    // Do not silently strip bundler directives, attribution or pure annotations.
    assert.doesNotMatch(source, /@vite-|webpack[A-Z]|[@#]__\w+__|@license|@preserve|copyright|\/\*!/i, file)
    if (sharedLeafOwners.has(file)) await assertTinyWordViewport(file, source)
    if (!leaves.has(file)) entries.push(file)
  }
  assert.ok(entries.length && entries.length + leaves.size === names.length)
  // Collapse a leaf only into its sole static sibling, apart from the exact
  // bounded Word viewport utility. Preserve every other shared module, package
  // import and dynamic import as a native ESM boundary.
  const folded = new Map()
  const result = await build({
    absWorkingDir: root, entryPoints: entries, outbase: dist, outdir: dist,
    write: false, bundle: true, platform: 'neutral', format: 'esm',
    charset: 'utf8', target: 'esnext', legalComments: 'inline', logLevel: 'silent',
    minifyWhitespace: true, minifyIdentifiers: true,
    minifySyntax: pkg.name === '@file-viewer/renderer-email', treeShaking: false,
    plugins: [{
      name: 'single-owner-leaves',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return
          const file = resolve(args.resolveDir, args.path)
          if (!args.path.startsWith('.') || !leaves.has(file)) return { external: true }
          const owners = folded.get(file) ?? new Set()
          const expectedOwners = sharedLeafOwners.get(file)
          assert.ok(args.kind === 'import-statement' && dirname(file) === args.resolveDir &&
            !owners.has(args.importer) && !leaves.has(args.importer) &&
            (expectedOwners ? expectedOwners.has(args.importer) : owners.size === 0),
          'Unexpected static owner of ' + file)
          owners.add(args.importer)
          folded.set(file, owners)
          return { path: file }
        })
      },
    }],
  })
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(new Set(folded.keys()), leaves)
  for (const [file, expectedOwners] of sharedLeafOwners) {
    assert.deepEqual(folded.get(file), expectedOwners)
  }
  assert.deepEqual(new Set(result.outputFiles.map(o => o.path)), new Set(entries))
  for (const { path, contents } of result.outputFiles) await writeFile(path, contents)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await compactRenderer(process.cwd())
}
