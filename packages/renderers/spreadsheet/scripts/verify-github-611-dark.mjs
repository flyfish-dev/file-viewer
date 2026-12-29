import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import JSZip from 'jszip'
import { chromium, firefox, webkit } from 'playwright'
import { launchBrowserForTest } from '../../../build-support/browser-test-launch.mjs'
import { utils, write } from 'styled-exceljs'

const packageRoot = resolve(import.meta.dirname, '..')
const book = utils.book_new()
const values = ['CanvasInk', 'WrappedInk', 'BlackOnMint', 'YellowOnNavy', 'AuthoredRed',
  'ConditionalInk', 'RichSentinel', 'A source overflowing into a neighboring empty cell',
  'MergedInk', 'SearchInk', 'DefaultInk', 7, 3,
  'Automatic overflow ink across a blank navy cell and a third unfilled cell',
  'Black overflow ink across a blank mint cell and a third unfilled cell',
  'Black overflow ink across a blank navy cell and a third unfilled cell',
  'Black overflow ink across a blank orange cell and a third unfilled cell']
const sheet = utils.aoa_to_sheet(values.map((value, index) => index >= 13 ? [value, '', ''] : [value]))
sheet['!cols'] = [{ wpx: 142 }, { wpx: 142 }, { wpx: 142 }]
sheet['!merges'] = [utils.decode_range('A9:B9')]
sheet['!ref'] = 'A1:C17'
utils.book_append_sheet(book, sheet, 'Ink')
const zip = await JSZip.loadAsync(write(book, { type: 'array', bookType: 'xlsx', bookSST: true }))
async function replaceXml(path, before, after) {
  const source = await zip.file(path).async('string')
  const next = source.replace(before, after)
  assert.notEqual(next, source, path)
  zip.file(path, next)
}
// Write real OOXML XFs, fills, rich runs and rules rather than mocking cached styles.
const font = rgb => `<font><sz val="11"/><color rgb="${rgb}"/><name val="Calibri"/></font>`
const fill = rgb => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`
const xf = (fontId, fillId, wrap = false) => `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">${wrap ? '<alignment wrapText="1"/>' : ''}</xf>`
await replaceXml('xl/styles.xml', '<fonts count="1">', '<fonts count="5">')
await replaceXml('xl/styles.xml', '</fonts>', ['FF000000', 'FFFFFF00', 'FFFF0000'].map(font).join('') +
  '<font><sz val="11"/><name val="Calibri"/></font></fonts>')
await replaceXml('xl/styles.xml', '<fills count="2">', '<fills count="5">')
await replaceXml('xl/styles.xml', '</fills>', fill('FFC3DFDA') + fill('FF17365D') + fill('FFFF5500') + '</fills>')
await replaceXml('xl/styles.xml', '<cellXfs count="1">', '<cellXfs count="10">')
await replaceXml('xl/styles.xml', '</cellXfs>', [xf(1, 0), xf(1, 0, true), xf(1, 2, true),
  xf(2, 3, true), xf(3, 0, true), xf(4, 0), xf(4, 3), xf(4, 2), xf(4, 4)].join('') + '</cellXfs>')
