import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { delimiter, dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildPackedIssueConsumer } from './build-packed-issue-consumer.mjs'
import { assertAngularViteToolchain } from './lib/angular-toolchain.mjs'
import { verifyAngularDevelopmentAssetModes } from './lib/angular-asset-modes.mjs'
import { launchBrowserForTest } from '../../../packages/build-support/browser-test-launch.mjs'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const project = process.env.PACKED_ANGULAR_CONSUMER_DIR
  ? resolve(process.env.PACKED_ANGULAR_CONSUMER_DIR)
  : await buildPackedIssueConsumer(process.env.PACKED_ISSUE_PACKAGE_DIR, {
      fixture: 'angular-pptx',
      required: [
        '@file-viewer/core',
        '@file-viewer/web',
        '@file-viewer/pptx',
        '@file-viewer/preset-office'
      ],
      renderers: 'office-presentation'
    })
const browserName = process.env.PACKED_ANGULAR_BROWSER || 'chromium'
assert.ok(
  ['chromium', 'webkit'].includes(browserName),
  `Unsupported Angular test browser: ${browserName}`
)
const output = resolve(
  project,
  browserName === 'chromium'
    ? 'angular-regression-evidence'
    : `angular-regression-evidence-${browserName}`
)
await mkdir(output, { recursive: true })
const require = createRequire(import.meta.url)
const consumerRequire = createRequire(resolve(project, 'package.json'))
const JSZip = consumerRequire('jszip')
const expectedWorkerSha256 = createHash('sha256')
  .update(await readFile(consumerRequire.resolve('@file-viewer/pptx/worker/pptx.worker.js')))
  .digest('hex')
const servedWorkers = []
const archive = await JSZip.loadAsync(await readFile(resolve(project, 'public/sample.pptx')))
const presentation = await archive.file('ppt/presentation.xml').async('string')
const expectedSlides = (presentation.match(/<p:sldId\b/g) || []).length
assert.ok(expectedSlides > 0, 'Fixture has no presentation slide relationships')
let playwright
for (const path of [
  source,
  ...(process.env.PATH || '')
    .split(delimiter)
    .filter((p) => p.endsWith(`${sep}node_modules${sep}.bin`))
    .map((p) => resolve(p, '..'))
]) {
  try {
    playwright = await import(pathToFileURL(require.resolve('playwright', { paths: [path] })).href)
    break
  } catch {}
}
assert.ok(playwright, 'Run with npm exec --package playwright')
const browserType = playwright[browserName] || playwright.default?.[browserName]
assert.ok(browserType, `Playwright does not provide ${browserName}`)
const browser = await launchBrowserForTest(browserType, browserName, {
  headless: true
})
const report = {
  project,
  browser: browserName,
  angular: consumerRequire('@angular/core/package.json').version,
  tooling: {
    build: consumerRequire('@angular/build/package.json').version,
    cli: consumerRequire('@angular/cli/package.json').version,
    vite: createRequire(consumerRequire.resolve('@angular/build/package.json'))('vite/package.json').version
  },
  baseHref: '/ui/',
  expectedSlides,
  expectedWorkerSha256,
  cases: [],
  passed: false
}
const acceptedFixture = JSON.parse(
  await readFile(resolve(source, 'apps/component-demo/test/angular-pptx/package.json'), 'utf8')
)
assert.equal(report.angular, acceptedFixture.dependencies['@angular/core'])
assert.equal(report.tooling.build, acceptedFixture.devDependencies['@angular/build'])
assert.equal(report.tooling.cli, acceptedFixture.devDependencies['@angular/cli'])
assertAngularViteToolchain(
  acceptedFixture,
  consumerRequire('@angular/build/package.json').dependencies.vite,
  report.tooling.vite
)
let dev,
  server,
  page,
  devLog = '',
  devLogs = []

