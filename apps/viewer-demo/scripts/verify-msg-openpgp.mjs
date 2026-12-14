import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { launchBrowserForTest } from '../../../packages/build-support/browser-test-launch.mjs'
import { createMsgFixture } from '../../../packages/renderers/email/test/fixtures/msg-fixture.mjs'
import { startRegressionDemo } from './regression-demo-server.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const signature = join(root, 'packages/renderers/signature')
const engine = process.argv[2] || 'chromium'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const report = { engine, cases: [], resources: [], workers: [], errors: [] }

// The Worker catches missing dynamic imports. A successful Vite build alone
// cannot prove that an OpenPGP file can actually be inspected.
if (!process.env.CLOSED_ISSUE_DEMO_URL) {
  const assets = join(root, 'apps/viewer-demo/dist/assets')
  const wasm = (await readdir(assets)).filter(file => /^rpgp_wrapper_bg-.*\.wasm$/.test(file))
  assert.equal(wasm.length, 1)
  report.wasm = sha(await readFile(join(assets, wasm[0])))
  assert.equal(report.wasm, sha(await readFile(join(signature, 'dist/rpgp-wasm/rpgp_wrapper_bg.wasm'))))
}

const demo = await startRegressionDemo(root)
let browser
try {
  browser = await launchBrowserForTest({ chromium, firefox, webkit }[engine], engine)
  report.version = browser.version()
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 } })
  page.on('pageerror', error => report.errors.push(error.message))
  page.on('worker', worker => report.workers.push(new URL(worker.url()).pathname))
  page.on('response', response => {
    const { pathname } = new URL(response.url())
    if (response.status() >= 400) report.errors.push(`${response.status()} ${pathname}`)
    if (/\/(msgReader|msgLegacy|signature\.worker|rpgp_wrapper)/.test(pathname)) report.resources.push(pathname)
  })
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(demo.origin).origin || ['blob:', 'data:'].includes(url.protocol)) return route.continue()
    report.errors.push(`External request to ${url.origin}`)
    return route.abort()
  })
  await page.goto(`${demo.origin}/?locale=en-US`)
  async function upload(name, buffer, expected, selector = '.email-header h2') {
    await page.locator('.viewer-file-identity').hover()
    await page.locator('.rail-nav-button--upload:not([aria-hidden="true"])').click()
    await page.locator('.desktop-upload-dropzone input[type=file]').setInputFiles({
      name, buffer, mimeType: 'application/octet-stream'
    })
    const result = page.locator(selector).filter({ hasText: expected })
    await result.waitFor({ state: 'visible', timeout: 60_000 })
    assert.equal(await result.textContent(), expected)
    report.cases.push({ name, sha256: sha(buffer), expected })
    assert.deepEqual(report.errors, [])
  }
  const counts = () => ['msgReader', 'msgLegacy'].map(key => report.resources.filter(path => path.includes(key)).length)
  await upload('plain.eml', Buffer.from('Subject: Plain message\r\n\r\nBody'), 'Plain message')
  assert.deepEqual(counts(), [0, 0])
  await upload('unicode.msg', Buffer.from(createMsgFixture({ version: 4 })), 'MSG preview — 中文 日本語')
  assert.deepEqual(counts(), [1, 0])
  const nested = page.locator('.attachment-item').filter({ hasText: 'Nested message.msg' })
  const size = nested.locator('em')
  assert.equal(await size.textContent(), '—')
  await nested.click()
  await page.locator('.email-attachment-render .email-header h2').filter({ hasText: 'Nested message' }).waitFor()
  report.nestedSize = await size.textContent()
  assert.match(report.nestedSize, /^[1-9]/)
  const ansi = createMsgFixture({ ansi: true, ansiCodepage: 437, ansiBytes: Uint8Array.of(67, 97, 102, 130, 0) })
  await upload('dos.msg', Buffer.from(ansi), 'Café')
  assert.deepEqual(counts(), [1, 1])
  assert.ok(![...report.resources, ...report.workers].some(path => /signature\.worker|rpgp_wrapper/.test(path)))
  for (const [name, classification] of [
    ['hello.cleartext.asc', 'cleartext-signed-message'],
    ['public-key.asc', 'public-key'],
    ['hello.sig', 'detached-signature'],
    ['hello.multi-signed.pgp', 'signed-message'],
    ['hello.encrypted.pgp', 'encrypted-message'],
  ]) {
    const bytes = await readFile(join(signature, 'test/fixtures/openpgp-synthetic', name))
    await upload(name, bytes, classification, '.signature-title p')
  }
  assert.ok(report.workers.some(path => path.includes('signature.worker')))
  await upload('sample.msg', await readFile(join(root, 'apps/viewer-demo/public/example/sample.msg')), 'A memo.')
  assert.deepEqual(counts(), [1, 1])
  await page.close()
  assert.deepEqual(report.errors, [])
  report.passed = true
} finally {
  console.log(JSON.stringify(report, null, 2))
  await browser?.close()
  await demo.close()
}
