import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cp, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { resolveWorkspaceAsset } from './public-asset-mirror.mjs'
import { stageSharedAssetAttribution } from './shared-asset-attribution.mjs'
import { CAD_INTEGRATION_SOURCE, CAD_NATIVE_CORRESPONDING_SOURCES } from './cad-source-offer.mjs'

test('copied PDF CMap grants bind to the actual canonical payload; altered payload fails', async t => {
  const target = await mkdtemp(join(tmpdir(), 'file-viewer-material-binding-'))
  t.after(() => rm(target, { recursive: true, force: true }))
  const source = resolve(import.meta.dirname, '../renderers/pdf/dist/vendor/pdfjs/cmaps')
  const cmaps = join(target, 'vendor/pdf/cmaps')
  await mkdir(cmaps, { recursive: true })
  for (const name of ['LICENSE', 'Adobe-GB1-UCS2.bcmap']) await cp(join(source, name), join(cmaps, name))
  const receipt = await stageSharedAssetAttribution(target)
  assert.equal(receipt.materials[0].declaredLicense, 'BSD-3-Clause')
  assert.deepEqual(receipt.materials[0].runtimePaths, ['vendor/pdf/cmaps/Adobe-GB1-UCS2.bcmap'])
  await writeFile(join(cmaps, 'Adobe-GB1-UCS2.bcmap'), 'Different code must not inherit an unrelated original grant')
  await assert.rejects(stageSharedAssetAttribution(target), /differs from its canonical owner/)
})

test('PDF CJK attribution follows the installed renderer dependency, not a stale grant version', async t => {
  const renderer = resolve(import.meta.dirname, '../renderers/pdf/package.json')
  const name = '@fontsource-variable/noto-sans-sc'
  const installed = createRequire(renderer).resolve(name + '/package.json')
  const pkg = JSON.parse(await readFile(installed))
  assert.equal(pkg.name, name)
  assert.equal(JSON.parse(await readFile(renderer)).dependencies[name], pkg.version)
  const source = dirname(installed)
  const target = await mkdtemp(join(tmpdir(), 'file-viewer-pdf-font-'))
  t.after(() => rm(target, { recursive: true, force: true }))
  const fonts = join(target, 'vendor/pdf/fonts')
  const license = join(fonts, 'OFL-1.1.txt')
  await mkdir(fonts, { recursive: true })
  await cp(join(source, 'LICENSE'), license)
  await cp(join(source, 'files'), join(fonts, 'files'), { recursive: true })
  const files = (await readdir(join(source, 'files'))).filter(name => name.endsWith('.woff2')).sort()
  assert.ok(files.length > 0)
  const receipt = await stageSharedAssetAttribution(target)
  const [grant] = receipt.materials
  assert.equal(grant.component, 'Noto Sans SC@' + pkg.version)
  assert.equal(grant.source, 'https://www.npmjs.com/package/' + name + '/v/' + pkg.version)
  assert.equal(grant.declaredLicense, pkg.license)
  assert.deepEqual(grant.runtimePaths, files.map(file => 'vendor/pdf/fonts/files/' + file))
  await writeFile(license, 'Changed font license')
  await assert.rejects(stageSharedAssetAttribution(target), /PDF CJK font grant/)
  await rm(license)
  await assert.rejects(stageSharedAssetAttribution(target), /PDF CJK font grant/)
})

test('generated provenance remains informational and the original Atlassian restrictions remain explicit', async () => {
  const registry = JSON.parse(await readFile(new URL('./licenses/asset-family-materials.json', import.meta.url)))
  assert.equal(registry.materials.length, 58)
  for (const entry of registry.materials.filter(entry => entry.kind.startsWith('generated-'))) assert.equal(entry.declaredLicense, null)
  const restricted = registry.materials.filter(entry => entry.kind === 'original-restricted-grant')
  assert.equal(restricted.length, 2)
  assert.ok(restricted.every(entry => entry.declaredLicense === 'LicenseRef-Drawio-Atlassian-Restricted'))
})

