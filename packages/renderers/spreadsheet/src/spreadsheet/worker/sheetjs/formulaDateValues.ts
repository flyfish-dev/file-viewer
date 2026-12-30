import JSZip from 'jszip'
import { DOMParser, type Element as XmlElement } from '@xmldom/xmldom'
import type { CellObject } from 'styled-exceljs'
import { childElements, loadRelationships, localName, relationshipId } from './chartParser.js'
import { createConditionalDomBudget, exactNumericDateSerial, prepareConditionalXml, type ConditionalDateValues } from './conditionalXml.js'
import { readBoundedZipText, type XmlReadBudget } from './xmlBudget.js'

export type FormulaDateTargets = Map<string, Map<string, CellObject>>
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const strict = 'http://purl.oclc.org/ooxml/spreadsheetml/main'
const isMain = (element?: XmlElement) => element?.namespaceURI === ns || element?.namespaceURI === strict
const child = (element: XmlElement | undefined, name: string) =>
  childElements(element).find(node => localName(node) === name && isMain(node))
const numeric = /^[+-]?(?:d+(?:.d*)?|.d+)(?:[eE][+-]?d+)?$/

/** Optional date recovery runs only for cells referenced by uncached formulas
 * that could not be evaluated from the regular workbook parse. Use the same
 * bounded lexical grid admission as conditional formatting; never parse the
 * whole worksheet as a second DOM or re-read cached formulas. */
export async function readFormulaDateSerials(data: ArrayBuffer, targets: FormulaDateTargets, date1904: boolean) {
  const exact = new Map<CellObject, number>()
  if (!targets.size) return exact
  const zip = await JSZip.loadAsync(data)
  const budget: XmlReadBudget = { maxPartBytes: 16 * 1024 * 1024, remainingBytes: 32 * 1024 * 1024 }
  const dom = createConditionalDomBudget()
  const readPart = async (path: string, worksheet = false, dates?: ConditionalDateValues) => {
    const file = zip.file(path)
    if (!file) return null
    try {
      const raw = await readBoundedZipText(file, budget)
      const admitted = prepareConditionalXml(raw, worksheet, dom, dates)
      return admitted === null ? null :
        new DOMParser({ onError() { throw new Error('Invalid worksheet date metadata') } })
          .parseFromString(admitted.trimStart(), 'application/xml')
    } catch { return null }
  }
  const path = 'xl/workbook.xml'
  const root = (await readPart(path))?.documentElement
  if (!root || !isMain(root)) return exact
  const relationships = await loadRelationships(zip, path, part => readPart(part))
  for (const sheet of childElements(child(root, 'sheets')).filter(node => localName(node) === 'sheet' && isMain(node))) {
    if (budget.remainingBytes <= 0 || dom.characters <= 0) break
    const expected = targets.get(sheet.getAttribute('name') || '')
    if (!expected?.size) continue
    const id = relationshipId(sheet) || sheet.getAttributeNS('http://purl.oclc.org/ooxml/officeDocument/relationships', 'id')
    const part = relationships.find(item => item.id === id && item.type.endsWith('/worksheet'))?.target
    if (!part) continue
    const observed = new Set<string>()
    const pending = new Map<CellObject, number>()
    const dates: ConditionalDateValues = {
      isDateCell(address) {
        const cell = expected.get(address)
        if (!cell || !(cell.v instanceof Date)) return false
        if (observed.has(address)) { pending.delete(cell); return false }
        observed.add(address)
        return true
      },
      record(address, type, value) {
        const cell = expected.get(address)
        if (cell?.v instanceof Date && type === 'n') {
          const serial = exactNumericDateSerial(value, cell.v, date1904)
          if (serial !== undefined && Number(serial.toPrecision(15)) === serial) pending.set(cell, serial)
        }
      },
      invalidateAll() { pending.clear() },
    }
    // Do not retain observations from an invalid/partially admitted part.
    const worksheet = (await readPart(part, true, dates))?.documentElement
    if (worksheet && isMain(worksheet))
      for (const [cell, serial] of pending) exact.set(cell, serial)
  }
  return exact
}