for (const [index, styleId] of [1, 2, 3, 4, 5, 2, 1, 1, 2, 2, 0, 1, 1].entries()) {
  const cell = `<c r="A${index + 1}"`
  await replaceXml('xl/worksheets/sheet1.xml', cell, `${cell} s="${styleId}"`)
}
for (const [address, styleId] of Object.entries({ A14: 6, B14: 7, C14: 6,
  A15: 1, B15: 8, C15: 1, A16: 1, B16: 7, C16: 1, A17: 1, B17: 9, C17: 1 })) {
  const cell = `<c r="${address}"`
  await replaceXml('xl/worksheets/sheet1.xml', cell, `${cell} s="${styleId}"`)
}
await replaceXml('xl/styles.xml', '<dxfs count="0"/>', '<dxfs count="1"><dxf><font><color rgb="FF009944"/></font></dxf></dxfs>')
await replaceXml('xl/worksheets/sheet1.xml', '</sheetData>', '</sheetData><conditionalFormatting sqref="A12:A13"><cfRule type="dataBar" priority="2"><dataBar><cfvo type="num" val="0"/><cfvo type="num" val="10"/><color rgb="FF1873C6"/></dataBar></cfRule></conditionalFormatting><conditionalFormatting sqref="A6"><cfRule type="expression" dxfId="0" priority="1"><formula>TRUE</formula></cfRule></conditionalFormatting>')
await replaceXml('xl/sharedStrings.xml', '<si><t>RichSentinel</t></si>', '<si><r><rPr><color rgb="FF000000"/></rPr><t>RichBlack</t></r><r><rPr><color rgb="FFCC0055"/></rPr><t>RichPink</t></r></si>')
const fixture = await zip.generateAsync({ type: 'nodebuffer' })
const bundle = await build({
  stdin: { resolveDir: packageRoot, contents: `
    import { renderFileViewerSpreadsheet } from './dist/index.js'
    import { findFileViewerSearchProvider } from '@file-viewer/core'
    const host = document.querySelector('main')
    const buffer = await (await fetch('/fixture.xlsx')).arrayBuffer()
    window.openBook = async (theme, worker) => {
      window.viewer?.unmount()
      window.canvasInks = {}
      window.viewer = await renderFileViewerSpreadsheet(buffer.slice(0), host, 'xlsx', {
        filename: 'ink.xlsx', options: { theme, spreadsheet: { worker, workerUrl: '/sheet.worker.js' } }
      })
    }
    window.searchBook = text => findFileViewerSearchProvider(window.viewer.$el).search(text)
  ` }, bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022'
})
const assets = new Map([
  ['/', ['text/html', '<!doctype html><link rel="icon" href="data:,"><style>html,body,main{margin:0;height:100%}</style><main></main><script type="module" src="/app.js"></script>']],
  ['/app.js', ['text/javascript', bundle.outputFiles[0].contents]],
  ['/fixture.xlsx', ['application/octet-stream', fixture]],
  ['/sheet.worker.js', ['text/javascript', await readFile(resolve(packageRoot, 'dist/worker/sheet.worker.js'))]],
  ['/sheet.codepages.js', ['text/javascript', await readFile(resolve(packageRoot, 'dist/worker/sheet.codepages.js'))]]
])
const server = createServer((req, res) => {
  const asset = assets.get(req.url)
  if (!asset) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': asset[0] }).end(asset[1])
})
await new Promise(ready => server.listen(0, '127.0.0.1', ready))
// The canvas draws before the virtual DOM overlays are replaced. Read the final
// attached elements, not a detached span from a preceding animation frame.
const settle = table => table.evaluate(host => new Promise((done, reject) => {
  let lastMutation = performance.now()
  const start = lastMutation
  const observer = new MutationObserver(() => { lastMutation = performance.now() })
  observer.observe(host, { subtree: true, childList: true })
  function frame(now) {
    if (now - lastMutation > 100) { observer.disconnect(); done(); return }
    if (now - start > 5000) { observer.disconnect(); reject(Error('Grid did not settle')); return }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}))
const engines = { chromium, firefox, webkit }
const engine = process.env.FILE_VIEWER_TEST_BROWSER || 'chromium'
let browser
try {
  browser = await launchBrowserForTest(engines[engine], engine)
  for (const worker of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 } })
    const errors = [], workers = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => { if (response.status() >= 400) errors.push(response.status()) })
    page.on('worker', handle => workers.push(new URL(handle.url()).pathname))
    await page.addInitScript(() => {
      const fillText = CanvasRenderingContext2D.prototype.fillText
      CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
        const root = this.canvas.closest('.excel-wrapper')
        if ((value === 'CanvasInk' || value === 'DefaultInk') && root?.isConnected) {
          window.canvasInks[root.dataset.spreadsheetTheme + value] = this.fillStyle
        }
        return fillText.call(this, value, ...args)
      }
    })
    await page.goto('http://127.0.0.1:' + server.address().port)
    await page.waitForFunction(() => typeof window.openBook === 'function')
    for (const theme of ['light', 'dark', 'light']) {
      await page.evaluate(([name, useWorker]) => window.openBook(name, useWorker), [theme, worker])
      await page.locator('.excel-wrapper .loading.hidden').waitFor({ state: 'attached' })
      await page.waitForFunction(name => !!window.canvasInks[name + 'CanvasInk'] && !!window.canvasInks[name + 'DefaultInk'], theme)
      const table = page.locator('.table-host')
      await settle(table)
      const ink = text => table.evaluate((host, label) => [...new Set([...host.querySelectorAll('span')]
        .filter(element => !element.childElementCount && element.textContent === label)
        .map(element => getComputedStyle(element).color))], text)
      const black = 'rgb(0, 0, 0)', readable = theme === 'dark' ? 'rgb(229, 231, 235)' : black
      assert.equal(await page.evaluate(name => window.canvasInks[name + 'CanvasInk'], theme), theme === 'dark' ? '#e5e7eb' : '#000000', 'canvas')
      assert.equal(await page.evaluate(name => window.canvasInks[name + 'DefaultInk'], theme),
        theme === 'dark' ? '#e5e7eb' : '#000000', 'workbook-default canvas ink')
      assert.deepEqual(await ink('7'), [black], 'an authored data bar keeps its ink')
      assert.ok(await table.locator('[data-file-viewer-data-bar]').count() >= 2, 'real data bars')
      assert.deepEqual(await ink('WrappedInk'), [readable], 'wrapped DOM text')
      assert.deepEqual(await ink('BlackOnMint'), [black], 'author fill plus black')
      assert.deepEqual(await ink('YellowOnNavy'), ['rgb(255, 255, 0)'], 'author pair')
      assert.deepEqual(await ink('AuthoredRed'), ['rgb(255, 0, 0)'], 'color-only workbook ink')
      assert.deepEqual(await ink('ConditionalInk'), ['rgb(0, 153, 68)'], 'font-only conditional format')
      assert.deepEqual(await ink('RichBlack'), [readable], 'black rich run')
      assert.deepEqual(await ink('RichPink'), ['rgb(204, 0, 85)'], 'colored rich run')
      assert.deepEqual(await ink('MergedInk'), [readable], 'merged anchor')
      const overflow = table.getByText(values[7], { exact: true })
      assert.ok(await overflow.count() >= 2, 'source and at least one overflow mirror must actually paint')
      assert.deepEqual(await ink(values[7]), [readable], 'overflow source and mirrors')
      const across = text => table.evaluate((host, label) => [...host.querySelectorAll('span')]
        .filter(node => !node.childElementCount && node.textContent === label)
        .map(node => ({ x: node.parentElement.getBoundingClientRect().x,
          color: getComputedStyle(node).color })).sort((a, b) => a.x - b.x)
        .map(node => node.color), text)
      // Three independently clipped spans draw the same source on each of the
      // actual destination fills. Do not inherit a blank cell's wrong ink.
      const automatic = await across(values[13])
      const mint = await across(values[14])
      const navy = await across(values[15])
      const orange = await across(values[16])
      assert.equal(automatic.length, 3, 'automatic ink must overflow across all three columns')
      assert.equal(new Set(automatic).size, 1, 'dark canvas and navy destination keep equal readable ink')
      assert.deepEqual(mint, theme === 'dark' ? [readable, black, readable] : [black, black, black], 'explicit black across mint')
      assert.deepEqual(navy, [readable, readable, readable], 'explicit black across navy')
      assert.deepEqual(orange, theme === 'dark' ? [readable, black, readable] : [black, black, black],
        'saturated orange requires actual contrast, not perceived brightness')
      if (theme === 'dark') assert.deepEqual(automatic, [readable, readable, readable], 'automatic source across navy')
      await page.evaluate(() => window.searchBook('SearchInk'))
      const hit = table.locator('[data-spreadsheet-search]').first()
      await hit.waitFor({ state: 'attached' })
      await settle(table)
      const highlight = await hit.evaluate(node => ({ style: node.style.backgroundColor,
        computed: getComputedStyle(node).backgroundColor, type: node.tagName, search: node.dataset.spreadsheetSearch,
        rect: [node.getBoundingClientRect().width, node.getBoundingClientRect().height] }))
      assert.ok(['rgb(255, 191, 71)', 'rgb(255, 241, 168)'].includes(highlight.computed),
        JSON.stringify({ theme, worker, highlight }))
      assert.deepEqual(await ink('SearchInk'), ['rgb(32, 33, 36)'], 'search highlight ink')
    }
    assert.deepEqual(errors, [])
    assert.equal(workers.includes('/sheet.worker.js'), worker)
    await page.close()
  }
  console.log(engine, browser.version(), 'spreadsheet preview ink: light/dark/light, main and genuine Worker, canvas/DOM/overflow/filled targets/merge/runs/conditional/data bars/search passed.')
} finally {
  await browser?.close()
  await new Promise(done => server.close(done))
}
