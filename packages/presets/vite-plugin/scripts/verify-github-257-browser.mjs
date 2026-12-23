import assert from 'node:assert/strict'
import { fork, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir, totalmem } from 'node:os'
import { delimiter, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launchBrowserForTest } from '../../../build-support/browser-test-launch.mjs'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sourceRoot = resolve(packageDir, '../../..')
const currentVite = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8')).devDependencies.vite
assert.match(currentVite, /^8\.\d+\.\d+$/, 'The Vite 8 consumer must use the exact reviewed workspace release')
const output = resolve(sourceRoot, 'output/vite-copy-github-257')
const require = createRequire(import.meta.url)
const paths = (process.env.PATH || '').split(delimiter).filter(p => p.endsWith(`${sep}node_modules${sep}.bin`)).map(p => resolve(p, '..'))
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  assert.equal(result.status, 0, `${command} ${args.join(' ')}\n${result.stdout}\n${result.stderr}`)
  return result.stdout
}
async function file(path, value) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, value) }
const json = (path, value) => file(path, JSON.stringify(value, null, 2))
async function checkPage(origin, expectedBase, workerPath, label) {
  // A production build must never share a heap or a running Chromium process
  // with an earlier dev server. Only the three browser phases load Playwright.
  const playwright = await import(pathToFileURL(require.resolve('playwright', { paths: [sourceRoot, ...paths] })).href)
  const { chromium } = playwright.default || playwright
  const browser = await launchBrowserForTest(chromium, 'chromium', { headless: true })
  const page = await browser.newPage()
  const errors = []
  const workers = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.url().includes('pptx.worker.js')) workers.push({ url: response.url(), status: response.status(), mime: response.headers()['content-type'] })
  })
  try {
    await page.goto(origin)
    const last = page.locator('.flyfish-pptx-slide-slot[data-slide-number="20"]')
    await last.waitFor({ state: 'attached', timeout: 90000 })
    assert.equal(await page.locator('.flyfish-pptx-slide-slot').count(), 20)
    await last.scrollIntoViewIfNeeded()
    await last.locator('.slide').waitFor({ timeout: 45000 })
    assert.ok((await last.innerText()).trim().length > 0, 'The last slide must contain rendered text')
    const errorElements = page.locator('.pptx-error:visible, .flyfish-pptx-slide-error:visible')
    assert.deepEqual(await errorElements.allTextContents(), [], 'A visible slide error must not count as rendered content')
    const response = await page.request.get(new URL(expectedBase + 'vendor/pptx/pptx.worker.js', origin).href)
    const localHash = sha256(await readFile(workerPath))
    assert.equal(sha256(await response.body()), localHash, 'HTTP Worker must match the actual copied package bytes')
    assert.match(response.headers()['content-type'], /javascript/)
    assert.ok(workers.length > 0, 'The renderer must start its real Worker, not just probe a URL')
    for (const worker of workers) {
      assert.equal(new URL(worker.url).pathname, expectedBase + 'vendor/pptx/pptx.worker.js')
      assert.equal(worker.status, 200)
      assert.match(worker.mime, /javascript/)
    }
    assert.deepEqual(errors, [])
    const report = { label, origin, slides: 20, lastSlideRendered: true, workers, workerSha256: localHash, errors, passed: true }
    await page.screenshot({ path: join(output, `${label}.png`) })
    console.log(`[issue-257] ${label}: 20 slides, last slide rendered, actual Worker MIME/path/hash passed`)
    return report
  } finally { await browser.close() }
}

