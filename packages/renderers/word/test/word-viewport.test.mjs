import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { findFileViewerViewStateProvider } from '@file-viewer/core'
import { clampWordScale, isPositiveFinite, readWordFitViewport } from '../dist/wordViewport.js'
import { mountWordDocument } from '../dist/wordDoc.js'
import { docSheet, rowGroups } from '../dist/wordDocPagination.js'

for (const value of [NaN, Infinity, -Infinity, 0, -1]) {
  test(`invalid positive dimension/scale: ${value}`, () => assert.equal(isPositiveFinite(value), false))
}
test('scale clamp retains fractions and bounds the final scale only', () => {
  for (const scale of [0.333333333333, 0.8812345, 1, 3]) assert.equal(clampWordScale(scale, 0.24, 3), scale)
  assert.equal(clampWordScale(0.01, 0.24, 3), 0.24)
  assert.equal(clampWordScale(12.5 * 0.24, 0.24, 3), 3)
})
function withTarget(fn) {
  const dom = new JSDOM('<div></div>', { pretendToBeVisual: true })
  const target = dom.window.document.querySelector('div')
  let width = 300, height = 600
  Object.defineProperties(target, { clientWidth: { get: () => width }, clientHeight: { get: () => height } })
  try { fn(target, (w, h) => { width = w; height = h }) } finally { dom.window.close() }
}
test('DOC breaks split paragraphs without cutting a table or nesting a page in a cell', () => withTarget(target => {
  const marker = '<span class="msdoc-page-break"></span>'
  const html = '<p class="msdoc-paragraph">alpha' + marker + 'beta</p>' +
    '<table><tbody><tr><td><p style="break-before:page">cell' + marker + 'body</p></td></tr></tbody></table>' +
    '<p class="msdoc-paragraph" style="break-before:page">tail</p>'
  const instance = mountWordDocument({ html, css: '' }, target)
  try {
    assert.equal(target.querySelector('td .msdoc-page'), null)
    assert.deepEqual([...target.querySelectorAll('.msdoc-stage > .msdoc-page')].map(e => e.textContent),
      ['alpha', 'betacellbody', 'tail'])
  } finally { instance.unmount() }
}))
test('explicit fractional dimensions are preserved', () => withTarget(target => {
  assert.deepEqual(readWordFitViewport(target, { viewportWidth: 250.5, viewportHeight: 500.25 }), { width: 250.5, height: 500.25 })
}))
test('omitted dimensions retain the legacy measurable-host fallback', () => withTarget(target => {
  assert.deepEqual(readWordFitViewport(target, {}), { width: 300, height: 600 })
}))
for (const dimension of ['viewportWidth', 'viewportHeight']) {
  test(`invalid explicit ${dimension} does not use host fallback`, () => withTarget(target => {
    for (const value of [0, -1, NaN, Infinity]) assert.equal(readWordFitViewport(target, { viewportWidth: 300, viewportHeight: 600, [dimension]: value }), null)
  }))
}
test('hidden host does not pass on requested dimensions alone', () => withTarget((target, resize) => {
  for (const [w, h] of [[0, 0], [0, 600], [300, 0]]) {
    resize(w, h)
    assert.equal(readWordFitViewport(target, { viewportWidth: 300, viewportHeight: 600 }), null)
  }
  resize(300, 600)
  assert.deepEqual(readWordFitViewport(target, { viewportWidth: 300, viewportHeight: 600 }), { width: 300, height: 600 })
}))

