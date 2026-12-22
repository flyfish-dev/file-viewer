import { SSF, type CellObject, type CellStyle } from 'styled-exceljs'

export interface SpreadsheetDisplayFormats {
  date1904: boolean
  locale?: string
}

/** Only the workbook's authored Chinese weekday patterns and the viewer's
 * Simplified Chinese built-in short-date format override SheetJS text. */
export function localizedCellText(cell: CellObject, options?: SpreadsheetDisplayFormats): string | undefined {
  const style = cell.s as CellStyle | undefined
  const code = typeof cell.z === 'string' ? cell.z : style?.numFmt || ''
  const weekday = /^\[\$-0?804\](aaa{1,2})(?:;@)?$/i.exec(code)
  const localizedDate = /^(?:zh$|zh-(?:cn|hans)(?:-|$))/i.test(options?.locale || '')
    && (style?.numFmtId === 14 || cell.z === 14)
    && code === 'm/d/yy'
  if (!weekday && !localizedDate) return
  const value = cell.v
  const date = value instanceof Date && Number.isFinite(value.getTime())
    ? { q: value.getUTCDay(), y: value.getUTCFullYear(), m: value.getUTCMonth() + 1, d: value.getUTCDate() }
    : typeof value === 'number' && Number.isFinite(value)
      ? SSF.parse_date_code(value, { date1904: options?.date1904 })
      : undefined
  if (!date) return
  if (weekday) {
    const day = '日一二三四五六'[date.q]
    return day ? (weekday[1].length === 4 ? '星期' : '') + day : undefined
  }
  return `${date.y}/${date.m}/${date.d}`
}
