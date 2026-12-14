import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { offlineEpsgDefinition } from '../dist/geo3dCrsDefinition.js'
import { resolveCitedCrs } from '../dist/geo3dCrsCatalog.js'

test('the installed Geo3D viewer needs no source registry and preserves every authority entry', async () => {
  const require = createRequire(import.meta.url)
  const upstream = require('epsg-index/all.json')
  const manifest = require('../package.json')
  assert.equal(manifest.dependencies['epsg-index'], undefined)
  assert.equal(manifest.devDependencies['epsg-index'], '2.0.0')
  const { definitions } = await import('../dist/geo3dEpsgDefinitions.js')
  const { authorities } = await import('../dist/geo3dEpsgAuthorities.js')
  const codes = Object.keys(upstream)
  assert.equal(codes.length, 8112)
  assert.deepEqual(Object.keys(authorities), codes)
  assert.deepEqual(Object.keys(definitions), codes)
  for (const code of codes) {
    const { name, kind, unit, proj4, wkt } = upstream[code]
    assert.deepEqual(authorities[code], [name, kind, unit], code)
    assert.equal(definitions[code], proj4 || wkt, code)
    const id = 'EPSG:' + code
    assert.equal(resolveCitedCrs(id), id)
    if (/\+nadgrids=(?!@?null(?:\s|$))/.test(proj4 || wkt)) {
      assert.throws(() => offlineEpsgDefinition(id), /offline datum grids/)
    } else assert.equal(offlineEpsgDefinition(id), proj4 || wkt, code)
  }
  const included = await readFile(new URL('../licenses/epsg-index-license.md', import.meta.url))
  assert.deepEqual(included, await readFile(require.resolve('epsg-index/license.md')))
})

test('authority aliases and canonical names resolve beyond one country or sample', () => {
  for (const name of ['ETRS89 / Poland CS2000 zone 6', 'ETRF2000-PL / CS2000/18', 'PL-2000/18'])
    assert.equal(resolveCitedCrs(`WGS84, WGS84, ${name}`, 1, 9001), 'EPSG:2177')
  assert.equal(resolveCitedCrs('RGF93 / Lambert-93', 1, 9001), 'EPSG:2154')
  assert.match(offlineEpsgDefinition('EPSG:2177'), /\+proj=tmerc/)
  assert.match(offlineEpsgDefinition('EPSG:2154'), /\+proj=lcc/)
})

test('citation authority identifiers are exact, offline and constrained by model', () => {
  for (const name of ['EPSG:2177', 'urn:ogc:def:crs:EPSG::2177', 'https://www.opengis.net/def/crs/EPSG/0/2177'])
    assert.equal(resolveCitedCrs(name, 1, 9001), 'EPSG:2177')
  assert.equal(resolveCitedCrs('EPSG:2177 extra', 1, 9001), undefined)
  assert.equal(resolveCitedCrs('WGS84', 1, 9001), undefined)
  assert.equal(resolveCitedCrs('EPSG:2177', 2), undefined)
  assert.equal(resolveCitedCrs('EPSG:999999999', 1), undefined)
})

test('ambiguous names, conflicting units and uninstalled grids fail explicitly', () => {
  assert.throws(() => resolveCitedCrs('EPSG:2177, EPSG:2154', 1, 9001), /ambiguous/)
  assert.throws(() => resolveCitedCrs('EPSG:2177', 1, 9002), /units/)
  assert.throws(() => resolveCitedCrs('EPSG:2177', undefined, 9002), /units/)
  assert.throws(() => resolveCitedCrs('EPSG:2177', 1, 32767), /units/)
  assert.throws(() => offlineEpsgDefinition('EPSG:27700'), /offline datum grids/)
})
