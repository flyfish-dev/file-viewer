import { set_cptable } from 'styled-exceljs'
import type { SpreadsheetTextSource } from './textEncoding.js'

let installed: Promise<void> | undefined

/**
 * Modern OOXML/ODS and Unicode text use the ordinary reader without a codepage
 * download. Raw BIFF's BOF distinguishes BIFF2–5 from Unicode BIFF8; OLE XLS
 * can contain either, so preload when the sheet stream is not directly visible.
 * DBF's language-driver byte is interpreted by the vendor, not guessed here.
 */
export const ensureLegacySpreadsheetCodepages = (data: ArrayBuffer, source: SpreadsheetTextSource) => {
  if (data.byteLength < 8) return
  const bytes = new Uint8Array(data, 0, Math.min(32, data.byteLength))
  const biff = bytes[0] === 9 && ([0, 2, 4].includes(bytes[1]) || (bytes[1] === 8 && bytes[5] < 6))
  const compound = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((b,i) => bytes[i] === b)
  const dbfType = /(?:^|[./-])(?:x-)?d(?:base|bf)(?:$|[?#])/i.test(source.fileType || '') || /\.dbf(?:$|[?#])/i.test(source.filename || '')
  const dbf = bytes.length >= 32 && [2, 3, 4, 0x30, 0x31, 0x32, 0x43, 0x63, 0x7b, 0x83, 0x8b, 0x8c, 0xcb, 0xf5, 0xfb].includes(bytes[0])
    && ((bytes[8] | bytes[9] << 8) >= 32 || bytes[0] === 2)
  if (!biff && !compound && !(dbf || (dbfType && bytes[0] !== 0x50))) return
  if (!installed) installed = import('styled-exceljs/dist/cpexcel').then(codec => { set_cptable(codec) }).catch(error => {
    installed = undefined
    throw error
  })
  return installed
}
