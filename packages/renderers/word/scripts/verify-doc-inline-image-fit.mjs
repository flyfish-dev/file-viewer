import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { establishWordBrowserOrigin } from '../test/browser-origin.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const fixture = new URL('../test/fixtures/legacy-doc-image-fit.doc', import.meta.url)
// An original drawing embedded at one and twelve inches in a synthetic ODT,
// exported from LibreOffice through the Word 97 filter. No customer content.
const bytes = await readFile(fixture)
assert.equal(bytes.subarray(0, 8).toString('hex'), 'd0cf11e0a1b11ae1')

const bundle = await build({
  stdin: {
    resolveDir: root,
    contents: `
      import render from './packages/renderers/word/src/wordDoc.ts';
      import { findFileViewerZoomProvider } from './packages/core/src/index.ts';
      window.word = { render, findFileViewerZoomProvider };
    `,
  },
  alias: {
    '@file-viewer/core': resolve(root, 'packages/core/src/index.ts'),
    '@file-viewer/doc': resolve(root, 'packages/renderers/doc/src/index.ts'),
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  logLevel: 'warning',
})

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1160 }, deviceScaleFactor: 1 })
  await establishWordBrowserOrigin(page)
  const requests = []
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route(/^https?:/, route => {
    requests.push(route.request().url())
    return route.abort()
  })
  await page.setContent('<!doctype html><style>body{margin:0}#host{width:100vw;height:100vh}</style><div id="host"></div>')
  await page.addScriptTag({ type: 'module', content: bundle.outputFiles[0].text })
  await page.waitForFunction(() => Boolean(window.word))
  await page.evaluate(async base64 => {
    const input = Uint8Array.from(atob(base64), char => char.charCodeAt(0)).buffer
    const host = document.getElementById('host')
    window.handle = await window.word.render(input, host, { filename: 'image-fit.doc' })
    window.zoom = window.word.findFileViewerZoomProvider(host)
    await Promise.all([...host.querySelectorAll('img')].map(image => image.decode()))
  }, bytes.toString('base64'))

  const measure = async scale => page.evaluate(async value => {
    window.zoom.setZoom(value)
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return [...document.querySelectorAll('.msdoc-root img')].map(image => {
      const box = image.getBoundingClientRect()
      const paper = image.closest('.msdoc-root').getBoundingClientRect()
      return {
        width: image.offsetWidth,
        height: image.offsetHeight,
        overflow: Math.round((box.right - paper.right) * 100) / 100,
      }
    })
  }, scale)

  const initial = await measure(1)
  console.log('100% zoom:', JSON.stringify(initial))
  if (process.env.DOC_IMAGE_FIT_SCREENSHOT) {
    const large = page.locator('.msdoc-root img').nth(1)
    await large.scrollIntoViewIfNeeded()
    await page.screenshot({ path: process.env.DOC_IMAGE_FIT_SCREENSHOT })
  }

  assert.equal(initial.length, 2)
  for (const scale of [1, 1.75, 3]) {
    const [normal, large] = await measure(scale)
    assert.deepEqual([normal.width, normal.height], [96, 96])
    assert.ok(large.overflow <= 0.1, `Image extends ${large.overflow}px past the sheet at ${scale * 100}%`)
    assert.ok(large.width > 500 && large.width < 1152, 'Oversized image must scale down without disappearing')
    assert.ok(Math.abs(large.width / large.height - 4 / 3) < 0.006, 'Keep the authored aspect ratio')
    assert.deepEqual([large.width, large.height], [initial[1].width, initial[1].height])
  }
  assert.ok((await page.locator('.msdoc-stage').textContent()).includes('Oversized inline image'))
  await page.evaluate(() => window.handle.unmount())
  assert.equal(await page.locator('.msdoc-stage').count(), 0)
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  console.log('PASS: binary DOC image fit at 100%, 175% and 300% with no external requests')
} finally {
  await browser.close()
}
