// Conditional formatting is optional metadata. The cell parser already owns the
// worksheet grid. Admit only bounded XML to the DOM parser; do not parse that
// grid a second time or reinterpret a partially admitted XML tree.
export interface ConditionalDomBudget {
  characters: number
  elements: number
  attributes: number
}

/** Optional observer for raw, already-decoded date cells only. Other grid
 * data remains opaque and never enters the admitted metadata DOM. */
export interface ConditionalDateValues {
  isDateCell(address: string): boolean
  record(address: string, type: string, value: string): void
  invalidateAll(): void
}

/** Match the installed reader's numeric date conversion, including the
 * 1900 leap-year gap and 1904 epoch. Coordinate uniqueness must separately
 * be established by the lexical observer; millisecond equality alone is
 * insufficient to identify the original serial. */
export function exactNumericDateSerial(value: string, date: Date, date1904: boolean): number | undefined {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) return
  const serial = Number(value)
  if (!Number.isFinite(serial)) return
  const shifted = serial + (date1904 ? 1462 : 0)
  if (shifted >= 60 && shifted < 61) return
  // Preserve the reader's operation order: at an integer-millisecond
  // boundary, multiplying by a precombined constant can round differently.
  const millis = new Date((shifted > 60 ? shifted : shifted + 1) * 24 * 60 * 60 * 1000 + Date.UTC(1899, 11, 30)).getTime()
  return Number.isFinite(millis) && millis === date.getTime() ? serial : undefined
}

export function createConditionalDomBudget(): ConditionalDomBudget {
  return { characters: 4 * 1024 * 1024, elements: 65536, attributes: 131072 }
}

const white = (ch: string) => ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t'
const boundary = (ch: string) => white(ch) || ch === '>' || ch === '/' || ch === '='
const prefix = (qname: string) => qname.includes(':') ? qname.slice(0, qname.indexOf(':')) : ''
const local = (qname: string) => qname.slice(qname.lastIndexOf(':') + 1)
const byteOrderMark = '\uFEFF'
const maxPart = 1024 * 1024
const maxDepth = 64

/**
 * This is a bounded lexical admission pass, not an alternative XML parser.
 * Every cursor advances. Quoted attributes, comments and CDATA are opaque;
 * only a real direct child of the worksheet can be removed. XML names, URI
 * resolution and entities in admitted metadata are handled by the real parser.
 */
