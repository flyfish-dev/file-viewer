import { localizedCellText } from '../packages/renderers/spreadsheet/src/spreadsheet/worker/sheetjs/displayFormats'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import {
  createSpreadsheetParserContext,
  parseSpreadsheetSheet,
  parseSpreadsheetWorkbook
} from '../packages/renderers/spreadsheet/src/spreadsheet/worker/sheetjs/parser'

const require = createRequire(new URL('../packages/renderers/spreadsheet/package.json', import.meta.url))
const { utils, write } = require('styled-exceljs')
const JSZip = require('jszip')

const workbook = async (useX14 = false) => {
  const book = utils.book_new()
  const sheet = utils.aoa_to_sheet([[1, 2, 46204, 46204, 0.3], [0, 0, 46205, 46207, 1], [0, 0, 0, 0, 0]])
  sheet.A1.z = '[$-804]aaa;@'
  sheet.B1.z = '[$-0804]aaaa;@'
  sheet.C1.z = 'm/d/yy'
  sheet.D1.z = 'yyyy-mm-dd'
  utils.book_append_sheet(book, sheet, 'Hidden lines')
  utils.book_append_sheet(book, utils.aoa_to_sheet([[1, 2]]), 'Default lines')
  const zip = await JSZip.loadAsync(write(book, { type: 'array', bookType: 'xlsx' }))
  const worksheetPath = 'xl/worksheets/sheet1.xml'
  const styles = (await zip.file('xl/styles.xml').async('text'))
    .replace(/<borders count="1">/, '<borders count="2">')
    .replace('</borders>', '<border><bottom style="hair"><color rgb="FF000000"/></bottom></border></borders>')
    .replace(/<xf\b[^>]*\bnumFmtId="14"[^>]*\/>/, (xf: string) =>
      xf.replace('borderId="0"', 'borderId="1"').replace(/\/>$/, ' applyBorder="1"/>'))
  zip.file('xl/styles.xml', styles.replace(/<dxfs[^>]*\/>|<dxfs[^>]*>[\s\S]*?<\/dxfs>|(?=<\/styleSheet>)/,
    '<dxfs count="3">' + ['FF007700', 'FFB7DEE8', 'FFD9D9D9'].map(rgb =>
      `<dxf><fill><patternFill patternType="solid"><bgColor rgb="${rgb}"/></patternFill></fill></dxf>`).join('') + '</dxfs>'))
  const xml = await zip.file(worksheetPath).async('text')
  const x14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main'
  const extensionLink = useX14
    ? `<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"><x14:id xmlns:x14="${x14}">{test-id}</x14:id></ext></extLst>`
    : ''
  const extension = useX14
    ? `<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"><x14:conditionalFormattings xmlns:x14="${x14}"><x14:conditionalFormatting>
       <x14:cfRule type="dataBar" id="{test-id}"><x14:dataBar minLength="0" maxLength="100" gradient="0">
       <x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/><x14:fillColor rgb="FFB6DEE8"/>
       </x14:dataBar></x14:cfRule></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>`
    : ''
  zip.file(worksheetPath, xml
    .replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, '<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>')
    .replace('</worksheet>', `<conditionalFormatting sqref="E1:E1048576">
      <cfRule type="dataBar" priority="6"><dataBar minLength="0" maxLength="100"><cfvo type="num" val="0"/><cfvo type="num" val="1"/><color rgb="FF4BACC6"/></dataBar>${extensionLink}</cfRule>
    </conditionalFormatting>
    <conditionalFormatting sqref="D2"><cfRule type="expression" dxfId="2" priority="1"><formula>WEEKDAY(D2,2)=6</formula></cfRule></conditionalFormatting>
    <conditionalFormatting sqref="C2:C3">
      <cfRule type="expression" dxfId="0" priority="2"><formula>AND(NOT(ISBLANK(#REF!)),C2&lt;=#REF!+1)</formula></cfRule>
      <cfRule type="expression" dxfId="1" priority="3"><formula>AND(NOT(ISBLANK(#REF!)),C2&gt;=46204)</formula></cfRule>
    </conditionalFormatting>${extension}</worksheet>`))
  return zip.generateAsync({ type: 'arraybuffer' })
}

describe('stored XLSX display fidelity', () => {
  it('retains authored locale formats and styles, sheet view grid settings, and bounded conditional formatting', async () => {
    const context = createSpreadsheetParserContext()
    await parseSpreadsheetWorkbook(context, await workbook(), { locale: 'zh-CN' })
    expect(context.sheets[0]?.showGridLines).toBe(false)
    expect(context.sheets[1]?.showGridLines).not.toBe(false)
    const model = parseSpreadsheetSheet(context, { sheet: 0, pageSize: 3 })[0]?.payload?.sheetData
    expect(model.data[0].slice(0, 4)).toEqual(['日', '星期一', '2026/7/1', '2026-07-01'])
    expect(model.cell['0-2'].style.borderBottomStyle).toBe('dotted')
    expect(model.cell['0-4'].dataBar).toEqual({ color: '#4BACC6', start: 0, end: 30, gradient: true })
    expect(model.cell['1-4'].dataBar.end).toBe(100)
    expect(model.cell['2-4']?.dataBar).toBeUndefined()
    expect(model.cell['1-3'].style.backgroundColor).toBe('#D9D9D9')
    expect(model.cell['1-2'].style.backgroundColor).toBe('#B7DEE8')
    expect(model.cell['2-2']?.style.backgroundColor).toBeUndefined()
  })

  it('honors solid x14 bar settings linked to the standard rule', async () => {
    const context = createSpreadsheetParserContext()
    await parseSpreadsheetWorkbook(context, await workbook(true))
    const model = parseSpreadsheetSheet(context, { sheet: 0, pageSize: 3 })[0]?.payload?.sheetData
    expect(model.cell['0-4'].dataBar).toEqual({ color: '#B6DEE8', start: 0, end: 30, gradient: false })
    expect(model.cell['1-4'].dataBar.end).toBe(100)
  })

  it('uses the 1904 serial epoch and preserves literal or custom formats', () => {
    const options = { date1904: true, locale: 'zh-CN' }
    expect(localizedCellText({ t: 'n', v: 0, z: '[$-804]aaa;@' }, options)).toBe('五')
    expect(localizedCellText({ t: 's', v: '$aaa', z: '[$-804]aaa;@' }, options)).toBeUndefined()
    expect(localizedCellText({ t: 'n', v: 0, z: 'm/d/yy', s: { numFmtId: 177 } }, options)).toBeUndefined()
  })

  it.each(['en-US', 'zh-Hant', 'zh-TW'])('does not force Chinese built-in date format for %s', async (locale) => {
    const context = createSpreadsheetParserContext()
    await parseSpreadsheetWorkbook(context, await workbook(), { locale })
    const model = parseSpreadsheetSheet(context, { sheet: 0, pageSize: 3 })[0]?.payload?.sheetData
    expect(model.data[0].slice(0, 4)).toEqual(['日', '星期一', '7/1/26', '2026-07-01'])
  })
})
