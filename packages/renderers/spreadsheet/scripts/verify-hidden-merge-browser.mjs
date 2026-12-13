import assert from 'node:assert/strict'
import { readFile, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'
import JSZip from 'jszip'
import { chromium } from 'playwright'
import { utils, write } from 'styled-exceljs'

const packageDir = resolve(import.meta.dirname, '..')
const names = [
  'MiddleAcrossHidden',
  'HiddenAnchor',
  'AllHidden',
  'LastAcrossHidden',
  'ScrollHeader',
  'NextCell'
]

const workbook = utils.book_new()
const cells = Array.from({ length: 25 }, (_, r) =>
  Array.from({ length: 30 }, (_, c) => r === 8 ? `R${r}C${c}` : null))
const sheets = [
  { name: 'Hidden', hidden: [2, 4, 8, 9, 28], merges: [
    ['B1:D1', names[0]], ['E3:G3', names[1]], ['I5:J5', names[2]], ['AB7:AD7', names[3]]
  ], extra: [['F1', names[5]]] },
  { name: 'Scroll', hidden: [], merges: [['B1:AB1', names[4]]], extra: [] },
  { name: 'Frozen', hidden: [1, 4], merges: [['B1:F1', names[1]]], extra: [], freeze: true }
]
for (const { name, hidden, merges, extra } of sheets) {
  const worksheet = utils.aoa_to_sheet(cells)
  worksheet['!cols'] = Array.from({ length: 30 }, (_, c) => ({ wpx: 95, hidden: hidden.includes(c) }))
  worksheet['!merges'] = merges.map(([range]) => utils.decode_range(range))
  for (const [address, value] of [...merges.map(([range, value]) => [range.split(':')[0], value]), ...extra]) {
    worksheet[address] = { t: 's', v: value }
  }
  utils.book_append_sheet(workbook, worksheet, name)
}
const zip = await JSZip.loadAsync(write(workbook, { type: 'array', bookType: 'xlsx' }))
const firstSheet = await zip.file('xl/worksheets/sheet1.xml').async('string')
assert.match(firstSheet, /<col[^>]*min="3"[^>]*hidden="(?:true|1)"/)
assert.match(firstSheet, /<mergeCell ref="AB7:AD7"/)
const freezePart = 'xl/worksheets/sheet3.xml'
const freezeXML = await zip.file(freezePart).async('string')
assert.match(freezeXML, /<sheetViews>[\s\S]*?<\/sheetViews>/)
zip.file(freezePart, freezeXML.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/,
  '<sheetViews><sheetView workbookViewId="0"><pane xSplit="3" ySplit="1" topLeftCell="D2" state="frozen"/></sheetView></sheetViews>'))
const fixture = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })

// Read actual canvas-cell geometry; the observer does not replace the parser,
// e-virt-table, the DOM overlays, or any renderer callback.
const consumerDir = process.env.SPREADSHEET_CONSUMER_ROOT
  ? resolve(process.env.SPREADSHEET_CONSUMER_ROOT)
  : packageDir
const require = createRequire(join(consumerDir, 'package.json'))
const rendererEntry = consumerDir === packageDir
  ? join(packageDir, 'dist/index.js')
  : await realpath(require.resolve('@file-viewer/renderer-spreadsheet'))
