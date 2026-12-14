import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export const epsgOrigin = Object.freeze({ name: 'epsg-index', version: '2.0.0', license: 'ISC' })

export async function readEpsgLicense() {
  const bytes = await readFile(new URL('../licenses/epsg-index-license.md', import.meta.url))
  if (createHash('sha256').update(bytes).digest('hex') !== 'fa85b6d0b437b979895fbe5d73ff50cf62c593a51063556678244e5508720df1') {
    throw new Error('The bundled epsg-index license does not match the original.')
  }
  return bytes
}
