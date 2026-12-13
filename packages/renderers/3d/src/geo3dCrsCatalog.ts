import { authorities } from './geo3dEpsgAuthorities.js'
import { crsAliases } from './geo3dCrsAliases.generated.js'

const normalize = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
let cachedNames: Map<string, string[]> | undefined

function citationIndex() {
  if (cachedNames) return cachedNames
  const index = new Map<string, string[]>()
  const add = (name: string, code: string) => {
    const key = normalize(name)
    const codes = index.get(key)
    if (codes) codes.push(code)
    else index.set(key, [code])
  }
  for (const code of Object.keys(authorities)) add(authorities[code]![0], code)
  for (const [kind, code, name] of crsAliases) {
    const entry = authorities[code]
    if (entry && (kind !== 'projected_crs' || entry[1] === 'CRS-PROJCRS')) add(name, code)
  }
  cachedNames = index
  return index
}

/** Exact authority names/aliases only; never substring guesses or registry I/O. */
export function resolveCitedCrs(citation: string, model?: number, units?: number): string | undefined {
  const expectedKind = model === 1 ? 'CRS-PROJCRS' : model === 2 ? 'CRS-GEOGCRS' : model === 3 ? 'CRS-GCENCRS' : undefined
  if (model !== undefined && !expectedKind) return undefined
  let match: string | undefined
  const names = /[,|\0]/.test(citation) ? [citation, ...citation.split(/[,|\0]/)] : [citation]
  for (const name of names) {
    const authority = /^(?:EPSG\s*:\s*|urn:ogc:def:crs:EPSG::|https?:\/\/www\.opengis\.net\/def\/crs\/EPSG\/0\/)(\d+)$/i.exec(name.trim())
    const codes = authority ? [authority[1]!] : citationIndex().get(normalize(name))
    if (!codes) continue
    for (const code of codes) {
      const entry = authorities[code]
      if (!entry || (expectedKind && entry[1] !== expectedKind)) continue
      if (match && match !== code) throw new Error('Conflicting or ambiguous LAS CRS citation names.')
      match = code
    }
  }
  if (!match) return undefined
  const [, kind, unit] = authorities[match]!
  if (kind === 'CRS-PROJCRS' && units !== undefined) {
    const expected = ({ 9001: 'metre', 9002: 'foot', 9003: 'US survey foot' } as Record<number, string>)[units]
    if (!expected || unit !== expected) throw new Error('LAS CRS citation conflicts with its declared linear units.')
  }
  return `EPSG:${match}`
}