test('authored DOC pages preserve geometry, nested content, export and cleanup', () => {
  const dom = new JSDOM('<div id="target"></div>', { pretendToBeVisual: true })
  const target = dom.window.document.querySelector('#target')
  Object.defineProperty(target, 'clientWidth', { value: 1000 })
  let adapter
  try {
    const page = { width: 816, height: 1056, html: '<section class="msdoc-layout-page"><div class="msdoc-textbox"><p>Floating content</p></div><div>Main content</div></section>' }
    const instance = mountWordDocument({ html: page.html, css: '', layoutPages: [page] }, target, {
      registerExportAdapter: value => { adapter = value }
    })
    assert.equal(target.querySelectorAll('.msdoc-page').length, 1)
    assert.equal(target.querySelector('.msdoc-page').dataset.msdocPageWidth, '816')
    assert.equal(target.querySelector('.msdoc-root').style.padding, '0px')
    assert.equal(target.querySelector('.msdoc-root').style.width, '816px')
    assert.equal(target.querySelector('.msdoc-page').style.height, '1056px')
    assert.equal(target.textContent.split('Floating content').length - 1, 1)
    assert.match(adapter.printStyle(), /width:\s*816px!important/)
    assert.match(adapter.printStyle(), /min-height:1056px!important/)
    const clone = new JSDOM(adapter.toHtml()).window.document
    assert.equal(clone.querySelector('.msdoc-root').style.width, '816px')
    assert.equal(clone.querySelector('.msdoc-root').style.minHeight, '1056px')
    assert.equal(clone.querySelector('.msdoc-root').style.padding, '0px')
    assert.equal(clone.querySelectorAll('.msdoc-textbox').length, 1)
    clone.defaultView.close()
    instance.unmount()
    assert.equal(adapter, null)
    assert.equal(target.childNodes.length, 0)
  } finally { dom.window.close() }
})

test('binary Word page dimensions respect valid margins and bound corrupt sections', () => {
  const paper = { width: 794, height: 1123 }
  const section = {
    pageWidthTwips: 12000, pageHeightTwips: 9000,
    marginsTwips: { top: -900, bottom: 600, left: 1200, right: 450, gutter: 150 }
  }
  assert.deepEqual(docSheet(paper, section), { width: 800, height: 600, padding: '60px 30px 40px 90px' })
  for (const invalid of [{ status: 'invalid' }, { budgetExceeded: 'scannedBytes' }]) {
    assert.deepEqual(docSheet(paper, { ...section, ...invalid }), docSheet(paper))
  }
  section.marginsTwips.left = 65000
  assert.equal(docSheet(paper, section).padding, '60px 72px 40px 72px')
})

test('a cross-row merge cannot split through a second overlapping span or its nested grid', () => withTarget(target => {
  target.innerHTML = '<table><tbody><tr><td>start</td></tr><tr><td rowspan="2">A</td></tr>' +
    '<tr><td rowspan="0">B<table><tr><td>nested</td></tr></table></td></tr>' +
    '<tr><td>C</td></tr><tr><td>D</td></tr></tbody></table>'
  const rows = Array.from(target.firstElementChild.rows)
  assert.deepEqual(rowGroups(rows).map(group => group.length), [1, 4])
}))

