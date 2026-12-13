import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { copyFileViewerAssets } from '../dist/index.js'
import { cadCompatibilityAssets, withCurrentCadManifest } from '../scripts/cad-compatibility.mjs'

test('a stale viewer cannot select the CAD owner or drop grants from the prior primary directory', async t => {
  const cadDir = await mkdtemp(join(tmpdir(), 'viewer-cad-primary-'))
  t.after(() => rm(cadDir, { recursive: true, force: true }))
  const prior = 'wasm/cad/1.0.0/'
  const active = 'wasm/cad/1.1.0/'
  const descriptor = defaultPath => ({ rendererId: 'cad', assets: [{ defaultPath }] })
  const other = { rendererId: 'pdf', assets: [] }
  const stale = [other, descriptor(prior)]
  const primary = descriptor(active)
  const selected = withCurrentCadManifest(stale, [primary])
  assert.deepEqual(selected, [other, primary])
  assert.equal(stale[1].assets[0].defaultPath, prior)
  assert.throws(() => withCurrentCadManifest([other], [primary]), /one CAD/)
  assert.throws(() => withCurrentCadManifest(stale, []), /Missing Core/)

  const names = ['dwfv-render.wasm', 'dwg-worker.js', 'libredwg-web.js', 'libredwg-web.wasm']
  const roots = [active, prior, ...[...names, 'LICENSE', 'NOTICE'].map(name => prior + name)]
  const prepare = () => cadCompatibilityAssets(cadDir, selected[1], roots)
  await mkdir(join(cadDir, '1.0.0'))
  for (const name of [...names, 'LICENSE', 'NOTICE']) {
    await writeFile(join(cadDir, name), name)
    await writeFile(join(cadDir, '1.0.0', name), name)
  }
  const assets = await prepare()
  assert.deepEqual(assets.map(asset => asset.defaultPath), [prior, prior + 'LICENSE', prior + 'NOTICE'])
  assert.deepEqual(assets.map(asset => asset.kind), ['directory', 'license', 'license'])
  assert.deepEqual(Object.keys(assets[0].compatibilityFiles), names)
  for (const name of names) {
    assert.equal(assets[0].compatibilityFiles[name], createHash('sha256').update(name).digest('hex'))
  }
  await writeFile(join(cadDir, '1.0.0/NOTICE'), 'stale grant')
  await assert.rejects(prepare, /bytes differ: 1\.0\.0\/NOTICE/)
  await rm(join(cadDir, '1.0.0/dwg-worker.js'))
  await assert.rejects(prepare, { code: 'ENOENT' })
})