const engineSource = join(dirname(rendererEntry), 'spreadsheet.js')
const bundle = await build({
  stdin: { contents: `
import { renderFileViewerSpreadsheet } from ${JSON.stringify(rendererEntry)};
import { findFileViewerViewStateProvider } from '@file-viewer/core';
const query = new URLSearchParams(location.search);
const bytes = await (await fetch(query.has('original') ? '/historical.xlsx' : '/merges.xlsx')).arrayBuffer();
const worker = query.get('worker') === 'true';
const fillViewport = query.get('fill') === 'true';
window.viewer = await renderFileViewerSpreadsheet(bytes, document.querySelector('#app'), 'xlsx', {
  filename: 'merges.xlsx', options: { fit: 'none', spreadsheet: { fillViewport, worker, workerUrl: '/sheet.worker.js' } }
});
window.provider = findFileViewerViewStateProvider(window.viewer.$el);
window.readCell = (rowIndex, key) => {
  const t = window.getMergeTable();
  const cell = t.ctx.body.renderRows.find(row => row.rowIndex === rowIndex)?.cells.find(item => item.key === key);
  if (!cell) return null;
  const headers = t.ctx.header.leafCellHeaders;
  return { span: cell.colspan, width: cell.visibleWidth, value: cell.getValue(),
    x: cell.drawX, headerWidth: headers[cell.colIndex]?.width, fixed: cell.fixed };
};
window.headerWidths = keys => {
  const headers = window.getMergeTable().ctx.header.leafCellHeaders;
  return keys.map(key => headers.find(h => h.key === key)?.width ?? 0);
};
window.move = (sheetId, column) => window.provider.applyState({
  spreadsheet: { range: { sheetId, startRow: 0, endRow: 0, startCol: column, endCol: column } }
});
`, resolveDir: consumerDir },
  bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', logLevel: 'warning',
  plugins: [{
    name: 'observe-real-merge-cells',
    setup(builder) {
      builder.onLoad({ filter: /\/dist\/spreadsheet\.js$/ }, async ({ path }) => {
        if (path !== engineSource) return
        const text = await readFile(path, 'utf8')
        const marker = '    emitParseWorkbook();\n    return {'
        assert.equal(text.split(marker).length, 2, 'test observer must remain unique')
        return { contents: text.replace(marker, `    globalThis.getMergeTable = () => table;\n${marker}`), loader: 'js' }
      })
    }
  }]
})
const assets = new Map([
  ['/', ['text/html', '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body,#app{height:100%;margin:0}</style><div id="app"></div><script type="module" src="/main.js"></script>']],
  ['/main.js', ['text/javascript', bundle.outputFiles[0].contents]],
  ['/sheet.worker.js', ['text/javascript', await readFile(join(dirname(rendererEntry), 'worker/sheet.worker.js'))]],
  ['/merges.xlsx', ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fixture]]
])
const original = process.env.SPREADSHEET_480_SAMPLE
if (original) {
  assets.set('/historical.xlsx', ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', await readFile(original)])
}
const server = createServer((request, response) => {
  const asset = assets.get(new URL(request.url, 'http://127.0.0.1').pathname)
  if (!asset) return response.writeHead(404).end()
  response.writeHead(200, { 'Content-Type': asset[0] }).end(asset[1])
})

let browser
try {
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
  const origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined })
  for (const worker of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 850, height: 560 } })
    const errors = [], workers = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    page.on('response', response => {
      if (response.url() === `${origin}/sheet.worker.js`) workers.push(response.status())
    })
    await page.goto(`${origin}/?worker=${worker}&fill=${worker}`)
    await page.waitForFunction(() => !!window.provider)
    const readCell = (r, c) => page.evaluate(([r, c]) => window.readCell(r, `c${c}`), [r, c])
    const widths = columns => page.evaluate(cols => window.headerWidths(cols.map(c => `c${c}`)), columns)
    const overlay = page.locator('.e-virt-table-overlayer-body')
    const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const checkOverlay = async (label, r, c, visible) => {
      await page.waitForFunction(([row, col]) => window.readCell(row, `c${col}`) !== null, [r, c])
      const cell = await readCell(r, c)
      const expected = (await widths(visible)).reduce((sum, w) => sum + w, 0)
      assert.ok(expected > 0, label)
      assert.equal(cell.span, visible.length, label)
      assert.equal(cell.width, expected, label)
      await page.waitForFunction(({ label, expected }) => [...document.querySelectorAll('.e-virt-table-overlayer-body span')].some(
        el => el.textContent === label && el.isConnected &&
          Math.abs(el.parentElement.getBoundingClientRect().width - expected) <= 1
      ), { label, expected })
    }
    const initial = await page.evaluate(() => window.provider.applyState({ scale: 1 }))
    assert.equal(initial.spreadsheet.status, 'idle')
    assert.equal(initial.scale, 1)
    assert.ok(initial.scroll.width > initial.scroll.clientWidth, 'first scale restore waits for actual sheet bounds')
    await checkOverlay(names[0], 0, 1, [1, 3])
    assert.equal((await readCell(0, 5)).value, names[5])
    assert.equal((await readCell(0, 3)).span, 0)
    await checkOverlay(names[1], 2, 5, [5, 6])
    assert.equal(await readCell(2, 4), null, 'hidden anchor is not a physical header')
    assert.equal(await overlay.getByText(names[2], { exact: true }).count(), 0)
    assert.deepEqual(await widths([8, 9]), [0, 0], 'a fully hidden merge has no physical columns')

    // The deployed Demo originally also failed when its auto-fit made the
    // final header visible without scrolling. Assert that geometry at 28%.
    await page.evaluate(() => window.provider.applyState({ scale: 0.28 }))
    await checkOverlay(names[3], 6, 27, [27, 29])
    await page.evaluate(() => window.provider.applyState({ scale: 1 }))

    const state = await page.evaluate(() => window.move(0, 29))
    assert.equal(state.spreadsheet.status, 'applied')
    assert.ok(state.scroll.left > 1000, 'scrolled near the final header')
    await checkOverlay(names[3], 6, 27, [27, 29])

    // A layout refresh can replace the table's queued draw without changing
    // the navigation request. Its result must report the committed scroll.
    const returned = await page.evaluate(async () => {
      const navigation = window.move(0, 1)
      queueMicrotask(() => requestAnimationFrame(() => window.getMergeTable().draw()))
      const result = await navigation
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return { status: result.spreadsheet.status, left: result.scroll.left, actual: window.provider.getState().scroll.left }
    })
    assert.equal(returned.status, 'applied')
    assert.equal(returned.actual, 0, 'scrolled back to the first visible header')
    assert.equal(returned.left, returned.actual, 'range result includes the committed scroll after a replacement draw')
    await checkOverlay(names[0], 0, 1, [1, 3])
    // A selection-only redraw normally skips the overlay entirely, even
    // when a range request for the current column is waiting to settle.
    const repeated = await page.evaluate(async () => {
      const result = window.move(0, 1)
      let status = 'stalled'
      result.then(state => { status = state.spreadsheet.status })
      await Promise.resolve()
      for (let frame = 0; frame < 8 && status === 'stalled'; frame++) {
        await new Promise(resolve => requestAnimationFrame(resolve))
        window.getMergeTable().ctx.emit('drawView')
      }
      return status
    })
    assert.equal(repeated, 'applied', 'a selection redraw cannot orphan navigation')
    await page.getByRole('button', { name: 'Scroll', exact: true }).click()
    await page.evaluate(() => window.move(1, 16))
    await paint()
    const offsetText = overlay.getByText(names[4], { exact: true })
    await offsetText.waitFor({ state: 'attached' })
    const offset = await offsetText.evaluate(e => Number.parseFloat(e.style.left))
    assert.ok(offset < 0, '#480-style control: preserve text layout offset when nonhidden anchor scrolls away')
    assert.equal(await readCell(0, 1), null, '#480-style control: source cell left the render window')

    await page.getByRole('button', { name: 'Frozen', exact: true }).click()
    await page.evaluate(() => window.move(2, 3))
    await paint()
    const fixedRepresentative = await readCell(0, 2)
    assert.equal(fixedRepresentative.fixed, 'left')
    assert.equal(fixedRepresentative.span, 1, 'hidden anchor before the frozen split')
    const scrollingRepresentative = await readCell(0, 3)
    assert.equal(scrollingRepresentative.span, 2, 'a hidden column within the scrolling pane does not extend the merge')
    assert.equal(scrollingRepresentative.width, (await widths([3, 5])).reduce((a, b) => a + b, 0))
    assert.ok(await overlay.getByText(names[1], { exact: true }).count(), 'frozen merge keeps the source value')

    assert.deepEqual(errors, [], `worker=${worker}`)
    assert.deepEqual(workers, worker ? [200] : [], 'real Worker requested only in the Worker case')
    await page.close()
    console.log(`[spreadsheet #539] browser merged geometry and anchors passed (worker=${worker})`)
  }
  if (original) {
    const page = await browser.newPage({ viewport: { width: 850, height: 560 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${origin}/?original=1&fill=false&worker=true`)
    await page.waitForFunction(() => !!window.provider)
    await page.evaluate(() => window.provider.applyState({ scale: 1 }))
    await page.waitForFunction(() => !!window.readCell(0, 'c0')?.value)
    const title = await page.evaluate(() => window.readCell(0, 'c0').value)
    const shifted = await page.evaluate(() => window.move(0, 8))
    assert.equal(shifted.spreadsheet.status, 'applied')
    assert.ok(shifted.scroll.left > 100)
    await page.waitForFunction(value => {
      if (window.readCell(0, 'c0') !== null) return false
      return [...document.querySelectorAll('.e-virt-table-overlayer-body span')].some(el => {
        if (el.textContent !== String(value) || !(Number.parseFloat(el.style.left) < 0)) return false
        const textRange = document.createRange()
        textRange.selectNodeContents(el)
        const rect = textRange.getBoundingClientRect()
        const cell = el.parentElement.getBoundingClientRect()
        const pane = el.closest('.e-virt-table-overlayer-body').getBoundingClientRect()
        return rect.width > 0 && rect.right > Math.max(cell.left, pane.left) &&
          rect.left < Math.min(cell.right, pane.right)
      })
    }, title)
    assert.deepEqual(errors, [])
    await page.close()
    console.log('[spreadsheet #480] original workbook keeps its merged header visible after horizontal scrolling')
  }
} finally {
  await browser?.close()
  await new Promise(resolveClose => server.close(resolveClose))
}