async function bind(server) {
  await new Promise((done, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', done)
  })
  return server.address().port
}
async function verify(mode, port) {
  page = await browser.newPage({ viewport: { width: 1200, height: 820 } })
  page.setDefaultTimeout(90_000)
  const workers = [],
    closedWorkers = [],
    errors = [],
    responses = [],
    failures = [],
    navigations = []
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations.push(frame.url())
  })
  page.on('worker', (worker) => {
    const index = workers.push(worker.url()) - 1
    worker.on('close', () => closedWorkers.push(index))
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (response) =>
    responses.push({
      url: response.url(),
      status: response.status(),
      mime: response.headers()['content-type'] || ''
    })
  )
  page.on('requestfailed', (request) =>
    failures.push({ url: request.url(), failure: request.failure() })
  )
  const result = {
    mode,
    url: `http://127.0.0.1:${port}/ui/`,
    workers,
    errors,
    responses,
    failures,
    navigations,
    passed: false
  }
  report.cases.push(result)
  await page.goto(result.url)
  const first = page.locator('.flyfish-pptx-slide-slot').first()
  await first.waitFor({ state: 'visible' })
  await page.locator('.flyfish-pptx-content[data-render-state="ready"]').waitFor()
  await page.waitForFunction(() => {
    const query = (root) =>
      [...root.querySelectorAll('*')].some(
        (el) =>
          (el.matches('.flyfish-pptx-slide-slot') && el.textContent.trim().length > 5) ||
          (el.shadowRoot && query(el.shadowRoot))
      )
    return query(document)
  })
  result.slides = await page.locator('.flyfish-pptx-slide-slot').count()
  assert.equal(result.slides, expectedSlides, `${mode}: the Worker did not process every slide`)
  result.text = (await first.innerText()).slice(0, 200)
  await page.screenshot({ path: resolve(output, `${mode}-first.png`) })
  const last = page.locator('.flyfish-pptx-slide-slot').last()
  await last.scrollIntoViewIfNeeded()
  await last.locator('.slide').waitFor({ state: 'visible' })
  assert.equal(
    await page.locator('.flyfish-pptx-slide-error').count(),
    0,
    `${mode}: slide parsing/rendering failed`
  )
  assert.equal(navigations.length, 1, `${mode}: the document reloaded during verification`)
  assert.ok(workers.length > 0, `${mode}: PPTX silently fell back to main-thread parsing`)
  const usesCopiedWorker = (url) => url.includes('/file-viewer/vendor/pptx/pptx.worker.js')
  const usesDirectPackageWorker = (url) =>
    url.includes('/node_modules/@file-viewer/pptx/dist/worker/pptx.worker.js')
  assert.ok(
    workers.every((url) => usesCopiedWorker(url) || usesDirectPackageWorker(url)),
    `${mode}: Worker URL must be a copied asset or a directly served package Worker`
  )
  if (mode === 'production') {
    assert.ok(
      workers.every(usesCopiedWorker),
      'production: Angular must use the CLI-staged PPTX Worker'
    )
  }
  assert.deepEqual(errors, [], `${mode}: browser runtime errors`)
  assert.deepEqual(failures, [], `${mode}: failed application/Worker requests`)
  for (const url of new Set(workers)) {
    assert.ok(
      !url.includes('/vite/deps/worker/'),
      `${mode}: optimized cache path leaked into Worker URL`
    )
    const matches = responses.filter((response) => response.url === url)
    assert.ok(
      matches.length && matches.every((r) => r.status === 200 && /javascript/.test(r.mime)),
      `${mode}: Worker did not load executable JavaScript: ${url}`
    )
    if (mode === 'production') {
      const sent = servedWorkers.filter((entry) => new URL(entry.path, result.url).href === url)
      assert.equal(sent.length, matches.length, 'Missing production Worker delivery evidence')
      for (const [index, entry] of sent.entries()) {
        matches[index].sha256 = entry.sha256
        assert.equal(
          entry.sha256,
          expectedWorkerSha256,
          'production: served PPTX Worker differs from the installed package'
        )
      }
    }
  }
  assert.ok(
    !responses.some((response) => response.status >= 400),
    `${mode}: application returned failed resource responses`
  )
  await page.screenshot({ path: resolve(output, `${mode}.png`) })
  await page.waitForFunction(
    () => typeof window.fileViewerRegressionDestroyAngularApp === 'function'
  )
  await page.evaluate(() => window.fileViewerRegressionDestroyAngularApp())
  await page.waitForFunction(() => !document.querySelector('.flyfish-pptx-content'))
  for (let attempt = 0; attempt < 100 && closedWorkers.length < workers.length; attempt++)
    await page.waitForTimeout(50)
  assert.equal(
    closedWorkers.length,
    workers.length,
    `${mode}: Angular disposal must terminate every PPTX Worker before closing the page`
  )
  assert.deepEqual(errors, [], `${mode}: Angular disposal caused browser errors`)
  result.disposal = {
    applicationDestroyed: true,
    viewerDomRemoved: true,
    workerCount: workers.length,
    closedWorkerIndexes: [...closedWorkers]
  }
  result.passed = true
  await page.close()
}

async function startDev() {
  // Each development mode starts a fresh Angular server. A prior server's
  // completion line cannot prove that this server has compiled its bundle.
  devLog = ''
  const probe = createServer()
  const port = await bind(probe)
  await new Promise((done) => probe.close(done))
  dev = spawn(
    process.execPath,
    [
      resolve(project, 'node_modules/@angular/cli/bin/ng.js'),
      'serve',
      '--host',
      '127.0.0.1',
      '--port',
      String(port)
    ],
    {
      cwd: project,
      env: { ...process.env, NG_CLI_ANALYTICS: 'false' },
      stdio: ['ignore', 'pipe', 'pipe']
    }
  )
  const appendDevLog = (bytes) => {
    const text = bytes.toString()
    devLog += text
    devLogs.push(text)
  }
  dev.stdout.on('data', appendDevLog)
  dev.stderr.on('data', appendDevLog)
  const deadline = Date.now() + 120_000
  while (true) {
    assert.equal(dev.exitCode, null, `ng serve exited: ${devLog}`)
    assert.ok(
      !devLog.includes('Application bundle generation failed.'),
      `ng serve failed to compile: ${devLog}`
    )
    try {
      const response = await fetch(`http://127.0.0.1:${port}/ui/`, {
        signal: AbortSignal.timeout(1000)
      })
      if (response.ok && devLog.includes('Application bundle generation complete.')) break
    } catch {}
    assert.ok(Date.now() < deadline, `ng serve did not start: ${devLog}`)
    await new Promise((done) => setTimeout(done, 200))
  }
  return port
}