// Rollup retains a dev graph beyond server.close(). Isolate each phase in a
// short-lived process; do not change Vite's production optimizer or assets.
const phases = ['default-dev', 'compile', 'default-build', 'explicit-dev']
// The full 3.0.2 consumer is intentionally not externalized or reduced. Its
// Vite 6 production graph needs more than Node's default 2 GiB old space.
const memoryLimit = Math.min(totalmem(), process.constrainedMemory?.() || Infinity)
const smallLinux = process.platform === 'linux' && memoryLimit <= 12 * 1024 ** 3
function compileProcessOptions() {
  if (!smallLinux) return {}
  const env = { ...process.env }
  const defaults = {
    MALLOC_ARENA_MAX: '2', MALLOC_TRIM_THRESHOLD_: '65536', MALLOC_TOP_PAD_: '65536',
    UV_THREADPOOL_SIZE: '2', GOMAXPROCS: '2', GOGC: '30', GOMEMLIMIT: '480MiB', RAYON_NUM_THREADS: '2'
  }
  for (const [key, value] of Object.entries(defaults)) env[key] ??= value
  const execArgv = [...process.execArgv, '--optimize-for-size', '--max-semi-space-size=6']
  if (Number(process.versions.node.split('.')[0]) >= 24) execArgv.push('--memory-saver-mode')
  // Respect an explicitly configured old-space ceiling. The release Box has
  // 8 GiB shared with its desktop; 3200 MiB is an upper bound, not a minimum.
  if (!/--max[-_]old[-_]space[-_]size(?:[-_]percentage)?(?:=|\s)/.test([env.NODE_OPTIONS, ...execArgv].join(' '))) {
    const mib = Math.min(3200, Math.floor(memoryLimit * 0.45 / 2 ** 20))
    execArgv.push('--max-old-space-size=' + mib)
  }
  return { env, execArgv }
}
async function executePhase(phase, major) {
  assert.ok(phases.includes(phase) && [6, 8].includes(major), 'Unknown Vite acceptance phase')
  const app = process.cwd()
  const consumer = createRequire(join(app, 'package.json'))
  const vite = await import(pathToFileURL(consumer.resolve('vite')).href)
  const plugin = await import(pathToFileURL(consumer.resolve('@file-viewer/vite-plugin')).href)
  const baseDir = phase === 'explicit-dev' ? 'assets/viewer' : undefined
  const id = baseDir ? 'explicit' : 'default'
  const expectedBase = '/tenant/app/' + (baseDir || 'file-viewer') + '/'
  const config = () => ({
    configFile: false, root: join(app, 'preview'), base: '/tenant/app/', publicDir: 'static', logLevel: 'warn',
    plugins: [plugin.fileViewerRenderers({ copyAssets: baseDir ? { baseDir } : true })],
    build: {
      outDir: 'build-' + id,
      // Rollup otherwise admits 1,000 file operations at once. Queue the same
      // graph on small runners; keep its dependencies, minifier and output.
      ...(smallLinux && phase === 'compile' && major === 6 ? { rollupOptions: { maxParallelFileOps: 12 } } : {})
    },
    server: { host: '127.0.0.1', port: 0 }
  })
  if (phase === 'compile') {
    await vite.build(config())
    console.log('[issue-257] Vite ' + major + ' production build completed; peak RSS ' + process.resourceUsage().maxRSS + ' KiB')
    return null
  }
  if (phase === 'default-build') {
    const preview = await vite.preview({ ...config(), preview: { host: '127.0.0.1', port: 0 } })
    try {
      return await checkPage('http://127.0.0.1:' + preview.httpServer.address().port + '/tenant/app/', expectedBase,
        join(app, 'preview/build-default/file-viewer/vendor/pptx/pptx.worker.js'), 'vite-' + major + '-default-build')
    } finally {
      preview.httpServer.closeAllConnections()
      await new Promise(resolve => preview.httpServer.close(resolve))
    }
  }
  const server = await vite.createServer(config())
  try {
    await server.listen()
    return await checkPage('http://127.0.0.1:' + server.httpServer.address().port + '/tenant/app/', expectedBase,
      join(app, 'preview/static', baseDir || 'file-viewer', 'vendor/pptx/pptx.worker.js'), 'vite-' + major + '-' + id + '-dev')
  } finally { await server.close() }
}

