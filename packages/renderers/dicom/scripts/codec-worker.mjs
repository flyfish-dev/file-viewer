import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { parseAst } from 'vite'

const loader = '@cornerstonejs/dicom-image-loader'
const adapter = '\0file-viewer:wadouri'

const wasm = 'data:application/wasm;base64,'

// Both the SDK and a codec's own fallback may request the same embedded URL.
// Share the literal only. Each constructor must still create its own URL, with
// its own base. No binary, wrapper, comment or third-party source is rewritten.
export function shareCodecUrls(code, expected) {
  const urls = new Map()
  function collect(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'NewExpression' && node.callee.name === 'URL') {
      const literal = node.arguments[0]
      if (literal?.type === 'Literal' && typeof literal.value === 'string' && literal.value.startsWith(wasm)) {
        if (!urls.has(literal.value)) urls.set(literal.value, [])
        urls.get(literal.value).push(literal)
      }
    }
    for (const child of Object.values(node)) collect(child)
  }
  collect(parseAst(code))
  const hashes = [...urls.keys()].map(url => {
    const bytes = Buffer.from(url.slice(wasm.length), 'base64')
    assert.ok(bytes.toString('base64') === url.slice(wasm.length), 'Invalid inline DICOM codec')
    return createHash('sha256').update(bytes).digest('hex')
  })
  assert.deepEqual(hashes.sort(), [...expected].sort(), 'Worker must own exactly the reviewed DICOM decoders')
  const definitions = []
  const changes = []
  for (const [url, literals] of urls) {
    if (literals.length < 2) continue
    const name = '__fvCodecUrl' + definitions.length
    assert.ok(!code.includes(name), 'Unexpected codec identifier collision')
    definitions.push(`const ${name} = ${JSON.stringify(url)};\n`)
    for (const { start, end, raw } of literals) {
      assert.ok(code.slice(start, end) === raw, 'Invalid codec URL source position')
      changes.push({ start, end, name })
    }
  }
  for (const { start, end, name } of changes.sort((a, b) => b.start - a.start))
    code = code.slice(0, start) + name + code.slice(end)
  return definitions.join('') + code
}

// The SDK root eagerly imports both its rendering stack and decoder endpoint.
// Only the file loader is used in the browser. Bundle the same verified SDK
// endpoint in the Worker, without its own unused Worker factory and viewport.
export function codecPlugins({ packageDir, decoder, wadouri, wasmHashes }) {
  return role => {
    const worker = role === 'worker'
    let resolved = false
    const source = join(packageDir, 'src', worker ? 'decode-worker.ts' : 'dicom.ts').replaceAll('\\', '/')
    return [{
      name: 'file-viewer-dicom-entry',
      enforce: 'pre',
      resolveId(id, importer) {
        if (id !== loader || importer !== source) return
        resolved = true
        return worker ? decoder : adapter
      },
      load(id) {
        if (id === adapter) return `export { default as wadouri } from ${JSON.stringify(wadouri)}`
      },
      outputOptions(output) {
        if (worker) return { ...output, entryFileNames: '[name].js' }
      },
      generateBundle(_, bundle) {
        assert.ok(resolved, `DICOM ${role} loader was not isolated`)
        if (worker) {
          assert.deepEqual(Object.keys(bundle), ['decode-worker.js'], 'DICOM Worker must be self-contained')
          const entry = bundle['decode-worker.js']
          assert.equal(entry.type, 'chunk')
          assert.deepEqual([...entry.imports, ...entry.dynamicImports], [])
          entry.code = shareCodecUrls(entry.code, wasmHashes)
        } else {
          for (const entry of Object.values(bundle)) {
            if (entry.type === 'chunk') assert.ok(!entry.code.includes(wasm), 'DICOM codecs belong only in the Worker')
          }
        }
      }
    }]
  }
}
