import { build } from 'esbuild'
import ts from 'typescript'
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
// Read the two pinned data files without executing dependency code. Accept
// only plain objects with string keys, string values and nested objects.
function readLiteral(node) {
  if (ts.isStringLiteral(node)) return node.text
  assert.ok(ts.isObjectLiteralExpression(node), 'Expected a literal MSG table')
  const value = Object.create(null)
  for (const property of node.properties) {
    assert.ok(ts.isPropertyAssignment(property) && ts.isStringLiteral(property.name))
    const key = property.name.text
    assert.ok(!Object.hasOwn(value, key), 'Duplicate MSG table entry: ' + key)
    value[key] = readLiteral(property.initializer)
  }
  return value
}

async function readTable(path) {
  const file = ts.createSourceFile(path, await readFile(path, 'utf8'), ts.ScriptTarget.Latest)
  assert.equal(file.parseDiagnostics.length, 0, 'Invalid MSG table syntax')
  assert.equal(file.statements.length, 2, 'Review the iconv-lite table format')
  const assignment = file.statements[1].expression
  assert.ok(ts.isBinaryExpression(assignment) && assignment.left.getText(file) === 'module.exports' &&
    assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken)
  return readLiteral(assignment.right)
}

// Encode differences between consecutive replacement code points. Most
// neighbors in a script fit in one printable byte. Each group carries five
// bits; values 62..93 terminate a delta, 94..125 continue it.
function encodeDelta(delta) {
  let n = delta < 0 ? -delta * 2 - 1 : delta * 2
  let text = String.fromCharCode(62 + (n & 31))
  while ((n >>>= 5)) text = String.fromCharCode(94 + (n & 31)) + text
  return text
}

// Each edit skips unchanged bytes in the base page (decimal), optionally
// introduces a consecutive range (~length), then encodes its first value.
function pageEdits(base, page) {
  let edits = ''
  let cursor = 0, previous = 0
  for (let i = 0; i < 256;) {
    if (page[i] === base[i]) {
      i++
      continue
    }
    if (i > cursor) edits += i - cursor
    let count = 1
    while (i + count < 256 && page.charCodeAt(i + count) === page.charCodeAt(i) + count) count++
    if (count >= 3) edits += '~' + count
    else count = 1
    edits += encodeDelta(page.charCodeAt(i) - previous)
    i += count
    previous = page.charCodeAt(i - 1)
    cursor = i
  }
  return edits
}

async function compactTables() {
  const paths = ['sbcs-data-generated', 'sbcs-data'].map(name =>
    require.resolve('iconv-lite/encodings/' + name + '.js')
  )
  const [generated, supplemental] = await Promise.all(paths.map(readTable))
  const merged = { ...generated, ...supplemental }
  const identity = String.fromCharCode(...Array.from({ length: 256 }, (_, i) => i))
  const groups = new Map()
  // Resolve after the merge: supplemental aliases can point into generated data.
  for (const label of Object.keys(merged)) {
    assert.match(label, /^[a-z0-9]+$/)
    let entry = merged[label]
    for (let depth = 0; depth < 8 && typeof entry === 'string'; depth++) entry = merged[entry]
    assert.ok(entry?.type === '_sbcs' && [128, 256].includes(entry.chars.length), label)
    const page = identity.slice(0, 256 - entry.chars.length) + entry.chars
    if (!groups.has(page)) groups.set(page, { entry, aliases: [] })
    groups.get(page).aliases.push(label)
  }

  const pages = [identity]
  // Keep both physical inputs in esbuild's inventory. Each module supplies
  // the rows it defines, in the same order the lazy reader expands them.
  const packed = new Map()
  for (const [index, table] of [generated, supplemental].entries()) {
    const owned = new Set(Object.values(table))
    const rows = []
    for (const [page, { entry, aliases }] of groups) {
      if (!owned.has(entry)) continue
      let best
      for (const [id, base] of pages.entries()) {
        const edits = pageEdits(base, page)
        const size = Buffer.byteLength(JSON.stringify([id, edits]))
        if (!best || size < best.size) best = { id, edits, size }
      }
      rows.push([aliases.join(' '), best.id, best.edits])
      pages.push(page)
    }
    assert.ok(rows.length, 'Missing MSG table source')
    packed.set(paths[index], rows)
  }
  assert.equal(pages.length, groups.size + 1)
  return packed
}

const tables = await compactTables()
const chunks = join(dist, 'msg-codecs')
await rm(chunks, { recursive: true, force: true })
const result = await build({
  absWorkingDir: root,
  entryPoints: { msgReader: 'src/msgReader.ts', msgLegacy: 'scripts/msgLegacy.mjs' },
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
        builder.onLoad({ filter: /[\\/]sbcs-data(-generated)?\.js$/ }, ({ path }) => {
          const rows = tables.get(path)
          assert.ok(rows && tables.delete(path), 'Unexpected MSG code page input: ' + path)
          return { contents: 'export default ' + JSON.stringify(rows), loader: 'js' }
        })
      }
    }
  ]
})

// Keep the MAPI reader and the single-byte tables independently lazy.
// The reference reader is used only in Node tests, never shipped to browsers.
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
  'msgEmbedded.js',
  'msgEmbedded.d.ts',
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
  } else if (output.entryPoint === 'scripts/msgLegacy.mjs') legacyBytes += output.bytes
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
const expected = ['iconv-lite@0.6.3']
if (owners.size !== expected.length || expected.some((id) => !owners.has(id))) {
  throw new Error('Review MSG browser dependencies and licenses: ' + [...owners.keys()].join(', '))
}
if (legacyBytes === 0 || legacyBytes > 12 * 1024)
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
