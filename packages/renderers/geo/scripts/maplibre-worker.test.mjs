import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// Independently built from the locked upstream tarball. Bind the shipped worker
// to both its real build input and its original complete redistribution notice.
const reviewedWorker = {
  version: '6.22.0',
  inputs: {
    'dist/maplibre-gl-worker.mjs': '14531afed0d916ee11ae33d6be255a0ed815e705f4215cf7bf742c871290f850',
    'LICENSE.txt': 'ee5fc05a0677eaf69601d2c7db0d9ecd6cc27c3abc1d0733bc9ed34707cf8ef2'
  },
  bytes: 530579,
  sha256: '65e825b1f12883cab1778e687d9baa0a97dee2ced7c4f1a297d3c0bbb509e444'
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const upstream = new URL('../node_modules/maplibre-gl/', import.meta.url)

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

test('the offline bundle comes from the reviewed upstream worker and license', async () => {
  const manifest = JSON.parse(await readFile(new URL('package.json', upstream), 'utf8'))
  assert.equal(manifest.name, 'maplibre-gl')
  assert.equal(manifest.version, reviewedWorker.version)
  for (const [filename, digest] of Object.entries(reviewedWorker.inputs)) {
    assert.equal(sha256(await readFile(new URL(filename, upstream))), digest, filename)
  }
})

test('the lazy worker payload stays compact and carries the complete upstream attribution', async () => {
  const license = await readFile(new URL('LICENSE.txt', upstream), 'utf8')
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
  assert.equal(bytes.length, reviewedWorker.bytes)
  assert.equal(sha256(bytes), reviewedWorker.sha256)
})
