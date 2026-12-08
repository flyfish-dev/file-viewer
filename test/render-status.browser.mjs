import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { launchBrowserForTest } from '../packages/build-support/browser-test-launch.mjs'

const root = resolve(import.meta.dirname, '..')
const output = resolve(root, 'output/render-status')

test('browser: literal filenames, asynchronous content, late failure, replacement and embedded identity', async () => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: root,
      contents: `
        import { createRendererRegistry, mountViewer } from './packages/core/src/browser.ts';
        window.events = []; window.controls = new Map();
        window.controller = mountViewer(document.querySelector('main'), {
          options: { toolbar: false, autoRenderers: false, locale: 'en-US', styleIsolation: 'none' },
        }, {
          fetchFile: async () => new Blob(['synthetic fixture']),
          registry: createRendererRegistry([{
            id: 'async-fixture', label: 'Asynchronous fixture', category: 'document', extensions: ['docx'],
            load: async context => {
              context.renderStatus.deferReady();
              window.controls.set(context.source.filename, {
                context,
                ready() { context.surface.container.textContent = context.source.filename; context.renderStatus.ready(); },
                error() { context.renderStatus.error(Error('Late renderer failure')); },
              });
              return { destroy() {} };
            },
          }]),
        });
        window.controller.subscribe((_state, event) => {
          if (event?.type === 'render-status') window.events.push(event.payload);
        });
      `,
    },
    bundle: true, format: 'iife', platform: 'browser', write: false,
    alias: { '@file-viewer/core': resolve(root, 'packages/core/src/index.ts') },
    logLevel: 'silent',
  })
  const browser = await launchBrowserForTest(chromium, 'chromium')
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.setContent('<!doctype html><main style="height:500px;width:800px"></main>')
    await page.addScriptTag({ content: outputFiles[0].text })
    await page.evaluate(() => window.controller.load({ file: new File(['fixture'], '1234#ASD.docx') }))
    let state = await page.evaluate(() => window.controller.getState())
    assert.equal(state.loading, true)
    assert.equal(state.ready, false)
    assert.equal(state.renderStatus.filename, '1234#ASD.docx')
    assert.equal(state.renderStatus.mounted, true)
    assert.equal(await page.locator('.file-viewer-web-content').getAttribute('aria-busy'), 'true')

    await page.evaluate(() => window.controls.get('1234#ASD.docx').ready())
    state = await page.evaluate(() => window.controller.getState())
    assert.equal(state.ready, true)
    assert.equal(state.renderStatus.readiness, 'renderer')
    assert.equal(await page.locator('[data-file-viewer-source-state="loading"]').count(), 0)
    assert.match(await page.locator('main').innerText(), /1234#ASD\.docx/)

    await page.evaluate(() => window.controls.get('1234#ASD.docx').error())
    assert.equal((await page.evaluate(() => window.controller.getState())).ready, false)
    assert.match(await page.locator('[role="alert"]').innerText(), /Late renderer failure/)

    await page.evaluate(() => window.controller.load({ url: '/files/literal%2523%3Fname.docx?token=1#preview' }))
    const before = await page.evaluate(() => window.events.length)
    await page.evaluate(() => {
      const old = window.controls.get('1234#ASD.docx');
      old.context.renderStatus.ready(); old.context.renderStatus.error(Error('obsolete'));
    })
    assert.equal(await page.evaluate(() => window.events.length), before)
    state = await page.evaluate(() => window.controller.getState())
    assert.equal(state.renderStatus.filename, 'literal%23?name.docx')
    assert.equal(state.loading, true)
    await page.evaluate(() => window.controls.get('literal%23?name.docx').ready())

    const embedded = await page.evaluate(async () => {
      const outer = window.controls.get('literal%23?name.docx').context;
      const target = document.createElement('div'); outer.surface.container.append(target);
      window.child = await outer.renderContext.renderNestedBuffer(new Uint8Array([1]).buffer, 'docx', target, { filename: 'inner.docx' });
      const inner = window.controls.get('inner.docx').context.renderStatus;
      inner.ready(); inner.error(Error('embedded failure'));
      return { outer: outer.renderStatus.loadId, latest: window.events.at(-1), state: window.controller.getState() };
    })
    assert.equal(embedded.latest.scope, 'embedded')
    assert.equal(embedded.latest.parentLoadId, embedded.outer)
    assert.equal(embedded.latest.state, 'error')
    assert.equal(embedded.state.ready, true)
    assert.equal(embedded.state.error, null)

    await mkdir(output, { recursive: true })
    await page.screenshot({ path: resolve(output, 'ready-outer-embedded-status.png') })
    await page.evaluate(async () => { await window.child.destroy(); window.controller.destroy() })
    const closedCount = await page.evaluate(() => window.events.length)
    await page.evaluate(() => {
      for (const { context } of window.controls.values()) {
        context.renderStatus.ready(); context.renderStatus.error(Error('closed'));
      }
    })
    assert.equal(await page.evaluate(() => window.events.length), closedCount)
    assert.deepEqual(errors, [])
    const report = { browser: browser.version(), passed: true, filenameCases: 2, asynchronousStatus: true, embeddedIdentity: true, staleCallbacks: true, pageErrors: errors }
    await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    console.log(JSON.stringify(report))
  } finally { await browser.close() }
})
