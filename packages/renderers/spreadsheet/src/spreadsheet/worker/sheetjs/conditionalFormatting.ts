import { DOMParser, type Element as XmlElement } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { utils, type CellObject, type Range, type WorkBook, type WorkSheet } from 'styled-exceljs'
import type { SheetCellMetadata, SheetDataBar } from '../type.js'
import { childElements, loadRelationships, localName, relationshipId } from './chartParser.js'
import { getTintColor } from './color.js'
import {
  compareConditionalValues, compileConditionalFormula, evaluateConditionalFormula,
  formulaBlank, formulaError, type FormulaSheet,
} from './conditionalFormula.js'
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
const ranges = (value: string) => value.trim().split(/\s+/).slice(0, 64).flatMap(address => {
  if (!rangePattern.test(address)) return []
  const range = utils.decode_range(address.replace(/\$/g, '').toUpperCase())
  const { s, e } = range
  return s.r <= e.r && s.c <= e.c && e.r < 1048576 && e.c < 16384 ? [range] : []
})

type CellStyle = SheetCellMetadata['style']
type Rule = { ranges: Range[]; stop: boolean; priority: number } & (
  { formula: NonNullable<ReturnType<typeof compileConditionalFormula>>; work: number; operator?: string; style?: CellStyle } |
  { unsupported: true } |
  { bar: Pick<SheetDataBar, 'color' | 'gradient'> & { low: number; high: number; minLength: number; maxLength: number } }
)
type ActiveRule = { rule: Rule; columns: [start: number, end: number][] }
type State = FormulaSheet & { rules: Rule[]; rows: Map<number, ActiveRule[]> }
const states = new WeakMap<WorkSheet, State>()

const excelEpoch = Date.UTC(1899, 11, 31)
const date1904Epoch = Date.UTC(1904, 0, 1)
const calendarDay = 86400000
function dateSerial(date: Date, date1904: boolean) {
  const days = (date.getTime() - (date1904 ? date1904Epoch : excelEpoch)) / calendarDay
  // The 1900 system reserves serial 60 for the historical fake leap day.
  return !date1904 && days >= 60 ? days + 1 : days
}

