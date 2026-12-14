import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'

const dist = new URL('../dist/', import.meta.url)
const load = name => readFile(new URL(name, dist))

test('the browser formatter works in isolation and only fetches parsers on demand', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'viewer-text-'))
  const dom = new JSDOM()
  const previous = globalThis.DOMParser
  try {
    globalThis.DOMParser = dom.window.DOMParser
    await writeFile(join(directory, 'package.json'), '{"type":"module"}')
    const entry = join(directory, 'prettyPrint.mjs')
    await cp(new URL('prettyPrint.js', dist), entry)
    const chunks = new URL('prettyPrintPlugins/', dist)
    // Deliberately omit every parser. Loading the resolver, disabling formatting,
    // and rejecting a large input must all work without fetching a language.
    await cp(new URL('chunk.js', chunks), join(directory, 'prettyPrintPlugins/chunk.js'))
    const { formatFileViewerTextForDisplay: format } = await import(pathToFileURL(entry).href)
    const enabled = { prettyPrint: true }
    assert.equal((await format('{}', 'json')).reason, 'disabled')
    assert.equal((await format('{}', 'json', { ...enabled, prettyPrintMaxBytes: 1 })).reason, 'too-large')
    assert.equal((await format('none', 'txt', enabled)).reason, 'unsupported')
    const broken = '<root><a/></other>'
    const fallback = await format(broken, 'xml', enabled)
    assert.equal(fallback.reason, 'failed')
    assert.equal(fallback.text, broken)

    // A missing parser for a different language cannot prevent JSON formatting.
    for (const name of ['standalone', 'babel', 'estree']) {
      const file = name + '.js'
      await cp(new URL(file, chunks), join(directory, 'prettyPrintPlugins', file))
    }
    const json = await format('{"value":1}', 'json', enabled)
    assert.equal(json.reason, 'formatted')
    assert.match(json.text, /"value": 1/)
    await cp(chunks, join(directory, 'prettyPrintPlugins'), { recursive: true })
    for (const [extension, value] of [
      ['tsx', 'const v: number=2; const item=<a>{v}</a>'],
      ['html', '<main><style>a{color:red}</style><script>const v={x:1}</script></main>'],
      ['xml', '<root><item a="1"><value>text</value></item></root>'],
      ['md', '# A\n\n\n-  item'],
      ['yaml', 'item:   1'],
      ['graphql', 'query T{p{a,b}}']
    ]) {
      const result = await format(value, extension, enabled)
      assert.equal(result.reason, 'formatted', extension)
      assert.notEqual(result.text, value, extension)
    }
    const bad = await format('{"bad":', 'json', enabled)
    assert.equal(bad.reason, 'failed')
    assert.equal(bad.text, '{"bad":')
  } finally {
    if (previous === undefined) delete globalThis.DOMParser
    else globalThis.DOMParser = previous
    dom.window.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('formatting has no CLI dependency and retains the upstream grants', async () => {
  const manifest = JSON.parse(await load('../package.json'))
  for (const name of ['prettier', '@prettier/plugin-xml']) {
    assert.ok(manifest.devDependencies[name])
    assert.equal(manifest.dependencies[name], undefined)
  }
  const notice = await load('prettyPrint.THIRD_PARTY_LICENSES.txt')
  assert.doesNotMatch(String(await load('prettyPrint.js')), /maxTotalResourceBytes/)
  for (const file of ['prettier/LICENSE', 'prettier/THIRD-PARTY-NOTICES.md', '@prettier/plugin-xml/LICENSE']) {
    assert.ok(notice.includes(await load('../node_modules/' + file)), file)
  }
  const names = await readdir(new URL('prettyPrintPlugins/', dist))
  assert.equal(names.length, 11)
  assert.ok(!names.some(name => /^(?:angular|flow|glimmer|acorn|meriyah)\./.test(name)))
})