test('the established Full asset split names exact owners without claiming their files are inside the package', async t => {
  const target = await mkdtemp(join(tmpdir(), 'file-viewer-delegated-materials-'))
  t.after(() => rm(target, { recursive: true, force: true }))
  const drawio = join(target, 'vendor/drawio')
  await mkdir(drawio, { recursive: true })
  await cp(resolveWorkspaceAsset(resolve(import.meta.dirname, '../..'), 'third_party/drawio/LICENSE'), join(drawio, 'LICENSE'))
  await writeFile(join(drawio, 'outside-this-npm-package.js'), 'delegated to the existing asset owner')
  const owner = { prefix: 'vendor/drawio/', packageName: '@file-viewer/assets-drawing', version: '3.2.0', inventoryPath: 'viewer/THIRD_PARTY_LICENSES.assets.json' }
  const receipt = await stageSharedAssetAttribution(target, { externalAssetOwners: [owner] })
  assert.deepEqual(receipt.externalAssetOwners, [owner])
  assert.deepEqual(receipt.materials, [])
  assert.deepEqual(receipt.runtimeFiles, [])
  await assert.rejects(stageSharedAssetAttribution(target, { externalAssetOwners: [{ ...owner, prefix: 'vendor/pdf/' }] }), /established Full asset split/)
  const design = { ...owner, prefix: 'vendor/design/', packageName: '@file-viewer/assets-design' }
  await mkdir(join(target, 'vendor/design'), { recursive: true })
  await writeFile(join(target, 'vendor/design/paged_introspect_wasm_bg.wasm'), 'delegated to the exact-version design owner')
  const withDesign = await stageSharedAssetAttribution(target, { externalAssetOwners: [owner, design] })
  assert.deepEqual(withDesign.externalAssetOwners, [owner, design])
  assert.deepEqual(withDesign.runtimeFiles, [])
  await assert.rejects(stageSharedAssetAttribution(target, { externalAssetOwners: [{ ...design, packageName: '@file-viewer/assets-drawing' }] }), /AssertionError/)
})

test('a modified CAD grant cannot silently disappear from the attribution receipt', async t => {
  const root = await mkdtemp(join(tmpdir(), 'file-viewer-cad-grant-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cad = join(root, 'wasm/cad/0.8.1')
  await mkdir(cad, { recursive: true })
  for (const filename of ['LICENSE', 'NOTICE']) {
    const file = join(cad, filename)
    await writeFile(file, 'unexpected vendor file')
    await assert.rejects(stageSharedAssetAttribution(root), /CAD (LICENSE|NOTICE) changed/)
    await rm(file)
  }
})

test('separate native CAD bindings retain their GPL text and independent AGPL owner grant', async t => {
  const target = await mkdtemp(join(tmpdir(), 'file-viewer-cad-materials-'))
  t.after(() => rm(target, { recursive: true, force: true }))
  const cad = join(target, 'wasm/cad')
  await mkdir(cad, { recursive: true })
  for (const file of ['LICENSE', 'NOTICE', 'GPL-3.0.txt', 'libredwg-web.wasm', 'dwfv-render.wasm']) {
    await cp(resolve(import.meta.dirname, '../../apps/viewer-demo/public/wasm/cad', file), join(cad, file))
  }
  const receipt = await stageSharedAssetAttribution(target)
  const gpl = receipt.materials.find(item => item.path.endsWith('/GPL-3.0.txt'))
  assert.equal(gpl.declaredLicense, 'GPL-3.0-only')
  assert.deepEqual(gpl.runtimePaths, ['wasm/cad/libredwg-web.wasm'])
  const owner = receipt.materials.find(item => item.path.endsWith('/LICENSE'))
  assert.equal(owner.declaredLicense, 'AGPL-3.0-only')
  assert.ok(owner.runtimePaths.includes('wasm/cad/dwfv-render.wasm'))
  const origin = CAD_NATIVE_CORRESPONDING_SOURCES.find(source => source.npm?.name === '@flyfish-dev/cad-viewer')
  for (const record of [owner, receipt.materials.find(item => item.path.endsWith('/NOTICE'))]) {
    assert.equal(record.component, '@flyfish-dev/cad-viewer@' + CAD_INTEGRATION_SOURCE.cadVersion)
    assert.equal(record.source, 'https://github.com/flyfish-dev/cad-viewer/tree/' + origin.url.split('/').pop())
  }
  const aliases = ['0.8.0', '0.8.1', '0.8.3']
  for (const version of aliases) {
    const aliasDir = join(cad, version)
    await mkdir(aliasDir)
    await cp(join(cad, 'GPL-3.0.txt'), join(aliasDir, 'GPL-3.0.txt'))
    await cp(join(cad, 'libredwg-web.wasm'), join(aliasDir, 'libredwg-web.wasm'))
  }
  const compatible = await stageSharedAssetAttribution(target)
  const primary = receipt.runtimeFiles.find(item => item.path === 'wasm/cad/libredwg-web.wasm')
  for (const version of aliases) {
    const alias = compatible.runtimeFiles.find(item => item.path === `wasm/cad/${version}/libredwg-web.wasm`)
    assert.equal(alias.sourceSha256, primary.sha256)
    assert.equal(alias.sourceSha256, alias.sha256)
    const aliasFile = join(cad, version, 'libredwg-web.wasm')
    await writeFile(aliasFile, 'This does not match the canonical CAD WASM')
    await assert.rejects(stageSharedAssetAttribution(target), /differs from its canonical owner/)
    await cp(join(cad, 'libredwg-web.wasm'), aliasFile)
  }
})
