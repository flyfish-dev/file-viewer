import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { getConditionalCellMetadata, readConditionalFormatting } from '../packages/renderers/spreadsheet/src/spreadsheet/worker/sheetjs/conditionalFormatting'

const require = createRequire(new URL('../packages/renderers/spreadsheet/package.json', import.meta.url))
const JSZip = require('jszip')
const { utils, write } = require('styled-exceljs')

async function state(rules: string, rows = [[1, 1, 1]], sparseLength?: number) {
  const book = utils.book_new()
  const sheet = utils.aoa_to_sheet(rows, { dense: true })
  utils.book_append_sheet(book, sheet, 'Test')
  const zip = await JSZip.loadAsync(write(book, { type: 'array', bookType: 'xlsx' }))
  const path = 'xl/worksheets/sheet1.xml'
  zip.file(path, (await zip.file(path).async('text')).replace('</worksheet>', rules + '</worksheet>'))
  const styles = await zip.file('xl/styles.xml').async('text')
  zip.file('xl/styles.xml', styles.replace(/<dxfs[^>]*\/>|<dxfs[^>]*>[\s\S]*?<\/dxfs>|(?=<\/styleSheet>)/,
    '<dxfs count="2"><dxf><fill><patternFill patternType="darkGray"><fgColor rgb="FFAA1100"/></patternFill></fill></dxf>' +
    '<dxf><fill><patternFill><bgColor rgb="FF002200"/></patternFill></fill></dxf></dxfs>'))
  if (sparseLength) sheet['!data'].length = sparseLength
  await readConditionalFormatting(await zip.generateAsync({ type: 'arraybuffer' }), book)
  return (row: number, col: number) => getConditionalCellMetadata(sheet, row, col)
}

const rule = (range: string, children: string) => `<conditionalFormatting sqref="${range}">${children}</conditionalFormatting>`
const fill = (priority: number, dxfId = 1, formula = 'TRUE') =>
  `<cfRule type="expression" dxfId="${dxfId}" priority="${priority}"><formula>${formula}</formula></cfRule>`

describe('conditional-formatting resource limits and fallbacks', () => {
  it('stops the applicable priority chain for undecidable stopIfTrue without blocking other cells', async () => {
    const metadata = await state(
      rule('A1', '<cfRule type="expression" priority="1" stopIfTrue="1"><formula>UNSUPPORTED(A1)</formula></cfRule>') +
      rule('A1:B1', fill(2)) + rule('C1', fill(3, 0))
    )
    expect(metadata(0, 0)?.style?.backgroundColor).toBeUndefined()
    expect(metadata(0, 1)?.style?.backgroundColor).toBe('#002200')
    expect(metadata(0, 2)?.style?.backgroundColor).toBeUndefined()
  })

  it('skips overly complex overlapping rule stacks, independent of the request order', async () => {
    const metadata = await state(rule('A1', Array.from({ length: 33 }, (_, i) => fill(i + 1)).join('')) +
      rule('B2', fill(99)), [[1, 1], [1, 1]])
    expect(metadata(1, 1)?.style?.backgroundColor).toBe('#002200')
    expect(metadata(0, 0)?.style?.backgroundColor).toBeUndefined()
    expect(metadata(1, 1)?.style?.backgroundColor).toBe('#002200')
    expect(metadata(0, 0)?.style?.backgroundColor).toBeUndefined()
  })
  it('counts sparse row visits before accepting a data-bar range result', async () => {
    const bar = rule('A1:A1048576', '<cfRule type="dataBar" priority="1"><dataBar minLength="0" maxLength="100">' +
      '<cfvo type="min"/><cfvo type="max"/><color rgb="FF93D4E3"/></dataBar></cfRule>')
    const regular = await state(bar, [[0.3], [1]])
    const sparse = await state(bar, [[0.3], [1]], 1000000)
    expect(regular(1, 0)?.dataBar?.end).toBe(100)
    expect(sparse(1, 0)?.dataBar).toBeUndefined()
  })

  it('limits overlapping formula work instead of displaying a partial rule result', async () => {
    const longFormula = 'AND(' + Array(30).fill('TRUE').join(',') + ')'
    const metadata = await state(rule('A1', Array.from({ length: 4 }, (_, i) => fill(i + 1, 1, longFormula)).join('')))
    expect(metadata(0, 0)).toBeUndefined()
  })

})
