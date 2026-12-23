import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { importPlaywright } from './lib/import-playwright.mjs'
import { launchBrowserForTest } from '../browser-test-launch.mjs'

// Only already-built Web Full files are served. A tarball can be tested by
// passing its extracted dist and the repository's public binary PPT sample.
const dist = resolve(process.argv[2] || fileURLToPath(new URL('../../components/web-full/dist/', import.meta.url)))
const ppt = process.argv[3] || fileURLToPath(new URL('../../../apps/viewer-demo/public/example/office-demo.ppt', import.meta.url))
const fixture = await readFile(ppt)
assert.equal(fixture.subarray(0, 8).toString('hex'), 'd0cf11e0a1b11ae1', 'Expected a binary Office fixture')
const worker = '/full/vendor/ppt/dist/pptjs.worker.js'
const custom = '/full/vendor/ppt/dist/customer-worker.js'
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    if (path === '/') {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<!doctype html><meta charset="utf-8"><style>flyfish-file-viewer{display:block;width:900px;height:700px}</style><script src="/full/flyfish-file-viewer-web-full.iife.js"></script>')
    } else if (path === '/sample.ppt') {
      res.end(fixture)
    } else if (path.startsWith('/full/')) {
      const target = resolve(dist, (path === custom ? worker : path).slice('/full/'.length))
      assert.ok(target.startsWith(dist + sep))
      const bytes = await readFile(target)
      res.writeHead(200, { 'content-type': ({ '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm' })[extname(target)] || 'application/octet-stream' })
      res.end(bytes)
    } else { res.writeHead(404).end() }
  } catch { res.writeHead(404).end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
let browser
try {
  const playwright = await importPlaywright()
  const { chromium } = playwright.default || playwright
  browser = await launchBrowserForTest(chromium, 'chromium')
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
  const origin = 'http://127.0.0.1:' + server.address().port
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
  await page.addInitScript(() => {
    window.workerAttempts = []
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      constructor(url, ...options) {
        window.workerAttempts.push(new URL(url, location.href).pathname)
        super(url, ...options)
      }
    }
  })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin)
  await page.evaluate(async () => {
    const api = window.FlyfishFileViewerWebFull
    api.setDefaultFullAssetBaseUrl('/full/')
    api.defineFileViewerElement()
    window.viewer = document.createElement('flyfish-file-viewer')
    document.body.append(window.viewer)
    if (!window.viewer.getController()) throw new Error('Expected a connected, mounted element')
    window.sample = await (await fetch('/sample.ppt')).arrayBuffer()
  })
  const results = []
  for (const [label, options] of [
    ['disabled', { rendererMode: 'extend', presentation: { pptWorker: false } }],
    ['custom', { rendererMode: 'extend', presentation: { pptWorker: true, pptWorkerUrl: custom } }],
    ['default', undefined],
  ]) {
    await page.locator('.ppt-binary-shell').evaluateAll(shells => shells.forEach(shell => shell.setAttribute('data-issue614-old', '')))
    await page.evaluate(({ label, options }) => {
      window.workerAttempts.length = 0
      const filename = label + '.ppt'
      window.viewer.source = { filename, file: new File([window.sample], filename, { type: 'application/vnd.ms-powerpoint' }), ...(options ? { options } : {}) }
    }, { label, options })
    const current = page.locator('.ppt-binary-shell:not([data-issue614-old])')
    const canvas = current.locator('.ppt-binary-page canvas[data-render-state="rendered"]').first()
    await canvas.waitFor({ timeout: 60000 })
    const paint = await canvas.evaluate(c => ({ width: c.width, height: c.height }))
    assert.ok(paint.width > 0 && paint.height > 0)
    results.push({ label, mode: await current.getAttribute('data-ppt-runtime-mode'), paint, ...await page.evaluate(() => ({
      rendererMode: window.viewer.source.options.rendererMode, workers: window.workerAttempts.slice()
    })) })
  }
  console.log(JSON.stringify({ engine: await browser.version(), results, errors }, null, 2))
  assert.deepEqual(errors, [])
  assert.deepEqual(results.map(r => [r.label, r.mode, r.rendererMode]), [
    ['disabled', 'direct', 'extend'], ['custom', 'worker', 'extend'], ['default', 'worker', 'replace']
  ])
  assert.deepEqual(results[0].workers, [])
  assert.ok(results[1].workers.length > 0 && results[1].workers.every(path => path === custom))
  assert.ok(results[2].workers.length > 0 && results[2].workers.every(path => path === worker))
} finally {
  await browser?.close()
  await new Promise(resolve => server.close(resolve))
}
