import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import {
  createEmptyVirtualState, DEFAULT_SHEET_DEFAULTS, displayCellKey, RowState
} from '../packages/renderers/spreadsheet/src/spreadsheet/state'
import { buildColumns, createTableConfig, getDisplayColumns } from '../packages/renderers/spreadsheet/src/spreadsheet/view'

interface FixtureOptions {
  columns?: number
  hiddenColumns?: number[]
  zeroWidthColumns?: number[]
  hiddenRows?: number[]
  frozenColumns?: number
  frozenRows?: number
  zoom?: number
  merge?: { row: number; col: number; rowspan: number; colspan: number }
}

const fixture = ({
  columns = 8, hiddenColumns = [], zeroWidthColumns = [], hiddenRows = [],
  frozenColumns = 0, frozenRows = 0, zoom = 1,
  merge = { row: 0, col: 2, rowspan: 1, colspan: 3 }
}: FixtureOptions = {}) => {
  const state = createEmptyVirtualState()
  const built = buildColumns({
    meta: { totalRows: 8, totalCols: columns }, defaults: DEFAULT_SHEET_DEFAULTS,
    structure: {
      freeze: { rows: frozenRows, columns: frozenColumns },
      columns: Array.from({ length: columns }, (_, index) => ({
        title: String(index + 1), hidden: hiddenColumns.includes(index + 1)
      })),
      colWidths: Array.from({ length: columns }, (_, index) => zeroWidthColumns.includes(index + 1) ? 0 : 100)
    }
  } as any)
  Object.assign(state, built, { totalRows: 8, totalCols: columns })
  state.freeze = { rows: frozenRows, columns: frozenColumns }
  state.rows = Array.from({ length: 8 }, (_, row) => ({
    __k: `row-${row}`, __s: RowState.Loaded, _height: hiddenRows.includes(row) ? 0.1 : 20 * zoom,
    ...Object.fromEntries(Array.from({ length: columns }, (_, col) => [`c${col}`, `R${row + 1}C${col + 1}`]))
  }))
  const anchor = displayCellKey(merge.row, merge.col)
  state.rows[merge.row][`c${merge.col - 1}`] = 'Merged heading'
  state.mergeStartMap.set(anchor, merge)
  for (let row = merge.row; row < merge.row + merge.rowspan; row++) {
    for (let col = merge.col; col < merge.col + merge.colspan; col++) {
      if (row !== merge.row || col !== merge.col) {
        state.mergeCoveredMap.set(displayCellKey(row, col), anchor)
        state.rows[row][`c${col - 1}`] = ''
      }
    }
  }
  const border = { color: '#123456', style: 'solid', width: 1 }
  state.cellCache.set(anchor, {
    backgroundColor: '#c0d0e0', color: '#123456', horizontalAlign: 'center',
    verticalAlign: 'middle', font: 'bold 16px serif', wrapText: true,
    borderTop: border, borderBottom: border, borderLeft: border, borderRight: border
  })
  const displayColumns = getDisplayColumns(state.columns, zoom)
  const leafColumns = displayColumns.filter(column => !column.hide)
  const config = createTableConfig({
    hostHeight: 500, sheetDefaults: DEFAULT_SHEET_DEFAULTS, virtualState: state,
    zoomScale: zoom, getFrozenRowCount: () => frozenRows,
    comments: [{
      row: merge.row, col: merge.col - 1, address: 'Anchor', kind: 'note', resolved: false,
      messages: [{ id: 'note', parentId: null, author: 'Author', text: 'Comment', createdAt: null }]
    }]
  }) as any
  const params = (row: number, sourceColumn: number, firstVisible = 1, headIndex = 0) => ({
    row: state.rows[row], rowIndex: row,
    colIndex: leafColumns.findIndex(column => column.key === `c${sourceColumn - 1}`),
    column: displayColumns[sourceColumn], value: state.rows[row][`c${sourceColumn - 1}`], headIndex,
    visibleLeafColumns: leafColumns.filter(column => column.fixed || Number(String(column.key).slice(1)) + 1 >= firstVisible)
  })
  return { state, config, params, leafColumns }
}

const renderCell = (f: ReturnType<typeof fixture>, params: ReturnType<ReturnType<typeof fixture>['params']>) => {
  const render = f.config.BODY_CELL_RENDER_METHOD(params)
  expect(render).toBeTypeOf('function')
  const dom = new JSDOM('<div id="cell"></div>')
  const cell = dom.window.document.querySelector<HTMLDivElement>('#cell')!
  render(cell)
  // Measure the element that paints the heading, not the clip around a projected merge.
  const headings = [...cell.querySelectorAll('span')].filter(layer =>
    layer.childElementCount === 0 && layer.textContent === 'Merged heading')
  expect(headings).toHaveLength(1)
  return { cell, text: headings[0]!, close: () => dom.window.close() }
}

