import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBlocks, normalizeRowEndOnlyTables } from '../dist/msdoc/parser.js'
import { paraPropsToState, tablePropsToState } from '../dist/msdoc/properties.js'
import { parseMsDoc, renderMsDoc } from '../dist/index.js'
import { flowingBodyDoc } from './fixtures/flowing-body.mjs'

function paragraph(text, terminator = '\r', inTable = false) {
  return {
    id: text,
    text,
    inlines: [],
    storyKind: 'main',
    terminator,
    paraState: { ...paraPropsToState([]), inTable, itap: inTable ? 1 : 0 },
    tableProps: [],
    tableState: tablePropsToState([])
  }
}
function row(declared) {
  const end = paragraph('', '\x07', true)
  end.paraState.tableRowEnd = true
  end.tableState.defTable = {
    cb: 0,
    numberOfColumns: 2,
    rgdxaCenter: [0, 2400, 12000],
    cells: [2400, 9600].map((wWidth) => ({ tcgrf: {}, wWidth, borders: {} }))
  }
  return [paragraph('a', '\x07', declared), paragraph('b', '\x07', declared), end]
}

test('explicit DOC cell marks keep the body between two matching tables outside the grid', () => {
  const body = paragraph('body')
  const preface = paragraph('first paragraph in cell', '\r', true)
  const paragraphs = [...row(true), body, preface, ...row(true)]
  normalizeRowEndOnlyTables(paragraphs)
  assert.equal(body.paraState.inTable, false)
  const blocks = buildBlocks(paragraphs)
  assert.deepEqual(
    blocks.map((b) => b.type),
    ['table', 'paragraph', 'table']
  )
  assert.deepEqual(
    blocks[2].rows[0].cells[0].paragraphs.map((p) => p.text),
    [preface.text, 'a']
  )
  const { html } = renderMsDoc({ blocks, assets: [], warnings: [], meta: {} })
  assert.ok(html.includes('width:min(100%, 800px)'))
  assert.match(html, /<colgroup><col style="width:20%"><col style="width:80%">/)
})

test('section starts use one main-story offset per top-level block, including multi-row tables', () => {
  const paras = [paragraph('intro'), ...row(true), ...row(true), paragraph('after'), paragraph('note')]
  paras.at(-1).storyKind = 'footnote'
  paras.forEach((p, i) => { p.cpStart = i * 10 })
  const starts = []
  const blocks = buildBlocks(paras, (index, cp) => starts.push([index, cp]))
  assert.deepEqual(starts, [[0, 0], [1, 10], [2, 70]])
  assert.equal(blocks[1].rows.length, 2)
})

test('row-end-only producers retain leading paragraphs on a shared grid', () => {
  const paragraphs = [...row(false), paragraph('continuation'), ...row(false)]
  normalizeRowEndOnlyTables(paragraphs)
  assert.equal(paragraphs[3].paraState.inTable, true)
  assert.equal(buildBlocks(paragraphs)[0].rows[1].cells[0].paragraphs.length, 2)
})

test('ordinary binary DOC exposes mixed paper sizes without generating fictitious drawing pages', () => {
  const bytes = flowingBodyDoc()
  const doc = parseMsDoc(bytes, { includePageGeometry: true })
  assert.equal(doc.textboxLayout, undefined)
  assert.equal(renderMsDoc(doc).layoutPages, undefined)
  assert.deepEqual(doc.pageSections.map(({ blockIndex, section }) =>
    [blockIndex, section.pageWidthTwips, section.pageHeightTwips]), [[0, 9000, 11400], [40, 11400, 9000]])
  // Each parse allocates new internal paragraph IDs. Compare the emitted content and styles.
  assert.equal(renderMsDoc(doc).html, renderMsDoc(parseMsDoc(bytes)).html)
})
