import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const binaries = ['dwfv-render.wasm', 'dwg-worker.js', 'libredwg-web.js', 'libredwg-web.wasm']

// CAD is staged from the installed package, even when the other asset
// groups come from a previously generated component or demo manifest.
export function withCurrentCadManifest(groups, current) {
  assert.equal(groups.filter(group => group.rendererId === 'cad').length, 1, 'Expected one CAD asset group')
  const cad = current.find(group => group.rendererId === 'cad')
  assert.ok(cad, 'Missing Core CAD asset manifest')
  return groups.map(group => group.rendererId === 'cad' ? cad : group)
}

// An older primary path may have promised explicit LICENSE and NOTICE
// entries in addition to its directory. Never compact legal material.
export async function cadCompatibilityAssets(cadDir, current, legacyRoots) {
  const declared = new Set(current.assets.map(asset => asset.defaultPath))
  const roots = new Set(legacyRoots)
  const assets = []
  const exclude = []
  const verified = new Map()
  const digest = async file => {
    const bytes = await readFile(join(cadDir, file))
    assert.ok(bytes.length, 'Empty CAD runtime entry: ' + file)
    return createHash('sha256').update(bytes).digest('hex')
  }
  for (const defaultPath of roots) {
    const version = /^wasm\/cad\/(\d+\.\d+\.\d+)\/$/.exec(defaultPath)?.[1]
    if (!version || declared.has(defaultPath)) continue
    const id = 'cad-compat-' + version.replaceAll('.', '-')
    const compatibilityFiles = {}
    assets.push({ id: id + '-directory', defaultPath, kind: 'directory', compatibilityFiles })
    for (const name of [...binaries, 'LICENSE', 'NOTICE']) {
      const path = defaultPath + name
      const binary = binaries.includes(name)
      if (!binary && !roots.has(path)) continue
      const alias = version + '/' + name
      if (!verified.has(name)) verified.set(name, await digest(name))
      assert.equal(await digest(alias), verified.get(name), 'CAD compatibility bytes differ: ' + alias)
      if (binary) {
        compatibilityFiles[name] = verified.get(name)
        exclude.push('/' + alias)
      } else {
        assets.push({ id: id + '-' + name.toLowerCase(), defaultPath: path, kind: 'license' })
      }
    }
  }
  return { assets, exclude }
}