test('measured DOC pages retain table columns, rows, anchors and mixed paper sizes in export', () => withTarget(target => {
  // JSDOM has no layout. Use the natural block and row sizes before any viewport transforms.
  const { HTMLElement } = target.ownerDocument.defaultView
  HTMLElement.prototype.getClientRects = () => [{}]
  HTMLElement.prototype.getBoundingClientRect = function () {
    return { width: Number.parseFloat(this.style.width) || 800, height: Number.parseFloat(this.style.height) || 0 }
  }
  const section = { pageWidthTwips: 12000, pageHeightTwips: 9000,
    marginsTwips: { top: 750, bottom: 750, left: 750, right: 750 } }
  const parsed = { blocks: [{}, {}, {}], pageSections: [
    { blockIndex: 0, section },
    { blockIndex: 2, section: { ...section, pageWidthTwips: 9000, pageHeightTwips: 12000 } }
  ] }
  const html = '<p class="msdoc-paragraph" style="height:80px">Intro</p>' +
    '<table class="msdoc-table" style="height:600px"><colgroup><col><col></colgroup><tbody>' +
    '<tr style="height:200px"><td>A</td></tr>' +
    '<tr style="height:200px"><td rowspan="2">B</td><td>C</td></tr>' +
    '<tr style="height:200px"><td>D</td></tr></tbody></table>' +
    '<p class="msdoc-paragraph">End</p>'
  const css = '.msdoc-paragraph{margin:0}'
  let adapter
  const instance = mountWordDocument({ html, css, parsed }, target, {
    registerExportAdapter: value => { adapter = value }
  }, true)
  try {
    const pages = [...target.querySelectorAll('.msdoc-stage > .msdoc-page')]
    assert.deepEqual(pages.map(p => p.textContent), ['IntroA', 'BCD', 'End'])
    assert.deepEqual(pages.map(p => p.dataset.pageNumber), ['1', '2', '3'])
    assert.deepEqual(pages.map(p => p.dataset.viewerAnchorId), ['msdoc-page-1', 'msdoc-page-2', 'msdoc-page-3'])
    assert.deepEqual(pages.map(p => p.dataset.msdocPageWidth), ['800', '800', '600'])
    assert.equal(target.querySelectorAll('colgroup').length, 2)
    assert.equal(target.querySelectorAll('tr').length, 3)
    assert.equal(target.querySelector('td .msdoc-page'), null)
    assert.equal(adapter.getPrintMaskPages().length, 3)
    assert.match(adapter.printStyle(), /800px\s+600px/)
    assert.match(adapter.printStyle(), /600px\s+800px/)
    assert.equal((adapter.toHtml().match(/data-viewer-print-page-index=/g) || []).length, 3)
  } finally { instance.unmount() }
  const manual = mountWordDocument({ html, css, parsed }, target)
  try {
    assert.equal(target.querySelectorAll('.msdoc-page').length, 1)
    assert.equal(target.querySelector('.msdoc-stage').textContent, 'IntroABCDEnd')
  } finally { manual.unmount() }
}))

test('DOC reports reading position, accepts one-based page requests and unregisters on unmount', async () => {
  const dom = new JSDOM('<div></div>', { pretendToBeVisual: true })
  const target = dom.window.document.querySelector('div')
  Object.defineProperties(target, {
    clientWidth: { value: 820 }, clientHeight: { value: 400 }, scrollHeight: { value: 3600 }
  })
  const page = text => ({ width: 700, height: 1120, html: '<p>' + text + '</p>' })
  const doc = { css: '', html: '', layoutPages: [page('A'), page('B'), page('C')] }
  const instance = mountWordDocument(doc, target)
  try {
    const sheets = [...target.querySelectorAll('.msdoc-page')]
    sheets.forEach((sheet, i) => {
      sheet.getBoundingClientRect = () => ({ top: 32 + 1150 * i - target.scrollTop, height: 1120 })
    })
    const provider = findFileViewerViewStateProvider(target)
    const events = []
    const stop = provider.subscribe(change => events.push(change))
    assert.equal(provider.getState().pageCount, 3)
    assert.equal(provider.getState().page, 1)
    assert.equal((await provider.applyState({ page: 3 }, { action: 'page-change' })).page, 3)
    assert.equal(target.scrollTop, 2332)
    assert.equal(events.at(-1).action, 'page-change')
    const count = events.length
    assert.equal((await provider.applyState({ page: 2 }, { notify: false })).page, 2)
    assert.equal(events.length, count)
    const saved = provider.getState()
    assert.equal((await provider.applyState({ page: -4 })).page, 1)
    assert.equal((await provider.applyState(saved)).page, 2)
    assert.equal((await provider.applyState({ page: 99 })).page, 3)
    assert.equal((await provider.applyState({ pageCount: 5, page: 4,
      scroll: { top: 2400, topRatio: 0.4 } })).page, 2)
    assert.equal(target.scrollTop, 1280)
    stop()
  } finally {
    instance.unmount()
    dom.window.close()
  }
  assert.equal(findFileViewerViewStateProvider(target), null)
})