async function readPart(zip: JSZip, path: string, budget: XmlReadBudget, worksheet = false) {
  const file = zip.file(path)
  if (!file) return null
  let source: string
  try {
    source = await readBoundedZipText(file, budget)
  } catch {
    return null
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) return null
  if (worksheet) {
    if (!/<(?:[\w.-]+:)?conditionalFormatting\s/i.test(source)) return null
    source = source.replace(/<([\w.-]+:)?sheetData(?:\s[^>]*)?>[\s\S]*?<\/(?:[\w.-]+:)?sheetData\s*>/i, '')
  }
  if (source.length > 1024 * 1024) return null
  try {
    return new DOMParser().parseFromString(source.replace(/^[\uFEFF\s]+/, ''), 'application/xml')
  } catch {
    return null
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

function readDifferentialStyles(styleRoot: XmlElement | undefined, theme: string[]): CellStyle[] {
  return childList(child(styleRoot, 'dxfs'), 'dxf').map(node => {
    const fill = child(child(node, 'fill'), 'patternFill')
    const font = child(node, 'font')
    const style: CellStyle = {}
    const pattern = attribute(fill, 'patternType')
    const background = !pattern || pattern === 'solid'
      ? colorFrom(child(fill, 'bgColor'), theme) || colorFrom(child(fill, 'fgColor'), theme)
      : undefined
    const foreground = colorFrom(child(font, 'color'), theme)
    if (background) style.backgroundColor = background
    if (foreground) style.color = foreground
    if (child(font, 'b')) style.fontWeight = xmlFalse.test(attribute(child(font, 'b'), 'val', '1')) ? 'normal' : 'bold'
    if (child(font, 'i')) style.fontStyle = xmlFalse.test(attribute(child(font, 'i'), 'val', '1')) ? 'normal' : 'italic'
    return style
  })
}

function readExtensions(xml: XmlElement) {
  const extensions = new Map<string, XmlElement>()
  for (const ext of childList(child(xml, 'extLst'), 'ext')) {
    for (const group of childList(ext, 'conditionalFormattings')) {
      if (group.namespaceURI !== x14) continue
      for (const formatting of childList(group, 'conditionalFormatting')) {
        for (const rule of childList(formatting, 'cfRule')) {
          const id = attribute(rule, 'id'), dataBar = child(rule, 'dataBar')
          if (id && dataBar) extensions.set(id, dataBar)
        }
      }
    }
  }
  return extensions
}

function sheetRules(
  xml: XmlElement, dense: CellObject[][], date1904: boolean, styles: CellStyle[], theme: string[], sampleBudget: { remaining: number },
): State {
  const state: State = {
    date1904,
    rules: [],
    rows: new Map(),
    value(row, col) {
      if (row < 0 || col < 0 || row >= 1048576 || col >= 16384) return formulaError
      const cell = dense[row]?.[col]
      if (cell?.t === 'e') return formulaError
      if (cell?.v instanceof Date) {
        const value = dateSerial(cell.v, date1904)
        return Number.isFinite(value) ? value : formulaError
      }
      if (cell?.v == null) return cell?.f ? formulaError : formulaBlank
      return cell.v
    },
  }
  const extensions = readExtensions(xml)
  const groups = childList(xml, 'conditionalFormatting').filter(isMain)
  if (groups.length > 256) return state
  for (const group of groups) {
    const sqref = ranges(attribute(group, 'sqref'))
    if (!sqref.length) continue
    const nodes = childList(group, 'cfRule')
    if (nodes.length > 64 || state.rules.length + nodes.length > 128) return { ...state, rules: [] }
    for (const node of nodes) {
      const type = attribute(node, 'type')
      const rule = {
        ranges: sqref,
        stop: /^(1|true)$/.test(attribute(node, 'stopIfTrue')),
        priority: Number(attribute(node, 'priority', '999999')),
      }
      // An undecidable stopIfTrue must not turn a later, conflicting rule into
      // an unconditional visual. Keep its bounds and priority as a barrier.
      const unsupported = () => { if (rule.stop) state.rules.push({ ...rule, unsupported: true }) }
      if (type === 'expression' || type === 'cellIs') {
        const source = text(child(node, 'formula')).replace(/^=/, '')
        const formula = compileConditionalFormula(source)
        const operator = type === 'cellIs' ? operators[attribute(node, 'operator')] : undefined
        const styleId = attribute(node, 'dxfId')
        if (!formula || (type === 'cellIs' && typeof operator !== 'string')) {
          unsupported()
          continue
        }
        state.rules.push({ ...rule, formula, work: source.length, operator, style: styleId ? styles[Number(styleId)] : undefined })
      } else if (type === 'dataBar') {
        const base = child(node, 'dataBar')
        const extended = extensions.get(text(child(child(child(node, 'extLst'), 'ext'), 'id')))
        const bar = extended || base
        const limits = childList(bar, 'cfvo')
        const kinds = limits.map(limit => attribute(limit, 'type'))
        const color = colorFrom(child(extended, 'fillColor'), theme) || colorFrom(child(base, 'color'), theme)
        // The supported subset is the nonnegative left-to-right bar. Unknown
        // threshold types and unsupported visual treatments remain untouched.
        if (!color || kinds.length !== 2 || !['autoMin', 'min', 'num'].includes(kinds[0])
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
        for (const { s, e } of sqref) {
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
              }
            }
          }
        }
        if (sampleBudget.remaining < 0 || !Number.isFinite(min) || min < 0) {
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
  const budget = { maxPartBytes: 16 * 1024 * 1024, remainingBytes: 32 * 1024 * 1024 }
  const path = 'xl/workbook.xml'
  const root = (await readPart(zip, path, budget))?.documentElement
  if (!root || !isMain(root)) return
  const relationships = await loadRelationships(zip, path, part => readPart(zip, part, budget))
  const getPart = (kind: string, fallback: string) =>
    relationships.find(item => item.type.endsWith('/' + kind))?.target || fallback
  const styleRoot = (await readPart(zip, getPart('styles', 'xl/styles.xml'), budget))?.documentElement ?? undefined
  const themeRoot = (await readPart(zip, getPart('theme', 'xl/theme/theme1.xml'), budget))?.documentElement ?? undefined
  const scheme = child(child(themeRoot, 'themeElements'), 'clrScheme')
  const theme = ['lt1', 'dk1', 'lt2', 'dk2', ...Array.from({ length: 6 }, (_, i) => 'accent' + (i + 1)), 'hlink', 'folHlink']
    .map(name => {
      const node = childElements(child(scheme, name))[0]
      return attribute(node, 'lastClr') || attribute(node, 'val')
    })
  const styles = readDifferentialStyles(styleRoot, theme)
  const date1904 = !!workbook.Workbook?.WBProps?.date1904
  const sampleBudget = { remaining: 500000 }
  for (const sheet of childList(child(root, 'sheets'), 'sheet').slice(0, 96)) {
    if (budget.remainingBytes <= 0) break
    const worksheet = workbook.Sheets[attribute(sheet, 'name')]
    const id = relationshipId(sheet) || sheet.getAttributeNS('http://purl.oclc.org/ooxml/officeDocument/relationships', 'id')
    const part = relationships.find(item => item.id === id && item.type.endsWith('/worksheet'))?.target
    const dense = worksheet && (Array.isArray(worksheet) ? worksheet : worksheet['!data'])
    if (!Array.isArray(dense) || !part) continue
    const xml = (await readPart(zip, part, budget, true))?.documentElement
    if (!xml || !isMain(xml)) continue
    const state = sheetRules(xml, dense as CellObject[][], date1904, styles, theme, sampleBudget)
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
      .map(({ s, e }): [number, number] => [s.c, e.c])
    if (!columns.length) continue
    spanCount += columns.length
    if (active.length >= 32 || spanCount > 128) {
      active = []
      break
    }
    active.push({ rule, columns })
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
  let work = 512
  for (const { rule, columns } of rulesForRow(state, row)) {
    if (!columns.some(([start, end]) => start <= col && col <= end)) continue
    if ('unsupported' in rule) break
    if ('bar' in rule) {
      const value = state.value(row, col)
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      const { color, low, high, minLength, maxLength, gradient } = rule.bar
      const proportion = high === low ? Number(value > 0) : Math.min(1, Math.max(0, (value - low) / (high - low)))
      const end = minLength + proportion * (maxLength - minLength)
      if (end > 0) dataBar ??= { color, start: 0, end, gradient }
    } else {
      work -= rule.work
      if (work < 0) return undefined
      const value = evaluateConditionalFormula(rule.formula, state, rule.ranges[0].s, row, col)
      const match = rule.operator ? compareConditionalValues(rule.operator, state.value(row, col), value) : value
      if (match !== true && !(typeof match === 'number' && match !== 0)) continue
      if (rule.style) style = { ...rule.style, ...style }
    }
    if (rule.stop) break
  }
  return style || dataBar ? { style, dataBar } : undefined
}