describe('merged spreadsheet cells with hidden dimensions (#539)', () => {
  it('keeps the right-edge AB:AD merge within the leaf-header array when AC is hidden', () => {
    const f = fixture({ columns: 30, hiddenColumns: [29], merge: { row: 0, col: 28, rowspan: 1, colspan: 3 } })
    const params = f.params(0, 28, 27)
    const span = f.config.SPAN_METHOD(params)
    expect(span).toEqual({ rowspan: 1, colspan: 2 })
    expect(params.colIndex + span.colspan).toBe(f.leafColumns.length)
    expect(f.leafColumns.slice(params.colIndex, params.colIndex + span.colspan).map(column => column.key)).toEqual(['c27', 'c29'])
  })

  it.each([{ hiddenColumns: [3, 5] }, { zeroWidthColumns: [3, 5] }])(
    'does not extend a B:D merge over F when hidden columns are %j', options => {
      const f = fixture(options)
      const params = f.params(0, 2)
      const span = f.config.SPAN_METHOD(params)
      expect(span).toEqual({ rowspan: 1, colspan: 2 })
      expect(f.leafColumns.slice(params.colIndex, params.colIndex + span.colspan).map(column => column.key)).toEqual(['c1', 'c3'])
      expect(f.config.SPAN_METHOD(f.params(0, 4))).toEqual({ rowspan: 0, colspan: 0 })
      expect(f.config.SPAN_METHOD(f.params(0, 6))).toBeUndefined()
    }
  )

  it('projects a hidden anchor onto the first visible covered column with its text, style and comment', () => {
    const f = fixture({ hiddenColumns: [5], merge: { row: 2, col: 5, rowspan: 1, colspan: 3 } })
    const params = f.params(2, 6)
    const before = JSON.stringify(f.state.rows)
    expect(f.config.SPAN_METHOD(params)).toEqual({ rowspan: 1, colspan: 2 })
    expect(f.config.SPAN_METHOD(f.params(2, 7))).toEqual({ rowspan: 0, colspan: 0 })
    expect(f.config.BODY_CELL_STYLE_METHOD(params)).toMatchObject({ backgroundColor: '#c0d0e0', color: '#123456' })
    const rendered = renderCell(f, params)
    try {
      expect(rendered.text.textContent).toBe('Merged heading')
      expect(rendered.text.style.width).toBe('200px')
      expect(rendered.text.style.left).toBe('0px')
      expect(rendered.cell.querySelector('.excel-comment-indicator')).not.toBeNull()
      expect(f.config.BODY_CELL_FORMATTER_METHOD(params)).toBe('')
      expect(JSON.stringify(f.state.rows)).toBe(before)
    } finally { rendered.close() }
  })

  it('preserves the physical left border when only hidden columns precede the representative', () => {
    const f = fixture({ hiddenColumns: [2, 3] })
    const params = f.params(0, 4)
    expect(f.config.SPAN_METHOD(params)).toEqual({ rowspan: 1, colspan: 1 })
    const rendered = renderCell(f, params)
    try {
      const borders = [...rendered.cell.children].map(element => (element as HTMLElement).style)
      expect(borders.some(style => style.borderLeft && style.left === '-0.5px')).toBe(true)
    } finally { rendered.close() }
  })

  it('counts only visible columns after horizontal projection and retains the original text offset at zoom', () => {
    const f = fixture({ hiddenColumns: [3, 5], zoom: 1.5, merge: { row: 0, col: 2, rowspan: 1, colspan: 6 } })
    const params = f.params(0, 4, 4)
    expect(f.config.SPAN_METHOD(params)).toEqual({ rowspan: 1, colspan: 3 })
    expect(f.config.SPAN_METHOD(f.params(0, 6, 4))).toEqual({ rowspan: 0, colspan: 0 })
    const rendered = renderCell(f, params)
    try {
      expect(rendered.text.style.width).toBe('600px')
      expect(rendered.text.style.left).toBe('-150px')
      const borders = [...rendered.cell.children].map(element => (element as HTMLElement).style)
      expect(borders.some(style => style.borderLeft && style.left)).toBe(false)
    } finally { rendered.close() }
  })

  it('splits a merge at frozen columns using each pane\'s visible column count', () => {
    const f = fixture({ hiddenColumns: [3, 5], frozenColumns: 3, merge: { row: 0, col: 2, rowspan: 1, colspan: 6 } })
    expect(f.config.SPAN_METHOD(f.params(0, 2, 4))).toEqual({ rowspan: 1, colspan: 1 })
    expect(f.config.SPAN_METHOD(f.params(0, 4, 4))).toEqual({ rowspan: 1, colspan: 3 })
    expect(f.config.SPAN_METHOD(f.params(0, 6, 4))).toEqual({ rowspan: 0, colspan: 0 })
  })

  it('retains the comment when every covered frozen column is hidden', () => {
    const f = fixture({ hiddenColumns: [2, 3], frozenColumns: 3, merge: { row: 0, col: 2, rowspan: 1, colspan: 5 } })
    const params = f.params(0, 4, 4)
    expect(f.config.SPAN_METHOD(params)).toEqual({ rowspan: 1, colspan: 3 })
    const rendered = renderCell(f, params)
    try {
      expect(rendered.text.textContent).toBe('Merged heading')
      expect(rendered.cell.querySelector('.excel-comment-indicator')).not.toBeNull()
    } finally { rendered.close() }
  })

  it('retains the comment when every covered frozen row is hidden', () => {
    const f = fixture({ hiddenRows: [0, 1], frozenRows: 2, merge: { row: 0, col: 2, rowspan: 4, colspan: 3 } })
    const params = f.params(2, 2, 1, 2)
    expect(f.config.SPAN_METHOD(params)).toEqual({ rowspan: 2, colspan: 3 })
    const rendered = renderCell(f, params)
    try {
      expect(rendered.text.textContent).toBe('Merged heading')
      expect(rendered.cell.querySelector('.excel-comment-indicator')).not.toBeNull()
    } finally { rendered.close() }
  })

  it.each([
    { frozenColumns: 3, frozenRows: 0, row: 0, col: 4 },
    { frozenColumns: 0, frozenRows: 2, row: 2, col: 2 }
  ])('keeps only one comment when a visible frozen representative exists: %j', ({ frozenColumns, frozenRows, row, col }) => {
    const f = fixture({ frozenColumns, frozenRows, merge: { row: 0, col: 2, rowspan: 4, colspan: 4 } })
    const params = f.params(row, col, col, row)
    f.config.SPAN_METHOD(params)
    const rendered = renderCell(f, params)
    try {
      expect(rendered.cell.querySelector('.excel-comment-indicator')).toBeNull()
    } finally { rendered.close() }
  })

  it('retains row indices across an interior hidden row while collapsing hidden columns', () => {
    const f = fixture({ hiddenColumns: [3], hiddenRows: [2], merge: { row: 1, col: 2, rowspan: 3, colspan: 3 } })
    expect(f.config.SPAN_METHOD(f.params(1, 2))).toEqual({ rowspan: 3, colspan: 2 })
    expect(f.config.SPAN_METHOD(f.params(2, 2))).toEqual({ rowspan: 0, colspan: 0 })
    expect(f.config.SPAN_METHOD(f.params(3, 4))).toEqual({ rowspan: 0, colspan: 0 })
  })

  it('finds one representative when both the anchor row and column are hidden', () => {
    const f = fixture({ hiddenColumns: [2], hiddenRows: [1], merge: { row: 1, col: 2, rowspan: 3, colspan: 3 } })
    const params = f.params(2, 3, 1, 1)
    expect(f.config.SPAN_METHOD(params)).toEqual({ rowspan: 2, colspan: 2 })
    expect(f.config.SPAN_METHOD(f.params(2, 4, 1, 1))).toEqual({ rowspan: 0, colspan: 0 })
    expect(f.config.SPAN_METHOD(f.params(3, 3, 1, 1))).toEqual({ rowspan: 0, colspan: 0 })
    const rendered = renderCell(f, params)
    try {
      expect(rendered.text.textContent).toBe('Merged heading')
      expect(Number.parseFloat(rendered.text.style.top)).toBeCloseTo(-0.1)
      expect(Number.parseFloat(rendered.text.style.height)).toBeCloseTo(40.1)
    } finally { rendered.close() }
  })

  it.each([
    { hiddenRows: [0], frozenRows: 0, row: 1, edge: 'top' },
    { hiddenRows: [2, 3], frozenRows: 2, row: 0, edge: 'bottom' }
  ] as const)('keeps the physical $edge border when the omitted rows are hidden', ({ hiddenRows, frozenRows, row, edge }) => {
    const f = fixture({ hiddenRows: [...hiddenRows], frozenRows, merge: { row: 0, col: 2, rowspan: 4, colspan: 3 } })
    const params = f.params(row, 2)
    f.config.SPAN_METHOD(params)
    const rendered = renderCell(f, params)
    try {
      const borders = [...rendered.cell.children].map(element => (element as HTMLElement).style)
      expect(borders.some(style => style.borderTop && style[edge] === '-0.5px')).toBe(true)
    } finally { rendered.close() }
  })

  it('does not project a fully hidden merge into an unrelated visible cell', () => {
    const f = fixture({ hiddenColumns: [2, 3, 4] })
    expect(f.config.SPAN_METHOD(f.params(0, 1))).toBeUndefined()
    expect(f.config.SPAN_METHOD(f.params(0, 5))).toBeUndefined()
    expect(f.config.BODY_CELL_FORMATTER_METHOD(f.params(0, 5))).toBe('R1C5')
  })
})