async function runPhase(app, major, phase) {
  const child = fork(fileURLToPath(import.meta.url), ['--child-phase', phase, String(major)], {
    cwd: app, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    ...(phase === 'compile' ? compileProcessOptions() : {})
  })
  const messages = []
  child.on('message', message => messages.push(message))
  const [code, signal] = await once(child, 'exit')
  assert.equal(code, 0, 'Vite ' + major + ' ' + phase + ' failed: ' + (signal || code))
  assert.equal(messages.length, 1, 'Missing or ambiguous phase evidence')
  const result = messages[0]
  assert.equal(result.phase, phase)
  assert.equal(result.major, major)
  if (phase === 'compile') assert.equal(result.report, null)
  else {
    assert.equal(result.report?.label, 'vite-' + major + '-' + phase)
    assert.equal(result.report?.passed, true)
  }
  return result.report
}

async function runMatrix() {
  const work = await realpath(await mkdtemp(join(tmpdir(), 'file-viewer-257-browser-')))
  const reports = []
  await mkdir(output, { recursive: true })
  await mkdir(join(work, 'pack'))
  run('pnpm', ['pack', '--pack-destination', join(work, 'pack')], packageDir)
  const tarball = join(work, 'pack', (await readdir(join(work, 'pack'))).find(name => name.endsWith('.tgz')))
  try {
    for (const major of [6, 8]) {
      const app = join(work, `vite-${major}`)
      // The published full baseline is deliberate: only the plugin under test is
      // replaced. No monorepo resolver or renderer override can hide path errors.
      await json(join(app, 'package.json'), {
        name: `issue-257-vite-${major}`, private: true, type: 'module',
        dependencies: { '@file-viewer/vue3-full': '3.0.2', '@file-viewer/vite-plugin': `file:${tarball}`, vue: '3.5.42', vite: major === 6 ? '6.4.3' : currentVite }
      })
      await json(join(app, 'preview/package.json'), { name: 'nested-preview', private: true, type: 'module' })
      await file(join(app, 'preview/index.html'), '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="app"></div><script type="module" src="./main.js"></script></body></html>')
      await file(join(app, 'preview/main.js'), `import { createApp, h } from 'vue';
import { FileViewer } from '@file-viewer/vue3-full';
createApp({ render: () => h(FileViewer, { url: import.meta.env.BASE_URL + 'sample.pptx', style: 'height:720px' }) }).mount('#app');`)
      await mkdir(join(app, 'preview/static'), { recursive: true })
      await copyFile(join(sourceRoot, 'apps/viewer-demo/public/example/ppt.pptx'), join(app, 'preview/static/sample.pptx'))
      await writeFile(join(output, `vite-${major}-install.log`), run('pnpm', ['install', '--ignore-scripts', '--registry=https://registry.npmjs.org'], app))
      for (const phase of phases) {
        const report = await runPhase(app, major, phase)
        if (report) reports.push(report)
      }
    }
    assert.deepEqual(reports.map(row => row.label), [6, 8].flatMap(major =>
      ['default-dev', 'default-build', 'explicit-dev'].map(label => 'vite-' + major + '-' + label)))
  } finally {
    await writeFile(join(output, 'report.json'), JSON.stringify({ pluginSha256: sha256(await readFile(tarball)), cases: reports }, null, 2))
    if (process.env.VITE_COPY_KEEP === '1') console.log('[issue-257] kept ' + work)
    else await rm(work, { recursive: true, force: true })
  }
}

if (process.argv[2] === '--child-phase') {
  assert.equal(typeof process.send, 'function', 'Internal phases require a parent IPC channel')
  const [, , , phase, arg] = process.argv
  const major = Number(arg)
  const report = await executePhase(phase, major)
  await new Promise((resolve, reject) => process.send({ phase, major, report }, error => error ? reject(error) : resolve()))
  process.disconnect()
} else {
  assert.equal(process.argv.length, 2, 'Use the complete six-case Vite browser gate')
  await runMatrix()
}