async function stopDev() {
  if (!dev) return
  const child = dev
  dev = undefined
  if (child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((done) => child.once('exit', done))
    child.kill('SIGTERM')
    await exited
  }
}

async function verifyMissingManifestDiagnostic(port, manifest) {
  const held = `${manifest}.held`
  await rename(manifest, held)
  try {
    page = await browser.newPage({ viewport: { width: 1200, height: 820 } })
    page.setDefaultTimeout(30_000)
    const workers = [],
      errors = [],
      responses = [],
      failures = []
    page.on('worker', (worker) => workers.push(worker.url()))
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('response', (response) =>
      responses.push({ url: response.url(), status: response.status() })
    )
    page.on('requestfailed', (request) =>
      failures.push({ url: request.url(), failure: request.failure() })
    )
    const result = {
      mode: 'production-missing-manifest-diagnostic',
      url: `http://127.0.0.1:${port}/ui/`,
      workers,
      errors,
      responses,
      failures,
      passed: false
    }
    report.cases.push(result)
    await page.goto(result.url)
    const error = page.locator('.file-viewer-render-error')
    await error.waitFor({ state: 'visible' })
    result.text = await error.innerText()
    await page.waitForFunction(() => {
      return (
        document
          .querySelector('[data-testid="angular-pptx-host"]')
          ?.getAttribute('data-viewer-state') === 'error'
      )
    })
    result.state = await page
      .locator('[data-testid="angular-pptx-host"]')
      .getAttribute('data-viewer-state')
    assert.match(result.text, /file-viewer-copy-assets/)
    assert.equal(result.state, 'error', 'missing manifest: controller must enter the error state')
    assert.deepEqual(workers, [], 'missing manifest: no unresolved Worker may start')
    assert.deepEqual(errors, [], 'missing manifest: the renderer must surface a handled diagnostic')
    assert.deepEqual(
      failures,
      [],
      'missing manifest: the renderer must not request a guessed Worker URL'
    )
    assert.ok(
      !responses.some((response) => response.url.endsWith('/worker/pptx.worker.js')),
      'missing manifest: guessed application-relative Worker URL requested'
    )
    await page.screenshot({ path: resolve(output, 'production-missing-manifest-diagnostic.png') })
    result.passed = true
    await page.close()
  } finally {
    await rename(held, manifest)
  }
}

try {
  await verifyAngularDevelopmentAssetModes({
    start: startDev,
    stop: stopDev,
    verify
  })

  const root = resolve(project, 'dist/browser')
  server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost')
    const name = url.pathname.startsWith('/ui/') ? url.pathname.slice(4) || 'index.html' : ''
    const file = resolve(root, name)
    if (!name || !file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end('Not found')
      return
    }
    const mime =
      {
        '.html': 'text/html',
        '.json': 'application/json',
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.css': 'text/css',
        '.wasm': 'application/wasm'
      }[extname(file)] || 'application/octet-stream'
    response.writeHead(200, { 'content-type': mime })
    const stream = createReadStream(file)
    // Chromium may not expose the Worker response body. Hash the stream that
    // actually reaches the browser, not a second request or a staging copy.
    if (name === 'file-viewer/vendor/pptx/pptx.worker.js') {
      const hash = createHash('sha256')
      stream.on('data', (chunk) => hash.update(chunk))
      stream.on('end', () => servedWorkers.push({ path: request.url, sha256: hash.digest('hex') }))
    }
    stream.pipe(response)
  })
  const productionPort = await bind(server)
  await verify('production', productionPort)
  await verifyMissingManifestDiagnostic(
    productionPort,
    resolve(root, 'file-viewer/flyfish-viewer-assets.json')
  )
  report.candidates = JSON.parse(
    await readFile(resolve(project, 'candidate-packages.json'), 'utf8')
  )
  report.passed = true
} catch (error) {
  report.error = String(error)
  if (page && !page.isClosed()) await page.screenshot({ path: resolve(output, 'failure.png') })
  throw error
} finally {
  await stopDev()
  await browser.close()
  if (server) await new Promise((done) => server.close(done))
  await writeFile(resolve(output, 'ng-serve.log'), devLogs.join(''))
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
}
console.log(`Angular 22 ng serve and production /ui/ PPTX Worker passed: ${output}`)
