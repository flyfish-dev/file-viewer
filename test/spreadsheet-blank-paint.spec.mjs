// Synthetic regressions for wide worksheets. No customer file is required.
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import {
  buildRows, createEmptyVirtualState, RowState,
} from '../packages/renderers/spreadsheet/src/spreadsheet/state.ts'
import { createTableConfig } from '../packages/renderers/spreadsheet/src/spreadsheet/view.ts'

function grid() {
  const state = createEmptyVirtualState(51)
  state.active = true
  state.totalRows = state.totalCols = 3
  state.rows = buildRows(3)
  for (const row of state.rows) row.__s = RowState.Loaded
  const index = { key: '__index', width: 40 }
  const first = { key: 'c0', width: 90 }
  const second = { key: 'c1', width: 75 }
  state.columns = [index, first, second]
  const options = { hostHeight: 250, sheetDefaults: state.defaults, virtualState: state, zoomScale: 1 }
  return { state, index, first, second, options, config: createTableConfig(options) }
}

describe('formatted blank cells', () => {
  it('skips only the empty inner layer; keeps the host, ink, border, data bar and active highlight', () => {
    const { state, first, config, options } = grid()
    const document = new JSDOM('').window.document
    function paint(value, style, active = config) {
      state.rows[0].c0 = value
      state.cellCache.set('0-1', style)
      const host = document.createElement('div')
      const draw = active.BODY_CELL_RENDER_METHOD({ row: state.rows[0], rowIndex: 0, colIndex: 1, column: first, value })
      expect(typeof draw).toBe('function')
      draw(host)
      return host
    }
    for (const value of [null, undefined, '']) expect(paint(value, { wrapText: true }).children).toHaveLength(0)
    for (const value of [0, false, ' ', '\u00a0', '0']) {
      expect(paint(value, { wrapText: true }).firstChild.textContent).toBe(String(value))
    }
    expect(paint('', { richText: [{ text: 'rich-only' }] }).textContent).toBe('rich-only')
    expect(paint('', { borderTop: { width: 1, style: 'solid', color: '#202020' } }).children).toHaveLength(1)
    expect(paint('', { dataBar: { color: '#4175b9', start: 0, end: 0.5 } })
      .querySelectorAll('[data-file-viewer-data-bar]')).toHaveLength(1)
    const highlighted = createTableConfig({ ...options, searchCell: () => 'active' })
    expect(paint('', {}, highlighted).children).toHaveLength(1)
    expect(highlighted.BODY_CELL_STYLE_METHOD({ row: state.rows[0], rowIndex: 0, colIndex: 1, column: first }).backgroundColor)
      .toBe('#ffbf47')
  })

  it('scans the visible columns once per header layout, not once per body cell', () => {
    const { state, first, second, index, config } = grid()
    let reads = 0
    const counted = columns => new Proxy(columns, { get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++
      return Reflect.get(target, key, receiver)
    } })
    const firstPaint = counted([index, first, second])
    const secondPaint = counted([index, second])
    const span = visibleLeafColumns => config.SPAN_METHOD({
      row: state.rows[0], rowIndex: 0, colIndex: 1, column: first, visibleLeafColumns, headIndex: 0,
    })
    span(firstPaint)
    const once = reads
    expect(once).toBeGreaterThan(0)
    span(firstPaint)
    expect(reads).toBe(once)
    span(secondPaint)
    expect(reads).toBeGreaterThan(once)
  })
})
