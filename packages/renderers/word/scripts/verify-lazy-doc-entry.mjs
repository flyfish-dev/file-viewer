import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const defaultDirectory = fileURLToPath(new URL('../', import.meta.url))

/** Inspect executable output, not source import spelling: bundlers may hoist a
 * shared DOC payload into an initial chunk even when its renderer uses import(). */
export async function verifyWordLazyDocEntry(directory = defaultDirectory) {
  const entry = 'word-plugin-consumer.mjs'
  const result = await build({
    absWorkingDir: directory,
    stdin: {
      contents: 'export { wordRenderer } from "./dist/index.js"',
      resolveDir: directory,
      sourcefile: entry,
    },
    platform: 'browser',
    format: 'esm',
    target: 'es2020',
    bundle: true,
    splitting: true,
    minify: true,
    write: false,
    metafile: true,
    logLevel: 'silent',
    outdir: '.word-consumer-analysis',
  })
  const outputs = result.metafile.outputs
  const entryOutput = Object.keys(outputs).find(path => outputs[path].entryPoint === entry)
  assert.ok(entryOutput, 'The named wordRenderer consumer must produce a real entry point.')

  function reachable(includeDynamicImports) {
    const queue = [entryOutput]
    const seen = new Set()
    while (queue.length) {
      const path = queue.pop()
      if (seen.has(path)) continue
      seen.add(path)
      for (const dependency of outputs[path].imports) {
        if (!dependency.external && (includeDynamicImports || dependency.kind !== 'dynamic-import')) {
          queue.push(dependency.path)
        }
      }
    }
    return seen
  }

  const markers = {
    wordDoc: /(?:^|\/)wordDoc\.js$/,
    binaryParser: /(?:^|\/)msdoc\/parser\.js$/,
    dompurify: /(?:^|\/)dompurify\/dist\/purify(?:\.es)?\.(?:cjs|mjs|js)$/,
  }
  function measure(chunks) {
    const totals = { initialOrTotalBytes: 0, wordDoc: 0, binaryParser: 0, dompurify: 0 }
    for (const path of chunks) {
      totals.initialOrTotalBytes += outputs[path].bytes
      for (const [input, { bytesInOutput }] of Object.entries(outputs[path].inputs)) {
        for (const [name, marker] of Object.entries(markers)) {
          if (marker.test(input.replaceAll('\\', '/'))) totals[name] += bytesInOutput
        }
      }
    }
    return totals
  }

  const initial = measure(reachable(false))
  const includingLazy = measure(reachable(true))
  for (const name of Object.keys(markers)) {
    assert.ok(includingLazy[name] > 0, `${name} was not found; a missing parser must never pass this test.`)
    assert.equal(initial[name], 0, `Ordinary wordRenderer eagerly fetches ${initial[name]} bytes of ${name}.`)
  }
  return { initial, includingLazy }
}