export function prepareConditionalXml(raw: string, worksheet: boolean, budget: ConditionalDomBudget, dates?: ConditionalDateValues): string | null {
  const source = raw.charAt(0) === byteOrderMark ? raw.slice(1) : raw
  if ((!worksheet && source.length > maxPart) || budget.characters <= 0) return null

  let pos = 0, elements = 0, attributes = 0, namespaces = 0
  let gridStart = -1, gridEnd = -1, rootSeen = false
  const stack: string[] = []
  const rootNamespaces = new Map<string, string>()
  let worksheetNamespace: string | undefined
  let gridPrefix: string | undefined
  let trustedRow = false
  let rowNumber = 0, columnNumber = 0
  let implicitRowTrusted = true, dateAmbiguous = false
  const encodeColumn = (number: number) => {
    let result = ''
    while (number > 0) {
      number--
      result = String.fromCharCode(65 + number % 26) + result
      number = Math.floor(number / 26)
    }
    return result
  }
  const addressParts = (address: string) => {
    const match = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(address)
    if (!match) return
    let column = 0
    for (const char of match[1]) column = column * 26 + char.charCodeAt(0) - 64
    const row = Number(match[2])
    return row <= 1048576 && column <= 16384 ? { row, column } : undefined
  }
  const exactLiteral = (value: string) => {
    // XML numeric character references to ASCII are part of an ordinary
    // value (e.g. &#52;5663.5). Do not expand named or arbitrary entities.
    const decoded = value.replace(/&#(?:x([\da-fA-F]{1,6})|(\d{1,7}));/g, (literal, hex, decimal) => {
      const point = hex ? parseInt(hex, 16) : Number(decimal)
      return point >= 32 && point <= 126 ? String.fromCharCode(point) : literal
    })
    return decoded.includes('&') ? '' : decoded.trim()
  }
  let dateCell: { address: string; type: string; value?: string; invalid: boolean } | undefined
  let valueStart = -1
  let implicitCellStart = -1
  const gridName = (name: string) => gridPrefix === undefined ? undefined : gridPrefix + name
  const name = (): string | undefined => {
    const begin = pos
    for (; pos < source.length && !boundary(source[pos]); pos++) {
      const ch = source[pos]
      if (ch === '<' || ch === '"' || ch === "'" || pos - begin >= 256) return
    }
    return pos > begin ? source.slice(begin, pos) : undefined
  }
  const spaced = () => { while (pos < source.length && white(source[pos])) pos++ }

  while (pos < source.length) {
    const start = source.indexOf('<', pos)
    if (start < 0) break
    pos = start + 1
    if (source.startsWith('!--', pos) || source.startsWith('![CDATA[', pos) || source[pos] === '?') {
      const end = source[pos] === '?' ? '?>' : source[pos + 1] === '-' ? '-->' : ']]>'
      const offset = source.indexOf(end, pos + (end === '?>' ? 1 : end === '-->' ? 3 : 8))
      if (offset < 0) return null
      // The data reader's permissive regex also sees cell-looking tokens
      // embedded in comments/CDATA. Do not bind a date to an uncertain grid.
      if (dates && gridStart >= 0 && gridEnd < 0 &&
          /<\/?(?:[\w]+:)?(?:c|row|v)(?:[\s/>])/.test(source.slice(pos, offset)))
        dateAmbiguous = true
      pos = offset + end.length
      continue
    }
    // No DTDs, entities or unsupported declarations in this optional pass.
    if (source[pos] === '!') return null
    const closing = source[pos] === '/'
    if (closing) pos++
    const tag = name()
    if (!tag) return null
    if (closing) {
      const endOfName = pos
      spaced()
      if (source[pos++] !== '>' || stack.pop() !== tag) return null
      if (dates && gridStart >= 0 && gridEnd < 0 && local(tag) === 'row' && pos !== endOfName + 1)
        dateAmbiguous = true // the cell reader's row delimiter is literal </row>
      if (dateCell && local(tag) === 'v' && pos !== endOfName + 1)
        dateCell.invalid = true
      if (implicitCellStart >= 0 && stack.length === 3 && local(tag) === 'c') {
        // The data reader looks for an r="..." token across a cell segment.
        // An implicit coordinate with a matching token elsewhere is unsafe.
        if (/r=["'][^"']*["']/.test(source.slice(implicitCellStart, pos))) dateAmbiguous = true
        implicitCellStart = -1
      }
      if (dateCell && stack.length === 4 && tag === gridName('v') && valueStart >= 0) {
        const value = start - valueStart <= 80 ? exactLiteral(source.slice(valueStart, start)) : ''
        // A numeric/ISO cache must be a single literal text node. Nested XML,
        // entities, duplicates or empty values cannot establish precision.
        if (!value || value.includes('<') || dateCell.value !== undefined) dateCell.invalid = true
        else dateCell.value = value
        valueStart = -1
      }
      if (dateCell && stack.length === 3 && tag === gridName('c')) {
        if (!dateCell.invalid && dateCell.value !== undefined)
          dates?.record(dateCell.address, dateCell.type, dateCell.value)
        dateCell = undefined
        valueStart = -1
      }
      if (stack.length === 2 && tag === gridName('row')) {
        trustedRow = false
        implicitRowTrusted = true
      }
      if (gridStart >= 0 && gridEnd < 0 && stack.length === 1) gridEnd = pos
      continue
    }
    if (!stack.length) {
      if (rootSeen || (worksheet && local(tag) !== 'worksheet')) return null
      rootSeen = true
    }
    if (stack.length >= maxDepth) return null
    const candidateGrid = worksheet && stack.length === 1 && local(tag) === 'sheetData'
    const tagPrefix = prefix(tag)
    const nameBoundary = source[pos]
    const inGrid = dates && gridStart >= 0 && gridEnd < 0 && gridPrefix !== undefined
    const rowCandidate = inGrid && stack.length === 2 && local(tag) === 'row'
    // The current reader recognizes only the literal c-tag delimiter and
    // word-character namespace prefixes. Valid XML outside this lexical
    // subset must not establish a distinct raw serial by inference.
    if (inGrid && (local(tag) === 'row' || local(tag) === 'c' || local(tag) === 'v') &&
        ((tagPrefix && !/^\w+$/.test(tagPrefix)) ||
          (local(tag) === 'c' && ![' ', '/', '>'].includes(nameBoundary))))
      dateAmbiguous = true
    const dateCandidate = inGrid && trustedRow && stack.length === 3 && tag === gridName('c')
    let address: string | undefined, type: string | undefined, invalidDateAttributes = false
    let selfBinding: string | undefined
    let attrsOnTag = 0, nsOnTag = 0
    let empty = false
    for (;;) {
      spaced()
      if (source[pos] === '>') { pos++; break }
      if (source[pos] === '/' && source[pos + 1] === '>') { pos += 2; empty = true; break }
      const key = name()
      if (!key || ++attrsOnTag > 128) return null
      const keyEnd = pos
      spaced()
      if (source[pos++] !== '=') return null
      spaced()
      if ((dateCandidate || rowCandidate) && (key === 'r' || key === 't' || key === 's') && pos !== keyEnd + 1)
        invalidDateAttributes = true
      const quote = source[pos++]
      if (quote !== '"' && quote !== "'") return null
      const valueStart = pos
      while (pos < source.length && source[pos] !== quote) {
        if (source[pos++] === '<') return null
      }
      if (pos >= source.length) return null
      if ((dateCandidate || rowCandidate) && (key === 'r' || (dateCandidate && key === 't'))) {
        if (pos - valueStart > 16) invalidDateAttributes = true
        else if (key === 'r') {
          if (address !== undefined) invalidDateAttributes = true
          address = source.slice(valueStart, pos)
        } else {
          if (type !== undefined) invalidDateAttributes = true
          type = source.slice(valueStart, pos)
        }
      }
      if (key === 'xmlns' || key.startsWith('xmlns:')) {
        nsOnTag++
        const binding = key === 'xmlns' ? '' : key.slice(6)
        if (!stack.length || (candidateGrid && binding === tagPrefix)) {
          // Only bounded, literal names are used here. Any legitimate alias is
          // resolved at the worksheet or the direct child's declaration.
          if (pos - valueStart > 1024) return null
          const uri = source.slice(valueStart, pos)
          if (!stack.length) rootNamespaces.set(binding, uri)
          else selfBinding = uri
        }
      }
      pos++
    }
    if (!stack.length) worksheetNamespace = rootNamespaces.get(tagPrefix)
    const grid = candidateGrid && (selfBinding ?? rootNamespaces.get(tagPrefix)) === worksheetNamespace
    if (grid) {
      if (gridStart >= 0) return null
      gridStart = start
      gridPrefix = tagPrefix ? tagPrefix + ':' : ''
    }
    // Only the ordinary, direct worksheet row/cell/value path can provide
    // dates. Namespace changes inside the skipped grid are not inferred.
    if (inGrid && local(tag) === 'row') {
      if (!rowCandidate || tag !== gridName('row') || nsOnTag || invalidDateAttributes) {
        dateAmbiguous = true
        trustedRow = false
      } else {
        if (address === undefined && !implicitRowTrusted) dateAmbiguous = true
        if (address !== undefined && !/^[1-9]\d{0,6}$/.test(address)) dateAmbiguous = true
        rowNumber = address === undefined ? rowNumber + 1 : Number(address)
        if (!Number.isSafeInteger(rowNumber) || rowNumber < 1 || rowNumber > 1048576) dateAmbiguous = true
        columnNumber = 0
        trustedRow = !empty
        // The existing reader's row split treats self-closing rows
        // differently. Explicit cell addresses stay meaningful, but a
        // subsequent implicit address cannot be proven until row closure.
        if (empty) implicitRowTrusted = false
      }
    }
    if (inGrid && local(tag) === 'c') {
      if (!dateCandidate || nsOnTag || invalidDateAttributes) {
        // The cell reader can still pick up a foreign/nested c element, so
        // every date coordinate becomes ambiguous, not just its namespace.
        dateAmbiguous = true
        if (dateCell) dateCell.invalid = true
      } else {
        dateCell = undefined
        valueStart = -1
        const explicitAddress = address !== undefined
        if (address !== undefined) {
          const position = addressParts(address)
          if (!position || position.row !== rowNumber) dateAmbiguous = true
          else columnNumber = position.column
        } else {
          if (!implicitRowTrusted || columnNumber >= 16384) dateAmbiguous = true
          else address = encodeColumn(++columnNumber) + rowNumber
          if (empty) {
            if (/r=["'][^"']*["']/.test(source.slice(start, pos))) dateAmbiguous = true
          } else implicitCellStart = start
        }
        // For explicit coordinates, the first lexical r= token must be the
        // actual address, not a lookalike in a preceding attribute.
        if (explicitAddress) {
          const token = /r=["']([^"']*)["']/.exec(source.slice(start, pos))
          if (!token || token[1] !== address) dateAmbiguous = true
        }
        // Observe every coordinate that the actual parser recognizes as a
        // Date, even an empty or differently typed duplicate. Only a unique
        // ordinary numeric/ISO cell can contribute a raw value.
        if (!dateAmbiguous && address && dates.isDateCell(address) && !empty &&
            ((type ?? 'n') === 'n' || type === 'd'))
          dateCell = { address, type: type ?? 'n', invalid: false }
      }
    }
    if (dateCell && local(tag) === 'v') {
      if (stack.length !== 4 || tag !== gridName('v') || nsOnTag || empty || dateCell.value !== undefined)
        dateCell.invalid = true
      else valueStart = pos
    }
    if (gridStart < 0 || gridEnd >= 0) {
      elements++
      attributes += attrsOnTag
      namespaces += nsOnTag
      if (elements > 16384 || elements > budget.elements || attributes > 32768
        || attributes > budget.attributes || namespaces > 256) return null
    }
    if (!empty) stack.push(tag)
    else if (grid) gridEnd = pos
  }

  if (!rootSeen || stack.length || (gridStart >= 0 && gridEnd < 0)) return null
  const size = source.length - (gridStart >= 0 ? gridEnd - gridStart : 0)
  if (size > maxPart || size > budget.characters) return null
  // Charge before DOM construction, including when the parser later rejects it.
  budget.characters -= size
  budget.elements -= elements
  budget.attributes -= attributes
  // Ambiguous source coordinates affect only extra date precision, not the
  // separately validated conditional metadata or other known cell values.
  if (dateAmbiguous) dates?.invalidateAll()
  return gridStart < 0 ? source : source.slice(0, gridStart) + source.slice(gridEnd)
}
