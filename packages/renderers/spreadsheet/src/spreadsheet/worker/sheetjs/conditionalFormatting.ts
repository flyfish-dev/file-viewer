import { DOMParser, type Element as XmlElement } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { utils, type CellObject, type Range, type WorkBook, type WorkSheet } from 'styled-exceljs'
import type { SheetCellMetadata, SheetDataBar } from '../type.js'
import { childElements, loadRelationships, localName, relationshipId } from './chartParser.js'
import { getTintColor } from './color.js'
import {
  compareConditionalValues, compileConditionalFormula, consumeConditionalText, evaluateConditionalFormula,
  formulaBlank, formulaError, formulaUnknown, type FormulaSheet,
} from './conditionalFormula.js'
import { createConditionalDomBudget, exactNumericDateSerial, prepareConditionalXml, type ConditionalDomBudget, type ConditionalDateValues } from './conditionalXml.js'
import { readBoundedZipText, type XmlReadBudget } from './xmlBudget.js'

const x14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main'
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const strict = 'http://purl.oclc.org/ooxml/spreadsheetml/main'
const isMain = (node?: XmlElement) => node?.namespaceURI === main || node?.namespaceURI === strict
const childList = (node: XmlElement | undefined, name: string) =>
  childElements(node).filter(element => localName(element) === name)
const child = (node: XmlElement | undefined, name: string) => childList(node, name)[0]
const attribute = (node: XmlElement | undefined, name: string, fallback = '') =>
  node?.getAttribute(name) || fallback
const text = (node?: XmlElement) => node?.textContent?.trim() || ''
const xmlFalse = /^(?:0|false)$/
const rangePattern = /^\$?[A-Z]{1,3}\$?[1-9]\d{0,6}(?::\$?[A-Z]{1,3}\$?[1-9]\d{0,6})?$/i
type Spill = { box: Range; approximate: boolean }
function ranges(value: string) {
  const exact: Range[] = []
  const origin = { r: Infinity, c: Infinity }
  let spill: Spill | undefined
  // Preserve the first 64 boxes and summarize any overflow with constant extra
  // storage, not an unbounded list and not a sheet-wide formatting shutdown.
  for (const [address] of value.matchAll(/\S+/g)) {
    if (!rangePattern.test(address)) return
    const range = utils.decode_range(address.replace(/\$/g, '').toUpperCase())
    const { s, e } = range
    if (s.r > e.r || s.c > e.c || e.r >= 1048576 || e.c >= 16384) return
    origin.r = Math.min(origin.r, s.r)
    origin.c = Math.min(origin.c, s.c)
    if (exact.length < 64) exact.push(range)
    else if (!spill) spill = { box: range, approximate: false }
    else {
      const box = spill.box
      box.s.r = Math.min(box.s.r, s.r); box.s.c = Math.min(box.s.c, s.c)
      box.e.r = Math.max(box.e.r, e.r); box.e.c = Math.max(box.e.c, e.c)
      spill.approximate = true
    }
  }
  return exact.length ? { ranges: exact, origin, spill } : undefined
}

type CellStyle = SheetCellMetadata['style']
// A present property with an undefined value means the format owns this
// channel, but we cannot draw it. Never let it overwrite the native style.
const channels = { backgroundColor: 1, color: 2, fontWeight: 4, fontStyle: 8 } as const
type Channel = keyof typeof channels
type Format = Partial<Record<Channel, string | undefined>>
const unknownFormat: Format = { backgroundColor: undefined, color: undefined, fontWeight: undefined, fontStyle: undefined }
type Rule = { ranges: Range[]; origin: Range['s']; spill?: Spill; stop: boolean; priority: number; format: Format; properties: Channel[] } & (
  { formula: NonNullable<ReturnType<typeof compileConditionalFormula>>; work: number; operator?: string } |
  { contains: string } |
  { unsupported: true; mayDrawBar: boolean } |
  { bar: Pick<SheetDataBar, 'color' | 'gradient'> & { low: number; high: number; minLength: number; maxLength: number } }
)
type Columns = [start: number, end: number]
type ActiveRule = { rule: Rule; columns: Columns[]; uncertainColumns?: Columns }
type NoteLimit = () => void
type AdmissionBudget = XmlReadBudget & { dom: ConditionalDomBudget; noteLimit: NoteLimit; refused: number }
type State = FormulaSheet & { noteLimit: NoteLimit; rules: Rule[]; rows: Map<number, ActiveRule[]> }
const states = new WeakMap<WorkSheet, State>()

