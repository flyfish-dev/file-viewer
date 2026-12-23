import JSZip from 'jszip'
import { readBoundedZipText } from './xmlBudget.js'
import { utils, type CellObject, type WorkBook } from 'styled-exceljs'
import { elementsByLocal, loadRelationships, loadXml, relationshipId } from './chartParser.js'
import { largestWorksheetPart, STYLE_COMPACTION_MIN } from '../../worksheetSize.js'

export const sharedBlankStyles = new WeakSet<object>()

interface Run { row: number; start: number; end: number; style: number }
interface Blanks { anchors: Map<number, { r: number; c: number }>; runs: Run[] }

/**
 * The reader resolves/deep-clones an XF on every cell. For dense styled blank
 * forms, parse one example of each local XF; leave every other cell at its real
 * address and restore that XF in the read-only preview model. Never touch the
 * source bytes, value/formula cells, metadata, drawings, row or column styles.
 */
export const prepareRepeatedBlankStyles = async (bytes: ArrayBuffer) => {
  const largest = largestWorksheetPart(bytes)
  // Avoid a second large allocation for exceptionally large worksheets.
  if (largest < STYLE_COMPACTION_MIN || largest > 32 * 1024 * 1024 || bytes.byteLength > 16 * 1024 * 1024) return
  const zip = await JSZip.loadAsync(bytes)
  const budget = { maxPartBytes: 32 * 1024 * 1024, remainingBytes: 48 * 1024 * 1024 }
  const partXml = (name: string) => loadXml(zip, name, budget)
  const [book, rels] = await Promise.all([partXml('xl/workbook.xml'), loadRelationships(zip, 'xl/workbook.xml', partXml)])
  if (!book?.documentElement) return
  const plans = new Map<string, Blanks>()
  for (const sheet of elementsByLocal(book.documentElement, 'sheet')) {
    const name = sheet.getAttribute('name'), rel = rels.find(entry => entry.id === relationshipId(sheet))
    if (!name || !rel?.type.endsWith('/worksheet')) continue
    const part = zip.file(rel.target)
    if (!part) continue
    const xml = await readBoundedZipText(part, budget)
    if (xml.length < STYLE_COMPACTION_MIN || xml.length > 32 * 1024 * 1024) continue
    // Fast path only for canonical, unprefixed OOXML. Ambiguous XML constructs
    // or array-formula spills can change the meaning of a seemingly empty cell.
    if (/<!|\bt\s*=\s*['"]array['"]/.test(xml)) continue
    const start = xml.indexOf('<sheetData>'), end = xml.indexOf('</sheetData>')
    if (start < 0 || end <= start || xml.indexOf('<sheetData>', start + 1) !== -1) continue
    const bodyStart = start + '<sheetData>'.length
    const body = xml.slice(bodyStart, end)
    if (/<(?:extLst|AlternateContent)\b|<(?!\/?(?:row|c|v|f|is|t|r|rPr|b|i|u|sz|rFont|color)(?:\s|\/?>))/.test(body)) continue
    const anchors: Blanks['anchors'] = new Map(), runs: Run[] = []
    let count = 0, previous = -1, ambiguous = false
    const compact = body.replace(/<c\b([^<>]*)>/g, (tag: string, attributes: string) => {
      // A duplicate coordinate could later be overwritten by a non-stub which
      // also reads as empty. Only optimize a strictly increasing address stream.
      const explicit = /\br="([A-Z]{1,3}[1-9][0-9]{0,6})"/.exec(attributes)
      if (!explicit || ambiguous) { ambiguous = true; return tag }
      const address = explicit[1], { r, c } = utils.decode_cell(address)
      const position = r * 16384 + c
      if (r >= 1048576 || c >= 16384 || position <= previous) { ambiguous = true; return tag }
      previous = position
      const stub = /^ r="[A-Z]{1,3}[1-9][0-9]{0,6}" s="([0-9]{1,5})"\s*\/$/.exec(attributes)
      if (!stub) return tag
      const style = Number(stub[1])
      if (!anchors.has(style)) { anchors.set(style, { r, c }); return tag }
      const last = runs[runs.length - 1]
      if (last && last.row === r && last.style === style && last.end === c) last.end++
      else runs.push({ row: r, start: c, end: c + 1, style })
      count++
      return '<c r="' + address + '"/>'
    })
    if (ambiguous || count < 8192) continue
    plans.set(name, { anchors, runs })
    // This second ZIP exists only in memory for the reader. Store the rewritten
    // XML directly; the untouched entries retain their compressed representations.
    zip.file(rel.target, xml.slice(0, bodyStart) + compact + xml.slice(end), { compression: 'STORE' })
  }
  if (!plans.size) return
  return {
    data: await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE', compressionOptions: { level: 1 } }),
    restore(book: WorkBook) {
      for (const [name, { anchors, runs }] of plans) {
        const cells = book.Sheets[name]?.['!data'] as CellObject[][] | undefined
        if (!cells) return false
        for (const run of runs) {
          const at = anchors.get(run.style)!, template = cells[at.r]?.[at.c]
          if (!template || template.t !== 'z' || !template.s) return false
          sharedBlankStyles.add(template.s)
          // cellStyles also enables cellNF in the reader. A styled blank can
          // have a distinct number-format string (z) and/or formatted text (w),
          // even if its value is absent. Property absence is significant too.
          const hasFormat = Object.prototype.hasOwnProperty.call(template, 'z')
          const hasText = Object.prototype.hasOwnProperty.call(template, 'w')
          for (let col = run.start; col < run.end; col++) {
            const cell = cells[run.row]?.[col]
            if (!cell || cell.t !== 'z') return false
            cell.s = template.s
            if (hasFormat) cell.z = template.z
            else delete cell.z
            if (hasText) cell.w = template.w
            else delete cell.w
          }
        }
      }
      return true
    }
  }
}
