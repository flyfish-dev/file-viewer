import { createRequire } from 'node:module'
import { expect, it } from 'vitest'
import {
  createSpreadsheetParserContext,
  parseSpreadsheetSheet,
  parseSpreadsheetWorkbook,
} from '../packages/renderers/spreadsheet/src/spreadsheet/worker/sheetjs/parser'

const require = createRequire(new URL('../packages/renderers/spreadsheet/package.json', import.meta.url))
const { utils, write } = require('styled-exceljs')

it.each([
  [false, ['1900/2/28', '1900/2/29', '1900/2/29', '1900/3/1']],
  [true, ['1904/2/29', '1904/3/1', '1904/3/1', '1904/3/2']],
] as const)('keeps the original Excel day when localizing short dates (date1904=%s)', async (date1904, expected) => {
  const workbook = utils.book_new()
  workbook.Workbook = { WBProps: { date1904 } }
  const sheet = utils.aoa_to_sheet([[59, 60, 60.5, 61]])
  for (const address of ['A1', 'B1', 'C1', 'D1']) sheet[address].z = 'm/d/yy'
  utils.book_append_sheet(workbook, sheet, 'Dates')

  const context = createSpreadsheetParserContext()
  await parseSpreadsheetWorkbook(context, write(workbook, { type: 'array', bookType: 'xlsx' }), { locale: 'zh-CN' })
  const model = parseSpreadsheetSheet(context, { sheet: 0, pageSize: 1 })[0]?.payload?.sheetData
  expect(model.data[0]).toEqual(expected)
})
