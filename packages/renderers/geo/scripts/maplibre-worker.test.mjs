import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const source = new URL('../src/maplibre-worker.ts', import.meta.url)
const { outputFiles: [entry] } = await build({
  entryPoints: [fileURLToPath(source)], write: false, bundle: true,
  platform: 'browser', format: 'esm', target: 'es2020', minify: true
})
const { configureMapLibreWorker } = await import('data:text/javascript;base64,' + Buffer.from(entry.contents).toString('base64'))
const urls = []
const maplibre = {
  setWorkerUrl(url) { urls.push(url) }
}

test('the lazy worker payload stays compact and carries the complete upstream attribution', async () => {
  const license = await readFile(new URL('../node_modules/maplibre-gl/LICENSE.txt', import.meta.url), 'utf8')
  const payload = await readFile(new URL('../src/maplibre-worker-source.ts', import.meta.url), 'utf8')
  assert.ok(payload.includes(JSON.stringify(license).slice(1, -1)))
  assert.ok(entry.contents.length < 240_000, 'MapLibre worker wrapper and payload must fit in 240 kB')
})

test('a failed decode can be retried and simultaneous maps share one offline worker URL', async t => {
  const create = t.mock.method(URL, 'createObjectURL')
  const fail = t.mock.method(Blob.prototype, 'stream', () => { throw new Error('decode interrupted') })
  await assert.rejects(async () => configureMapLibreWorker(maplibre), /decode interrupted/)
  fail.mock.restore()
  assert.equal(create.mock.callCount(), 0)
  assert.deepEqual(urls, [])

  const calls = await Promise.all([
    configureMapLibreWorker(Promise.resolve(maplibre)),
    configureMapLibreWorker(maplibre)
  ])
  assert.deepEqual(calls, [maplibre, maplibre])
  assert.equal(create.mock.callCount(), 1)
  assert.deepEqual(urls, [urls[0], urls[0]])
  t.after(() => URL.revokeObjectURL(urls[0]))
  const worker = await fetch(urls[0])
  assert.equal(worker.headers.get('content-type'), 'text/javascript')
  const bytes = new Uint8Array(await worker.arrayBuffer())
  // Exact bytes of the uncompressed, licensed worker from the pinned build.
  assert.equal(bytes.length, 530275)
  assert.equal(createHash('sha256').update(bytes).digest('hex'),
    '1947797bfe7cb067e1ff63343d56dd83adfb21b410138873ae21cd11fa53f5a4')
})