const excelEpoch = Date.UTC(1899, 11, 31)
const date1904Epoch = Date.UTC(1904, 0, 1)
const calendarDay = 86400000
function dateSerial(date: Date, date1904: boolean) {
  const days = (date.getTime() - (date1904 ? date1904Epoch : excelEpoch)) / calendarDay
  // The 1900 system reserves serial 60 for the historical fake leap day.
  return !date1904 && days >= 60 ? days + 1 : days
}

async function readPart(zip: JSZip, path: string, budget: AdmissionBudget, worksheet = false, dates?: ConditionalDateValues) {
  const file = zip.file(path)
  if (!file) return null
  // One non-sensitive notice for the workbook; do not reveal authored values.
  const refuse = () => { budget.refused++; budget.noteLimit(); return null }
  let source: string
  try {
    source = await readBoundedZipText(file, budget)
  } catch {
    return refuse()
  }
  if (worksheet && !source.includes('conditionalFormatting')) return null
  const admitted = prepareConditionalXml(source, worksheet, budget.dom, dates)
  if (admitted === null) return refuse()
  try {
    return new DOMParser({ onError() { throw new Error('Invalid conditional-format metadata') } })
      .parseFromString(admitted.trimStart(), 'application/xml')
  } catch {
    return refuse()
  }
}

const operators: Record<string, string> = {
  equal: '=', notEqual: '<>', greaterThan: '>', lessThan: '<', greaterThanOrEqual: '>=', lessThanOrEqual: '<='
}

function colorFrom(node: XmlElement | undefined, theme: string[]) {
  const id = attribute(node, 'theme')
  const raw = attribute(node, 'rgb') || (/^\d+$/.test(id) ? theme[Number(id)] : '')
  if (!/^(?:[\da-f]{6}|[\da-f]{8})$/i.test(raw || '')) return
  const rgb = raw.slice(-6)
  const tint = Number(attribute(node, 'tint', '0'))
  const rgbWithTint = tint && Math.abs(tint) <= 1 ? getTintColor(rgb, tint).slice(-6) : rgb
  return /^[\da-f]{6}$/i.test(rgbWithTint) ? '#' + rgbWithTint : undefined
}

function readFormat(node: XmlElement | undefined, theme: string[]): Format {
  const format: Format = {}
  const fill = child(node, 'fill')
  const pattern = child(fill, 'patternFill')
  const background = child(pattern, 'bgColor')
  const kind = attribute(pattern, 'patternType')
  // In a differential style only bgColor is the background; a foreground-only
  // hatch or solid pattern does not supply the cell's background color.
  if (child(fill, 'gradientFill') || background) {
    format.backgroundColor = background && (!kind || kind === 'solid') && !child(fill, 'gradientFill')
      ? colorFrom(background, theme) : undefined
  }
  const font = child(node, 'font')
  const foreground = child(font, 'color')
  if (foreground) format.color = colorFrom(foreground, theme)
  if (child(font, 'b')) format.fontWeight = xmlFalse.test(attribute(child(font, 'b'), 'val', '1')) ? 'normal' : 'bold'
  if (child(font, 'i')) format.fontStyle = xmlFalse.test(attribute(child(font, 'i'), 'val', '1')) ? 'normal' : 'italic'
  return format
}

const xm = 'http://schemas.microsoft.com/office/excel/2006/main'
const extChild = (node: XmlElement | undefined, name: string, uri: string) =>
  childList(node, name).find(element => element.namespaceURI === uri)
const linkedId = (node: XmlElement) => {
  for (const ext of childList(child(node, 'extLst'), 'ext')) {
    const id = text(extChild(ext, 'id', x14))
    if (id) return id
  }
  return ''
}

