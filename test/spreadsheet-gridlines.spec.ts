import { describe, expect, it } from 'vitest'
import { installSheetGridlines } from '../packages/renderers/spreadsheet/src/spreadsheet/gridlines'

function createTable() {
  const config = { BORDER: 'default' }
  const calls: string[] = []
  const cell = (type: string, colIndex: number, cellType = 'body') => ({
    type, colIndex, cellType,
    drawContainer() { calls.push(`container:${type}:${config.BORDER}`) },
    drawHorizontalBorder() { calls.push(`horizontal:${type}:${config.BORDER}`) },
  })
  const row = { cells: [cell('index', 0), cell('', 1), cell('index-selection', 2), cell('footer', 3, 'footer')] }
  const body = {
    renderRows: [row],
    draw() {
      for (const { cells } of this.renderRows) {
        cells.forEach(cell => cell.drawContainer())
        cells.forEach(cell => cell.drawHorizontalBorder())
      }
    }
  }
  return { table: { body, ctx: { config } }, config, row, calls }
}

describe('worksheet gridline visibility', () => {
  it('suppresses only the body grid, restores settings when switching sheets and preserves index/footer', () => {
    const { table, config, calls } = createTable()
    let showGridLines = false
    installSheetGridlines(table, () => showGridLines)
    table.body.draw()
    expect(calls).toEqual([
      'container:index:default', 'container::none', 'container:index-selection:default', 'container:footer:default',
      'horizontal:index:default', 'horizontal:index-selection:default', 'horizontal:footer:default',
    ])
    expect(config.BORDER).toBe('default')
    calls.length = 0
    showGridLines = true
    table.body.draw()
    expect(calls).toContain('container::default')
    expect(calls).toContain('horizontal::default')
    showGridLines = false
    calls.length = 0
    table.body.draw()
    expect(calls).toContain('container::none')
    expect(calls).not.toContain('horizontal::default')
  })

  it('does not leave a modified shared border configuration after a failed draw', () => {
    const { table, config, row } = createTable()
    row.cells[1]!.drawContainer = () => { throw new Error('drawing failed') }
    installSheetGridlines(table, () => false)
    expect(() => table.body.draw()).toThrow('drawing failed')
    expect(config.BORDER).toBe('default')
  })
})
