import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { epsgOrigin, readEpsgLicense } from '../bin/geo3d-epsg.mjs'

const require = createRequire(import.meta.url)
const { name, version, license } = require('epsg-index/package.json')
assert.deepEqual({ name, version, license }, epsgOrigin)
const source = await readFile(require.resolve('epsg-index/all.json'))
assert.equal(createHash('sha256').update(source).digest('hex'),
  '205251acf718ff94d02c831b39f81a1048c2bddccead1905f735c5f4a26662f2',
  'Review the CRS definitions and grant before changing the registry version.')
const grant = await readEpsgLicense()
assert.deepEqual(grant, await readFile(require.resolve('epsg-index/license.md')))

const authorities = Object.create(null)
const definitions = Object.create(null)
for (const [code, entry] of Object.entries(JSON.parse(source))) {
  assert.match(code, /^\d+$/)
  assert.equal(entry.code, code)
  authorities[code] = [entry.name, entry.kind, entry.unit]
  // Preserve the offline resolver's precedence and nulls, including grid requirements.
  definitions[code] = entry.proj4 || entry.wkt
}
assert.equal(Object.keys(authorities).length, 8112)

const out = resolve(import.meta.dirname, '../dist')
await mkdir(out, { recursive: true })
// Use the native JSON parser instead of generating thousands of JS expressions.
// A known authority code needs its definition only, never the alias search index.
for (const [suffix, field, data] of [['Authorities', 'authorities', authorities], ['Definitions', 'definitions', definitions]]) {
  const header = '/*! EPSG data © IOGP, via epsg-index 2.0.0.\n' + grant.toString('utf8') + '*/\n'
  const payload = JSON.stringify(JSON.stringify(data))
  const output = header + 'export const ' + field + ' = JSON.parse(' + payload + ');\n'
  assert.ok(Buffer.byteLength(output) < 1_200_000, 'Unexpected offline registry growth: ' + field)
  await writeFile(join(out, 'geo3dEpsg' + suffix + '.js'), output)
}