function sheetRules(
  xml: XmlElement, dense: CellObject[][], date1904: boolean, styles: Format[], theme: string[], sampleBudget: { remaining: number }, noteLimit: NoteLimit, rawDateSerials: WeakMap<CellObject, number>,
): State {
  const state: State = {
    date1904,
    noteLimit,
    rules: [],
    rows: new Map(),
    knownNonBlank(row, col) {
      const cell = dense[row]?.[col]
      if (!cell || !(cell.v instanceof Date)) return false
      // A parsed nonblank date is not an absent formula cache, even when
      // the extra numeric precision cannot be established.
      return !((cell.f || cell.F) && (cell.t === 'z' || (cell.f && cell.w === '=' + cell.f)))
    },
    value(row, col) {
      if (row < 0 || col < 0 || row >= 1048576 || col >= 16384) return formulaError
      const cell = dense[row]?.[col]
      if (cell?.t === 'e') return formulaError
      if (cell && (cell.f || cell.F) && (cell.t === 'z' || cell.v == null || (cell.f && cell.w === '=' + cell.f))) return formulaUnknown
      if (cell?.t === 'z') return formulaBlank
      // Date() has already lost sub-millisecond Excel precision (and can
      // normalize serial 60). The bounded worksheet scan retains the original
      // numeric value. An unavailable cache cannot establish a comparison.
      if (cell?.v instanceof Date) return rawDateSerials.get(cell) ?? formulaUnknown
      if (cell?.v == null) return cell?.f ? formulaError : formulaBlank
      return cell.v
    },
  }
  const groups = childList(xml, 'conditionalFormatting').filter(isMain)
  for (const ext of childList(child(xml, 'extLst'), 'ext')) {
    for (const list of childList(ext, 'conditionalFormattings').filter(node => node.namespaceURI === x14)) {
      for (const group of childList(list, 'conditionalFormatting')) if (group.namespaceURI === x14) groups.push(group)
    }
  }
  if (groups.length > 256) return state
  // A linked x14 data bar refines its standard rule, whereas a standalone
  // x14 formula is its own priority-bearing rule. Count both against the budget.
  const entries = []
  const extensions = new Map<string, XmlElement>()
  const linkedBars = new Set<string>()
  let count = 0
  for (const group of groups) {
    const extended = group.namespaceURI === x14
    const areas = ranges(extended ? text(extChild(group, 'sqref', xm)) : attribute(group, 'sqref'))
    const nodes = childList(group, 'cfRule').filter(node => node.namespaceURI === group.namespaceURI)
    if (!areas || nodes.length > 64 || (count += nodes.length) > 128) return state
    for (const node of nodes) {
      if (attribute(node, 'type') === 'dataBar') {
        if (extended) {
          const bar = extChild(node, 'dataBar', x14), id = attribute(node, 'id')
          if (id && bar) extensions.set(id, bar)
        } else {
          const id = linkedId(node)
          if (id) linkedBars.add(id)
        }
      }
    }
    entries.push({ extended, areas, nodes })
  }
  for (const { extended, areas, nodes } of entries) {
    const { ranges: sqref, origin, spill } = areas
    for (const node of nodes) {
      const type = attribute(node, 'type')
      if (extended && type === 'dataBar' && linkedBars.has(attribute(node, 'id'))) continue
      const styleId = attribute(node, 'dxfId')
      const inline = extended ? extChild(node, 'dxf', x14) : undefined
      const format: Format = type === 'colorScale' ? { backgroundColor: undefined }
        : type === 'dataBar' || type === 'iconSet' ? {}
        : inline ? readFormat(inline, theme) : styleId ? styles[Number(styleId)] ?? unknownFormat : {}
      const priority = Number(attribute(node, 'priority'))
      const rule = {
        ranges: sqref, origin, spill, format, properties: Object.keys(format) as Channel[],
        stop: /^(1|true)$/.test(attribute(node, 'stopIfTrue')),
        priority: Number.isSafeInteger(priority) && priority > 0 ? priority : 0,
      }
      const unsupported = () => state.rules.push({ ...rule, unsupported: true, mayDrawBar: type === 'dataBar' })
      if (!rule.priority || (extended && type !== 'expression' && type !== 'cellIs')) {
        unsupported()
        continue
      }
      if (type === 'containsText') {
        const literal = attribute(node, 'text')
        const source = text(child(node, 'formula')).replace(/^=/, '')
        // Only the canonical, same-cell SEARCH with a printable ASCII literal.
        // Do not guess about wildcard, locale or cross-sheet formulas.
        const canonical = 'NOT(ISERROR(SEARCH("' + literal + '",' + utils.encode_cell(origin) + ')))'
        if (literal && literal.length <= 128 && /^[\x20-\x7e]+$/.test(literal) && !/[~?*"]/.test(literal)
          && source.toUpperCase() === canonical.toUpperCase()) {
          state.rules.push({ ...rule, contains: literal.toUpperCase() })
        } else unsupported()
      } else if (type === 'expression' || type === 'cellIs') {
        const source = text(extended ? extChild(node, 'f', xm) : child(node, 'formula')).replace(/^=/, '')
        const formula = compileConditionalFormula(source)
        const operator = type === 'cellIs' ? operators[attribute(node, 'operator')] : undefined
        if (!formula || (type === 'cellIs' && typeof operator !== 'string')) {
          unsupported()
          continue
        }
        state.rules.push({ ...rule, formula, work: source.length, operator })
      } else if (type === 'dataBar') {
        const base = child(node, 'dataBar')
        const extended = extensions.get(linkedId(node))
        const bar = extended || base
        const limits = childList(bar, 'cfvo')
        const kinds = limits.map(limit => attribute(limit, 'type'))
        const color = colorFrom(child(extended, 'fillColor'), theme) || colorFrom(child(base, 'color'), theme)
        // The supported subset is the nonnegative left-to-right bar. Unknown
        // threshold types and unsupported visual treatments remain untouched.
        if (spill?.approximate || !color || kinds.length !== 2 || !['autoMin', 'min', 'num'].includes(kinds[0])
          || !['autoMax', 'max', 'num'].includes(kinds[1])
          || (extended && child(extended, 'borderColor'))
          || xmlFalse.test(attribute(base, 'showValue', '1'))
          || xmlFalse.test(attribute(bar, 'showValue', '1'))
          || !['', 'leftToRight', 'context'].includes(attribute(bar, 'direction'))) {
          unsupported()
          continue
        }
        let min = Infinity
        let max = -Infinity
        let unknownNumericDate = false
        for (const { s, e } of spill ? [...sqref, spill.box] : sqref) {
          for (let row = s.r; row <= e.r && row < dense.length && sampleBudget.remaining >= 0; row++) {
            if (--sampleBudget.remaining < 0) break
            const line = dense[row]
            if (!line) continue
            for (let col = s.c; col <= e.c && col < line.length; col++) {
              if (--sampleBudget.remaining < 0) break
              const value = state.value(row, col)
              if (typeof value === 'number' && Number.isFinite(value)) {
                min = Math.min(min, value)
                max = Math.max(max, value)
              } else if (value === formulaUnknown && state.knownNonBlank?.(row, col)) {
                unknownNumericDate = true
              }
            }
          }
        }
        // An unresolved numeric date is part of the population, not a
        // blank value. Dropping it changes the scale of other data bars.
        if (sampleBudget.remaining < 0 || !Number.isFinite(min) || min < 0 ||
            (unknownNumericDate && kinds.some(kind => kind !== 'num'))) {
          unsupported()
          continue
        }
        const literal = (limit: XmlElement) => Number(attribute(limit, 'val') || text(child(limit, 'f')) || 'NaN')
        const low = kinds[0] === 'num' ? literal(limits[0]) : kinds[0] === 'autoMin' ? 0 : min
        const high = kinds[1] === 'num' ? literal(limits[1]) : max
        const minLength = Number(attribute(bar, 'minLength', '10'))
        const maxLength = Number(attribute(bar, 'maxLength', '90'))
        if (![low, high, minLength, maxLength].every(Number.isFinite) || low < 0 || high < low
          || minLength < 0 || maxLength > 100 || minLength > maxLength) {
          unsupported()
          continue
        }
        state.rules.push({ ...rule, bar: { color, low, high, minLength, maxLength,
          gradient: !xmlFalse.test(attribute(bar, 'gradient', '1')) } })
      } else unsupported()
    }
  }
  state.rules.sort((a, b) => a.priority - b.priority)
  return state
}

export async function readConditionalFormatting(bytes: ArrayBuffer, workbook: WorkBook): Promise<void> {
  const zip = await JSZip.loadAsync(bytes)
  let notified = false
  const noteLimit = () => {
    if (notified) return
    notified = true
    console.warn('[file-viewer] Some conditional formatting could not be safely displayed; underlying cell values are unchanged.')
  }
  const budget = { noteLimit, refused: 0, maxPartBytes: 16 * 1024 * 1024, remainingBytes: 32 * 1024 * 1024, dom: createConditionalDomBudget() }
  const path = 'xl/workbook.xml'
  const root = (await readPart(zip, path, budget))?.documentElement
  if (!root || !isMain(root)) return
  const relationships = await loadRelationships(zip, path, part => readPart(zip, part, budget))
  const getPart = (kind: string, fallback: string) =>
    relationships.find(item => item.type.endsWith('/' + kind))?.target || fallback
  const styleRoot = (await readPart(zip, getPart('styles', 'xl/styles.xml'), budget))?.documentElement ?? undefined
  const themeRoot = (await readPart(zip, getPart('theme', 'xl/theme/theme1.xml'), budget))?.documentElement ?? undefined
  // Do not derive colors from an incomplete global theme or style table.
  if (budget.refused) return
  const scheme = child(child(themeRoot, 'themeElements'), 'clrScheme')
  const theme = ['lt1', 'dk1', 'lt2', 'dk2', ...Array.from({ length: 6 }, (_, i) => 'accent' + (i + 1)), 'hlink', 'folHlink']
    .map(name => {
      const node = childElements(child(scheme, name))[0]
      return attribute(node, 'lastClr') || attribute(node, 'val')
    })
  const styles = childList(child(styleRoot, 'dxfs'), 'dxf').map(node => readFormat(node, theme))
  const date1904 = !!workbook.Workbook?.WBProps?.date1904
  const sampleBudget = { remaining: 500000 }
  // Bound additional metadata across all admitted worksheets. For a date
  // that cannot be proven we preserve the base style, not a guessed color.
  let remainingDates = 65536
  for (const sheet of childList(child(root, 'sheets'), 'sheet').slice(0, 96)) {
    if (budget.remainingBytes <= 0 || budget.dom.characters <= 0) { noteLimit(); break }
    const worksheet = workbook.Sheets[attribute(sheet, 'name')]
    const id = relationshipId(sheet) || sheet.getAttributeNS('http://purl.oclc.org/ooxml/officeDocument/relationships', 'id')
    const part = relationships.find(item => item.id === id && item.type.endsWith('/worksheet'))?.target
    const dense = worksheet && (Array.isArray(worksheet) ? worksheet : worksheet['!data'])
    if (!Array.isArray(dense) || !part) continue
    let rawDateSerials = new WeakMap<CellObject, number>()
    const dateCellAt = (address: string): CellObject | undefined => {
      if (!/^[A-Z]{1,3}[1-9]\d{0,6}$/.test(address)) return
      const { r, c } = utils.decode_cell(address)
      if (r >= 1048576 || c >= 16384) return
      const cell = dense[r]?.[c] as CellObject | undefined
      return cell?.v instanceof Date ? cell : undefined
    }
    const seen = new WeakSet<CellObject>()
    const dates: ConditionalDateValues = {
      isDateCell(address) {
        const cell = dateCellAt(address)
        if (!cell) return false
        // Duplicate coordinates cannot prove which source cache the cell
        // parser selected, even when one of the occurrences is malformed.
        if (seen.has(cell)) { rawDateSerials.delete(cell); return false }
        if (remainingDates <= 0) { noteLimit(); return false }
        seen.add(cell)
        remainingDates--
        return true
      },
      record(address, type, value) {
        const cell = dateCellAt(address)
        if (!cell) return
        let serial: number | undefined
        if (type === 'n') {
          serial = exactNumericDateSerial(value, cell.v as Date, date1904)
        } else if (type === 'd' &&
          /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(value) &&
          new Date(value).getTime() === (cell.v as Date).getTime()) {
          // ISO date text with at most millisecond precision has no discarded
          // sub-millisecond fraction. Preserve the parsed calendar semantics.
          serial = dateSerial(cell.v as Date, date1904)
        }
        if (serial !== undefined && Number.isFinite(serial)) rawDateSerials.set(cell, serial)
      },
      invalidateAll() { rawDateSerials = new WeakMap() },
    }
    const xml = (await readPart(zip, part, budget, true, dates))?.documentElement
    if (!xml || !isMain(xml)) continue
    const state = sheetRules(xml, dense as CellObject[][], date1904, styles, theme, sampleBudget, noteLimit, rawDateSerials)
    if (state.rules.length) states.set(worksheet, state)
  }
}

// Data windows and source-region reads visit cells row by row. Do not multiply
// every registered box by every materialized cell, or let scroll order decide
// which cell colors are visible when a workbook contains excessive rules.
function rulesForRow(state: State, row: number) {
  const cached = state.rows.get(row)
  if (cached) return cached
  let active: ActiveRule[] = []
  let spanCount = 0
  for (const rule of state.rules) {
    const columns = rule.ranges.filter(({ s, e }) => s.r <= row && row <= e.r)
      .map(({ s, e }): Columns => [s.c, e.c])
    let uncertainColumns: Columns | undefined
    const overflow = rule.spill?.box
    if (overflow && row >= overflow.s.r && row <= overflow.e.r) {
      const span: Columns = [overflow.s.c, overflow.e.c]
      if (rule.spill?.approximate) uncertainColumns = span
      else columns.push(span)
    }
    if (!columns.length && !uncertainColumns) continue
    spanCount += columns.length + Number(!!uncertainColumns)
    if (active.length >= 32 || spanCount > 128) {
      active = []
      break
    }
    active.push({ rule, columns, uncertainColumns })
  }
  if (state.rows.size >= 32) state.rows.delete(state.rows.keys().next().value!)
  state.rows.set(row, active)
  return active
}

export function getConditionalCellMetadata(worksheet: WorkSheet, row: number, col: number) {
  const state = states.get(worksheet)
  if (!state) return
  let style: CellStyle | undefined
  let dataBar: SheetDataBar | undefined
  let claimed = 0, barClaimed = false
  let work = 512
  const textBudget = { remaining: 512 }
  for (const { rule, columns, uncertainColumns } of rulesForRow(state, row)) {
    const definitelyCovered = columns.some(([start, end]) => start <= col && col <= end)
    if (!definitelyCovered && !(uncertainColumns && uncertainColumns[0] <= col && col <= uncertainColumns[1])) continue
    let match: boolean | undefined
    if (!definitelyCovered || 'unsupported' in rule) {
      if ('bar' in rule || ('mayDrawBar' in rule && rule.mayDrawBar)) barClaimed = true
    } else if ('bar' in rule) {
      const value = state.value(row, col)
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      const { color, low, high, minLength, maxLength, gradient } = rule.bar
      const proportion = high === low ? Number(value > 0) : Math.min(1, Math.max(0, (value - low) / (high - low)))
      const end = minLength + proportion * (maxLength - minLength)
      if (!barClaimed && end > 0) dataBar = { color, start: 0, end, gradient }
      barClaimed = true
      match = true
    } else if ('contains' in rule) {
      const value = state.value(row, col)
      if (value === formulaBlank) match = false
      else if (typeof value === 'string') {
        const length = value.length + rule.contains.length
        // Use the same input-text allowance for SEARCH and formulas; measure
        // even before the limited character-set check. Keep the existing work
        // allowance for SEARCH so its earlier bounds are not relaxed.
        if (length > work || !consumeConditionalText(textBudget, length)) {
          state.noteLimit()
          break
        }
        work -= length
        if (/^[\x20-\x7e]*$/.test(value)) match = value.toUpperCase().includes(rule.contains)
      }
    } else {
      work -= rule.work
      // Later rules cannot invalidate a proven higher fill, font or bar.
      if (work < 0) { state.noteLimit(); break }
      const value = evaluateConditionalFormula(rule.formula, state, rule.origin, row, col, textBudget)
      // A missing value referenced by a cellIs comparison is the numeric
      // limit zero, not a text value inferred from the target cell. General
      // expressions still distinguish blank, empty text and ISBLANK normally.
      const operand = rule.operator && value === formulaBlank ? 0 : value
      const test = rule.operator ? compareConditionalValues(rule.operator, state.value(row, col), operand, textBudget) : value
      if (textBudget.remaining < 0) { state.noteLimit(); break }
      match = test === formulaUnknown ? undefined : test === true || (typeof test === 'number' && test !== 0)
    }
    if (match === false) continue
    // Higher priority claims only the properties it would write. An unknown
    // predicate reserves those properties, never the native cell style or a
    // compatible icon/bar/font. A possible Stop If True blocks all later rules.
    for (const property of rule.properties) {
      const bit = channels[property]
      if (claimed & bit) continue
      claimed |= bit
      const value = rule.format[property]
      if (match && value !== undefined) (style ??= {})[property] = value
    }
    if (rule.stop) break
  }
  return style || dataBar ? { style, dataBar } : undefined
}
