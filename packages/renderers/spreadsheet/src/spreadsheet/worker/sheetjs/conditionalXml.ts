// Conditional formatting is optional metadata. The cell parser already owns the
// worksheet grid. Admit only bounded XML to the DOM parser; do not parse that
// grid a second time or reinterpret a partially admitted XML tree.
export interface ConditionalDomBudget {
  characters: number
  elements: number
  attributes: number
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
export function prepareConditionalXml(raw: string, worksheet: boolean, budget: ConditionalDomBudget): string | null {
  const source = raw.charAt(0) === byteOrderMark ? raw.slice(1) : raw
  if ((!worksheet && source.length > maxPart) || budget.characters <= 0) return null

  let pos = 0, elements = 0, attributes = 0, namespaces = 0
  let gridStart = -1, gridEnd = -1, rootSeen = false
  const stack: string[] = []
  const rootNamespaces = new Map<string, string>()
  let worksheetNamespace: string | undefined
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
      spaced()
      if (source[pos++] !== '>' || stack.pop() !== tag) return null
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
    let selfBinding: string | undefined
    let attrsOnTag = 0, nsOnTag = 0
    let empty = false
    for (;;) {
      spaced()
      if (source[pos] === '>') { pos++; break }
      if (source[pos] === '/' && source[pos + 1] === '>') { pos += 2; empty = true; break }
      const key = name()
      if (!key || ++attrsOnTag > 128) return null
      spaced()
      if (source[pos++] !== '=') return null
      spaced()
      const quote = source[pos++]
      if (quote !== '"' && quote !== "'") return null
      const valueStart = pos
      while (pos < source.length && source[pos] !== quote) {
        if (source[pos++] === '<') return null
      }
      if (pos >= source.length) return null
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
  return gridStart < 0 ? source : source.slice(0, gridStart) + source.slice(gridEnd)
}