test('an installed CAD pack can omit the source zip but cannot silently change its source notice', async t => {
  const root = await mkdtemp(join(tmpdir(), 'viewer-cad-notices-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const sourceDir = join(root, 'source')
  const targetDir = join(root, 'target')
  const primary = 'wasm/cad/1.0.0/'
  const runtime = 'libredwg-web.wasm'
  const notice = 'CORRESPONDING_SOURCE_NOTICE.txt'
  const names = ['LICENSE', 'NOTICE', 'GPL-3.0.txt', notice]
  await mkdir(join(sourceDir, primary), { recursive: true })
  const assets = [
    { id: 'cad-wasm-directory', kind: 'wasm-directory', defaultPath: primary },
    { id: 'cad-legacy-libredwg-wasm', kind: 'wasm', defaultPath: 'wasm/cad/' + runtime }
  ].map(asset => ({ ...asset, rendererId: 'cad', required: true, target: 'public' }))
  await writeFile(join(sourceDir, 'flyfish-viewer-assets.json'), JSON.stringify({
    schemaVersion: 1, rendererAssetManifests: [{ rendererId: 'cad', assets }]
  }))
  for (const name of [runtime, ...names]) await writeFile(join(sourceDir, primary, name), name)
  await writeFile(join(sourceDir, 'wasm/cad', runtime), runtime)
  const copy = () => copyFileViewerAssets({ sourceDir, targetDir })
  await copy()
  for (const name of names) assert.equal(await readFile(join(targetDir, 'wasm/cad', name), 'utf8'), name)
  await assert.rejects(readFile(join(targetDir, 'wasm/cad/CORRESPONDING_SOURCE.zip')), { code: 'ENOENT' })
  await writeFile(join(sourceDir, 'wasm/cad', notice), 'mismatched')
  await assert.rejects(copy, /CAD.*differ/)
  assert.equal(await readFile(join(targetDir, 'wasm/cad', notice), 'utf8'), notice)
  await rm(join(sourceDir, 'wasm/cad', notice))
  await rm(join(sourceDir, primary, notice))
  await assert.rejects(copy, /Missing CAD/)
})

test('CAD selection preserves older static routes, keeps attribution, and owns only its copies', async t => {
  const targetDir = await mkdtemp(join(tmpdir(), 'viewer-aliases-'))
  t.after(() => rm(targetDir, { recursive: true, force: true }))
  const copy = () => copyFileViewerAssets({ targetDir, rendererIds: ['cad'] })
  await copy()
  const receipt = () => readFile(join(targetDir, 'file-viewer-copy-assets.receipt.json'), 'utf8')
  const first = await receipt()
  const { files } = JSON.parse(first)
  const manifest = JSON.parse(await readFile(join(targetDir, 'flyfish-viewer-assets.json'), 'utf8'))
  const cad = manifest.rendererAssetManifests.find(group => group.rendererId === 'cad')
  const current = cad.assets.find(asset => asset.id === 'cad-wasm-directory').defaultPath
  assert.match(current, /^wasm\/cad\/\d+\.\d+\.\d+\/$/)
  for (const name of ['LICENSE', 'NOTICE', 'GPL-3.0.txt', 'CORRESPONDING_SOURCE_NOTICE.txt']) {
    const path = 'wasm/cad/' + name
    const entry = files.find(file => file.path === path)
    assert.ok(entry, path)
    assert.deepEqual(entry.copyGroups, ['cad'])
    const bytes = await readFile(join(targetDir, path))
    assert.equal(entry.sha256, createHash('sha256').update(bytes).digest('hex'))
    assert.ok(bytes.equals(await readFile(join(targetDir, current, name))))
  }
  for (const name of ['dwfv-render.wasm', 'dwg-worker.js', 'libredwg-web.js', 'libredwg-web.wasm']) {
    const expected = await readFile(join(targetDir, 'wasm/cad', name))
    for (const version of new Set(['0.8.0', '0.8.1', '0.8.3', '0.8.4', current.split('/')[2]])) {
      const path = 'wasm/cad/' + version + '/' + name
      const bundled = await readFile(new URL('../viewer/' + path, import.meta.url))
      assert.deepEqual(bundled, expected, `direct-copy consumer: ${path}`)
      const entry = files.find(file => file.path === path)
      assert.ok(entry, path)
      assert.deepEqual(entry.copyGroups, ['cad'])
      assert.equal(entry.sha256, createHash('sha256').update(expected).digest('hex'))
      assert.ok(expected.equals(await readFile(join(targetDir, path))), path)
    }
  }
  for (const version of ['0.8.1', '0.8.3']) {
    for (const name of ['CORRESPONDING_SOURCE_NOTICE.txt', 'GPL-3.0.txt', 'LICENSE', 'NOTICE']) {
      assert.ok((await readFile(join(targetDir, 'wasm/cad', version, name))).length)
    }
  }
  await copy()
  assert.equal(await receipt(), first)
  const modified = join(targetDir, 'wasm/cad/0.8.1/libredwg-web.wasm')
  await writeFile(modified, 'host change')
  await assert.rejects(copy, /modified|conflict/i)
  assert.equal(await readFile(modified, 'utf8'), 'host change')
  assert.equal(await receipt(), first)
})
