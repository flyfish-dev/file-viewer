import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { launchBrowserForTest } from '../../../build-support/browser-test-launch.mjs'

const workspace = fileURLToPath(new URL('../../../../', import.meta.url))

test('issue #541: an isolated static HTML frame paints inline SVG without active content or requests', async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        import renderHtml from './packages/renderers/text/src/html.ts';
        window.mountHtmlPreview = async source => {
          const target = document.createElement('div');
          target.style.cssText = 'height:400px;width:500px';
          document.body.append(target);
          await renderHtml(new TextEncoder().encode(source).buffer, target, 'html');
        };
      `,
      resolveDir: workspace,
      sourcefile: 'html-svg-harness.js'
    },
    alias: { '@file-viewer/core': resolve(workspace, 'packages/core/src/index.ts') },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    logLevel: 'silent'
  })
  const browser = await launchBrowserForTest(chromium, 'chromium')
  const page = await browser.newPage({ viewport: { width: 600, height: 500 } })
  const requests = []
  const blockedRequests = []
  const networkRequests = []
  const errors = []
  page.on('request', (request) => requests.push(request.url()))
  page.on('requestfailed', (request) =>
    blockedRequests.push({ url: request.url(), error: request.failure()?.errorText })
  )
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://example.test/**', (route) => {
    networkRequests.push(route.request().url())
    return route.abort()
  })
  try {
    await page.setContent('<!doctype html><html><head></head><body></body></html>')
    await page.addScriptTag({ content: outputFiles[0].text })
    await page.evaluate(async () => {
      await window.mountHtmlPreview(`<!doctype html><html><body onload="window.executed=true">
        <h1>Report</h1><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" viewBox="0 0 200 100">
          <defs>
            <rect id="bar" x="10" y="20" width="40" height="80" fill="#2f5597"/>
            <rect id="bar2" x="70" y="40" width="40" height="60" fill="#2f5597"/>
          </defs>
          <use href="#bar"/><use xlink:href="#bar2"/>
          <text x="10" y="15" font-size="12">Chart</text>
          <use xlink:href="https://example.test/external.svg#bar"/>
          <image href="https://example.test/tracker"/>
          <foreignObject><iframe src="https://example.test/frame"></iframe></foreignObject>
          <script>window.executed=true;fetch('https://example.test/script')</script>
          <animate attributeName="href" values="https://example.test/animate"/>
        </svg><p>Figure 1</p><style>body{background-image:url(https://example.test/style)}</style>
      </body></html>`)
    })
    const frameElement = page.locator('.html-preview-frame')
    assert.equal(await frameElement.getAttribute('sandbox'), '')
    const frame = await (await frameElement.elementHandle()).contentFrame()
    await frame.waitForSelector('svg text')
    const result = await frame.evaluate(() => {
      const svg = document.querySelector('svg')
      const bar = document.querySelector('use[href="#bar"]')
      const rect = bar.getBBox()
      const xlinkBar = [...document.querySelectorAll('use')].find(
        (element) => element.getAttributeNS('http://www.w3.org/1999/xlink', 'href') === '#bar2'
      )
      const xlinkRect = xlinkBar.getBBox()
      return {
        svgSize: [svg.getBoundingClientRect().width, svg.getBoundingClientRect().height],
        bar: [rect.x, rect.y, rect.width, rect.height],
        xlinkBar: [xlinkRect.x, xlinkRect.y, xlinkRect.width, xlinkRect.height],
        chart: document.querySelector('svg text')?.textContent,
        caption: document.querySelector('p')?.textContent,
        executed: window.executed === true,
        forbidden: document.querySelectorAll('script,iframe,foreignObject,animate,[onload]').length,
        externalHrefs: [...document.querySelectorAll('svg *')]
          .flatMap((element) => [...element.attributes])
          .filter((attribute) => attribute.localName === 'href' && !attribute.value.startsWith('#'))
          .length,
        policy: document.head.firstElementChild?.getAttribute('content')
      }
    })
    assert.deepEqual(result.svgSize, [200, 100])
    assert.deepEqual(result.bar, [10, 20, 40, 80])
    assert.deepEqual(result.xlinkBar, [70, 40, 40, 60])
    assert.equal(result.chart, 'Chart')
    assert.equal(result.caption, 'Figure 1')
    assert.equal(result.executed, false)
    assert.equal(result.forbidden, 0)
    assert.equal(result.externalHrefs, 0)
    assert.match(result.policy, /script-src 'none'/)
    assert.deepEqual(networkRequests, [])
    assert.equal(requests.length, blockedRequests.length)
    assert.ok(
      blockedRequests.every((request) => /csp/i.test(request.error || '')),
      JSON.stringify(blockedRequests)
    )
    assert.deepEqual(errors, [])
    if (process.env.HTML_SVG_ARTIFACTS) {
      const directory = resolve(process.env.HTML_SVG_ARTIFACTS)
      await mkdir(directory, { recursive: true })
      await page.screenshot({ path: resolve(directory, 'html-inline-svg.png') })
      await writeFile(
        resolve(directory, 'result.json'),
        JSON.stringify({ ...result, requests, blockedRequests, networkRequests, errors }, null, 2)
      )
    }
  } finally {
    await browser.close()
  }
})
