import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { createEmptyVirtualState, DEFAULT_SHEET_DEFAULTS, displayCellKey, RowState } from '../packages/renderers/spreadsheet/src/spreadsheet/state'
import { createTableConfig, createTextLayer, getDisplayColumns, normalizeCellStyle } from '../packages/renderers/spreadsheet/src/spreadsheet/view'

describe('spreadsheet data-bar render overlays', () => {
  it('paints a proportional bar behind text, respects search and clears old bars on recycled cells', () => {
    const dom = new JSDOM('<div id="cell"></div>')
    try {
      const cell = dom.window.document.querySelector<HTMLDivElement>('#cell')!
      const state = createEmptyVirtualState()
      state.totalCols = 1
      state.columns = [{ key: '__index', width: 68 }, { key: 'c0', width: 120 }]
      state.rows = [{ __k: 'r0', __s: RowState.Loaded, c0: '30%' }]
      let match: 'active' | undefined
      const config = createTableConfig({
        hostHeight: 400, sheetDefaults: DEFAULT_SHEET_DEFAULTS, virtualState: state,
        searchCell: () => match
      })
      const render = config.BODY_CELL_RENDER_METHOD as unknown as (params: unknown) => (element: HTMLDivElement) => void
      const params = { row: state.rows[0], rowIndex: 0, colIndex: 1, column: state.columns[1], value: '30%' }
      for (const end of [30, 100]) {
        const style = normalizeCellStyle({ style: {}, dataBar: { start: 0, end, color: '#00aa00', gradient: false } })
        expect(style).toBeDefined()
        state.cellCache.set('0-1', style!)
        render(params)(cell)
        const bar = cell.firstElementChild as HTMLElement
        expect(bar.getAttribute('aria-hidden')).toBe('true')
        expect(bar.style.right).toBe(`${100 - end}%`)
        expect(bar.style.pointerEvents).toBe('none')
        expect(cell.lastElementChild?.textContent).toBe('30%')
      }
      match = 'active'
      render(params)(cell)
      expect(cell.querySelector('[data-file-viewer-data-bar]')).toBeNull()
      match = undefined
      state.cellCache.set('0-1', { wrapText: true })
      render(params)(cell)
      expect(cell.textContent).toBe('30%')
      expect(cell.querySelector('[data-file-viewer-data-bar]')).toBeNull()
    } finally { dom.window.close() }
  })

  it('does not paint empty bars, out-of-bounds values or CSS resource values', () => {
    for (const dataBar of [
      { start: 0, end: 0, color: '#00aa00', gradient: false },
      { start: 0, end: 101, color: '#00aa00', gradient: false },
      { start: -1, end: 25, color: '#00aa00', gradient: false },
      { start: 0, end: 50, color: 'url(/tracking)', gradient: false },
    ]) {
      expect(normalizeCellStyle({ style: {}, dataBar })).toBeUndefined()
    }
  })
})

describe('spreadsheet mixed-font rich-text lines', () => {
  it('excludes a styled line-break run from line height while preserving text styles', () => {
    const dom = new JSDOM()
    try {
      const layer = createTextLayer(dom.window.document, '', {
        font: 'bold 26px sans-serif',
        wrapText: true,
        richText: [
          { text: 'Heading', bold: true },
          { text: '\r', fontSize: 32 },
          { text: '\nSub', fontSize: 13 },
          { text: 'title', fontSize: 14, italic: true },
          { text: '\n\nNotes', fontSize: 10 }
        ]
      }, 4)
      const lines = [...layer.querySelectorAll<HTMLElement>('[data-file-viewer-rich-text-line]')]
      expect(lines.map(line => line.textContent)).toEqual(['Heading', 'Subtitle', '\u00a0', 'Notes'])
      expect(lines.every(line => line.style.lineHeight === '0')).toBe(true)
      expect([...lines[1]!.children].map(run => (run as HTMLElement).style.fontSize)).toEqual(['13px', '14px'])
      expect((lines[1]!.lastElementChild as HTMLElement).style.fontStyle).toBe('italic')
    } finally { dom.window.close() }
  })

  it.each([1, 2])('renders both lines of a merged heading at %sx zoom', (zoom) => {
    const dom = new JSDOM('<div id="cell"></div>')
    try {
      const cell = dom.window.document.querySelector<HTMLDivElement>('#cell')!
      const state = createEmptyVirtualState()
      state.totalCols = 2
      state.columns = [{ key: '__index', width: 68 }, { key: 'c0', width: 100 }, { key: 'c1', width: 100 }]
      state.rows = [
        { __k: 'r0', __s: RowState.Loaded, c0: 'Heading\nSubtitle' },
        { __k: 'r1', __s: RowState.Loaded }
      ]
      const anchor = displayCellKey(0, 1)
      state.mergeStartMap.set(anchor, { row: 0, col: 1, rowspan: 2, colspan: 2 })
      for (const [row, col] of [[0, 2], [1, 1], [1, 2]] as const) {
        state.mergeCoveredMap.set(displayCellKey(row, col), anchor)
      }
      state.cellCache.set(anchor, {
        font: 'bold 26px sans-serif', horizontalAlign: 'center', verticalAlign: 'middle', wrapText: true,
        richText: [{ text: 'Heading', fontSize: 26 }, { text: '\n', fontSize: 32 }, { text: 'Subtitle', fontSize: 13 }]
      })
      const columns = getDisplayColumns(state.columns, zoom)
      const config = createTableConfig({
        hostHeight: 400, sheetDefaults: DEFAULT_SHEET_DEFAULTS, virtualState: state, zoomScale: zoom
      })
      const render = config.BODY_CELL_RENDER_METHOD as unknown as (params: unknown) => (element: HTMLDivElement) => void
      render({ row: state.rows[0], rowIndex: 0, colIndex: 1, column: columns[1],
        value: state.rows[0]?.c0, visibleLeafColumns: columns.slice(1), headIndex: 0 })(cell)
      const lines = [...cell.querySelectorAll<HTMLElement>('[data-file-viewer-rich-text-line]')]
      expect(lines.map(line => line.textContent)).toEqual(['Heading', 'Subtitle'])
      expect(lines.map(line => (line.firstElementChild as HTMLElement).style.fontSize))
        .toEqual([`${26 * zoom}px`, `${13 * zoom}px`])
    } finally { dom.window.close() }
  })

  it('preserves ordinary plain, one-line rich, and no-wrap text paths', () => {
    const dom = new JSDOM()
    try {
      const plain = createTextLayer(dom.window.document, 'plain\ntext', { wrapText: true }, 4)
      const oneLine = createTextLayer(dom.window.document, '', { wrapText: true, richText: [{ text: 'one line' }] }, 4)
      const nowrap = createTextLayer(dom.window.document, '', { richText: [{ text: 'A\nB' }] }, 4)
      expect([plain.textContent, oneLine.textContent, nowrap.textContent]).toEqual(['plain\ntext', 'one line', 'A\nB'])
      expect([plain, oneLine, nowrap].every(node => !node.querySelector('[data-file-viewer-rich-text-line]'))).toBe(true)
    } finally { dom.window.close() }
  })
})
