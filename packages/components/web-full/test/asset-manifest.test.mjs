import assert from 'node:assert/strict'
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import * as webNode from '../../web/dist/node.js'
import { assertFullAssetDependencies, resolveFullAssetSources } from '../scripts/full-asset-dependencies.mjs'
import { PPT_RUNTIME_REQUIRED_FILES, PPT_RUNTIME_VERSION } from '../scripts/ppt-runtime-integrity.mjs'
import { stagePptRuntimeFrom } from '../scripts/stage-ppt-runtime.mjs'
import { fullAssetStagers, stageFullViewerAssets } from '../scripts/stage-full-assets.mjs'
import { packagedWorkers } from '../scripts/packaged-workers.mjs'
import { loadRendererModule } from '../scripts/renderer-imports.mjs'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pptPackageDir = dirname(createRequire(import.meta.url).resolve('@file-viewer/ppt/package.json'))
const manifestFilename = 'flyfish-viewer-assets.json'

test('Full renderers share in-flight modules by URL and version, and retry a failed script', async () => {
  const scripts = []
  const ownerDocument = {
    createElement: () => ({ remove() { this.removed = true } }),
    head: { appendChild: tag => scripts.push(tag) }
  }
  const owner = {
    ownerDocument, src: 'https://viewer.invalid/dist/drawing.iife.js',
    nonce: 'test-only', crossOrigin: 'anonymous', referrerPolicy: 'no-referrer'
  }
  const second = { ...owner, src: 'https://viewer.invalid/dist/text.iife.js' }
  const load = (tag, channel = 'a/') => loadRendererModule(tag, channel, 'mermaid.js')
  const first = load(owner)
  assert.equal(load(second), first)
  assert.equal(scripts.length, 1)
  assert.equal(scripts[0].nonce, owner.nonce)
  assert.equal(scripts[0].crossOrigin, owner.crossOrigin)
  assert.equal(scripts[0].referrerPolicy, owner.referrerPolicy)
  scripts[0].onerror({ type: 'error' })
  await assert.rejects(first, /Cannot load compatible/)
  assert.equal(scripts[0].removed, true)

  const requests = [load(second), load(owner, 'b/'), load({ ...owner, src: 'https://viewer.invalid/other/drawing.iife.js' })]
  assert.equal(scripts.length, 4)
  for (const [i, script] of scripts.slice(1).entries()) {
    script[Symbol.for((i === 1 ? 'b/' : 'a/') + 'mermaid.js')] = { id: i }
    script.onload({ type: 'load' })
  }
  assert.deepEqual(await Promise.all(requests), [{ id: 0 }, { id: 1 }, { id: 2 }])
  assert.equal(load(owner), requests[0])
  assert.ok(scripts.every(script => script.removed))
})

test('Full IIFE redirects only the exact PPTX and libarchive Worker fallbacks and verifies the shipped bytes', async t => {
  const dist = await mkdtemp(join(tmpdir(), 'web-full-workers-'))
  t.after(() => rm(dist, { recursive: true, force: true }))
  const renderers = resolve(packageDir, '../../renderers')
  const archive = createRequire(join(renderers, 'archive/package.json')).resolve('libarchive.js')
  const workers = packagedWorkers(packageDir)
  assert.equal(workers.plugin('cad'), undefined)
  const build = { error(message) { throw new Error(message) } }
  for (const [key, entry, path, target] of [
    ['presentation', join(renderers, 'pptx/dist/worker.js'), './worker/pptx.worker.js', 'vendor/pptx/pptx.worker.js'],
    ['archive', archive, './worker-bundle.js', 'vendor/libarchive/worker-bundle.js']
  ]) {
    const plugin = workers.plugin(key)
    const source = await readFile(entry, 'utf8')
    assert.equal(plugin.transform(source, entry + '.other'), undefined)
    const other = "new URL('./unrelated.js', import.meta.url)"
    assert.equal(plugin.transform(other, entry), other)
    assert.throws(() => plugin.buildEnd.call(build), /found 0/)
    const result = plugin.transform(source, entry)
    assert.ok(result.includes(`new URL('../${target}', fileViewerRendererScript.src)`))
    plugin.buildEnd.call(build)
    plugin.transform(source, entry)
    assert.throws(() => plugin.buildEnd.call(build), /found 2/)
    assert.doesNotThrow(() => plugin.buildEnd.call(build, new Error('original error')))

    const staged = join(dist, target)
    await mkdir(dirname(staged), { recursive: true })
    await assert.rejects(workers.verify(dist), { code: 'ENOENT' })
    await writeFile(staged, 'corrupt')
    await assert.rejects(workers.verify(dist), new RegExp(`differs from the ${key} fallback`))
    await cp(resolve(dirname(entry), path), staged)
  }
  await workers.verify(dist)
})

const quiet = async run => {
  const log = console.log
  console.log = () => {}
  try { return await run() } finally { console.log = log }
}

// Every path the fixture touches lives inside one fresh temp directory made of
// copied or generated files; nothing is linked back into the workspace, so the
// recursive cleanup cannot reach repository files.
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'web-full-asset-manifest-'))
  t.after(async () => {
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep), 'Fixture root must stay in the temp directory')
    assert.ok(!(await lstat(root)).isSymbolicLink())
    await rm(root, { recursive: true, force: true })
  })
  const targetPackage = join(root, 'web-full')
  const source = join(root, 'viewer-assets')
  const dist = join(targetPackage, 'dist')
  const installedPpt = join(root, 'installed/@file-viewer/ppt')
  await mkdir(targetPackage, { recursive: true })
  await cp(join(packageDir, 'package.json'), join(targetPackage, 'package.json'))
  const packageManifest = JSON.parse(await readFile(join(targetPackage, 'package.json'), 'utf8'))
  for (const name of ['@file-viewer/assets-cad', '@file-viewer/assets-drawing', '@file-viewer/assets-design']) {
    const directory = join(targetPackage, 'node_modules', name)
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, 'package.json'), JSON.stringify({ name, version: packageManifest.version, exports: { './package.json': './package.json', './asset-pack': './viewer/file-viewer-asset-pack.json' } }))
    await mkdir(join(directory, 'viewer'))
    const rendererId = name.endsWith('design') ? 'indesign-idml-design' : name.slice('@file-viewer/assets-'.length)
    await writeFile(join(directory, 'viewer/file-viewer-asset-pack.json'), JSON.stringify({
      schemaVersion: 1, packageName: name, packageVersion: packageManifest.version,
      copyGroups: [rendererId], rendererAssetManifests: [{ rendererId, assets: [] }]
    }))
  }

  // Demo/source asset tree: one placeholder per declared asset.
  const validation = await webNode.validateViewerAssets({ sourceDir: source })
  for (const asset of validation.assets) {
    const path = join(source, asset.relativePath)
    if (asset.kind === 'directory' || asset.kind === 'wasm-directory') {
      await mkdir(path, { recursive: true })
    } else {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, `asset:${asset.relativePath}\n`)
    }
  }
  // A stale demo copy of the PPT runtime that must be replaced by the installed package.
  await mkdir(join(source, 'vendor/ppt'), { recursive: true })
  await writeFile(join(source, 'vendor/ppt/ppt-native.wasm'), 'stale demo wasm copy')

  // Copy the byte-pinned public package into the isolated installed-package fixture.
  const writePpt = async version => {
    await rm(installedPpt, { recursive: true, force: true })
    await cp(pptPackageDir, installedPpt, { recursive: true })
    if (version !== PPT_RUNTIME_VERSION) {
      const manifestPath = join(installedPpt, 'package.json')
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
      await writeFile(manifestPath, JSON.stringify({ ...manifest, version }))
    }
  }
  await writePpt(PPT_RUNTIME_VERSION)

  // The presentation renderer bundle that must not embed the PPT runtime.
  await mkdir(join(dist, 'renderers'), { recursive: true })
  await writeFile(join(dist, 'renderers/presentation.iife.js'), '/* presentation bundle fixture */\n')

  const calls = []
  const noticeManifest = { rendererId: 'retained-notices-fixture', assets: [] }
  const stagers = {
    ...fullAssetStagers,
    // Real copy + integrity verification, from the fixture package instead of node_modules.
    stagePptRuntime: async target => { calls.push(['ppt', target]); return stagePptRuntimeFrom(installedPpt, target) },
    stageDesignRuntime: async out => {
      calls.push(['design', out])
      await mkdir(join(out, 'vendor/design'), { recursive: true })
      await writeFile(join(out, 'vendor/design/runtime-fixture.txt'), 'design runtime fixture\n')
    },
    stageCadRuntime: async out => {
      calls.push(['cad', out])
      await mkdir(join(out, 'wasm/cad'), { recursive: true })
      await writeFile(join(out, 'wasm/cad/runtime-fixture.txt'), 'cad runtime fixture\n')
    },
    stageBuiltWorkers: async out => { calls.push(['workers', out]) },
    stageRetainedNotices: async (out, options) => {
      calls.push(['notices', out, options])
      await writeFile(join(out, 'THIRD_PARTY_LICENSES.assets.json'), '{"fixture":true}\n')
    },
    withNoticeManifests: manifests => { calls.push(['notice-manifests']); return [...manifests, noticeManifest] },
    withNoticeValidation: async (validation, manifests) => {
      calls.push(['notice-validation', manifests.includes(noticeManifest)])
      return validation
    }
  }
  return {
    root, source, dist, targetPackage, installedPpt, writePpt, calls, stagers,
    stage: () => quiet(() => stageFullViewerAssets({
      packageDir: targetPackage, outDir: dist, packageManifest, webNode,
      assetSourceCandidates: [source], stagers
    }))
  }
}

test('a stale installed PPT package cannot enter the Full asset tree', async t => {
  const f = await fixture(t)
  await f.writePpt('0.3.4')
  await assert.rejects(f.stage(), /PPT runtime bytes differ from the frozen npm package: package\.json/)
  assert.deepEqual(f.calls.map(call => call[0]), ['ppt'])
})

test('bootstrap without a manifest produces valid, portable metadata for the final asset tree', async t => {
  const f = await fixture(t)
  const textAsset = 'vendor/sanitization-fixture.js'
  const originalText = "const fallback = 'https://cdn.jsdelivr.net/example'\n"
  await writeFile(join(f.source, textAsset), originalText)
  await f.stage()
  const manifestText = await readFile(join(f.dist, manifestFilename), 'utf8')
  const manifest = JSON.parse(manifestText)
  assert.equal(manifest.schemaVersion, 1)
  assert.equal(manifest.validation.valid, true)
  assert.deepEqual(manifest.validation.missingRequired, [])
  assert.ok(manifest.rendererAssetManifests.length > 0)
  assert.equal(manifestText.includes(f.root), false)
  const current = await webNode.validateViewerAssets({ sourceDir: f.dist })
  assert.deepEqual(manifest.validation.assets, webNode.toViewerAssetManifestValidation(current).assets)
  const packageManifest = JSON.parse(await readFile(join(f.dist, 'flyfish-viewer-manifest.json'), 'utf8'))
  assert.equal(packageManifest.assets, manifestFilename)
  // The installed runtime replaced the stale demo copy byte-for-byte.
  for (const file of PPT_RUNTIME_REQUIRED_FILES) {
    assert.deepEqual(await readFile(join(f.dist, 'vendor/ppt', file)), await readFile(join(f.installedPpt, file)))
  }
  await assert.rejects(readFile(join(f.dist, 'vendor/ppt/ppt-native.wasm')), { code: 'ENOENT' })
  assert.equal(
    await readFile(join(f.dist, textAsset), 'utf8'),
    "const fallback = 'file-viewer-offline-cdn/example'\n"
  )
  assert.equal(await readFile(join(f.source, textAsset), 'utf8'), originalText)
  assert.equal(await readFile(join(f.dist, '.npmignore'), 'utf8'), '/vendor/drawio/\n/wasm/cad/\n/vendor/design/\n')
})

test('runtime and legal stagers run in order and their notices reach the manifest', async t => {
  const f = await fixture(t)
  await f.stage()
  assert.deepEqual(f.calls.map(call => call[0]), ['ppt', 'design', 'cad', 'workers', 'notices', 'notice-manifests', 'notice-validation'])
  assert.equal(f.calls[0][1], join(f.dist, 'vendor/ppt'))
  const [, noticeRoot, noticeOptions] = f.calls[4]
  assert.equal(noticeRoot, f.dist)
  const version = JSON.parse(await readFile(join(f.targetPackage, 'package.json'), 'utf8')).version
  assert.deepEqual(noticeOptions.externalAssetOwners.map(owner => [owner.prefix, owner.packageName, owner.version]), [
    ['vendor/drawio/', '@file-viewer/assets-drawing', version],
    ['wasm/cad/', '@file-viewer/assets-cad', version],
    ['vendor/design/', '@file-viewer/assets-design', version]
  ])
  assert.equal(f.calls[6][1], true, 'Notice validation must see the notice-extended manifests')
  assert.equal(await readFile(join(f.dist, 'THIRD_PARTY_LICENSES.assets.json'), 'utf8'), '{"fixture":true}\n')
  assert.equal(await readFile(join(f.dist, 'wasm/cad/runtime-fixture.txt'), 'utf8'), 'cad runtime fixture\n')
  assert.equal(await readFile(join(f.dist, 'vendor/design/runtime-fixture.txt'), 'utf8'), 'design runtime fixture\n')
  const manifest = JSON.parse(await readFile(join(f.dist, manifestFilename), 'utf8'))
  assert.ok(manifest.rendererAssetManifests.some(item => item.rendererId === 'retained-notices-fixture'))
  const evidence = JSON.parse(await readFile(join(f.targetPackage, '.build/full-assets-validation.json'), 'utf8'))
  assert.equal(evidence.validation.valid, true)
})

test('the production asset stage preserves complete bundle legal bytes and still localizes runtime URLs', async t => {
  const f = await fixture(t)
  const original = await readFile(new URL('../../../renderers/image/THIRD_PARTY_NOTICES.md', import.meta.url))
  const notice = join(f.dist, 'THIRD_PARTY_LICENSES.txt')
  const runtime = join(f.dist, 'renderers/runtime-fallback.js')
  await writeFile(notice, original)
  await writeFile(runtime, "fetch('https://api.github.com/repos/owner/runtime')")
  await f.stage()
  assert.deepEqual(await readFile(notice), original)
  assert.doesNotMatch(await readFile(runtime, 'utf8'), /https:\/\/api\.github\.com/)
})

test('source metadata is regenerated from the packaged files', async t => {
  const f = await fixture(t)
  await writeFile(join(f.source, manifestFilename), JSON.stringify({
    schemaVersion: 1, generatedAt: 'stale', rendererAssetManifests: [],
    validation: { valid: false, assets: [], missingRequired: ['stale'] }
  }))
  await f.stage()
  const manifest = JSON.parse(await readFile(join(f.dist, manifestFilename), 'utf8'))
  assert.equal(manifest.validation.valid, true)
  assert.ok(manifest.validation.assets.length > 0)
  assert.notEqual(manifest.generatedAt, 'stale')
})

test('a missing required non-PPT asset fails the build with its path', async t => {
  const f = await fixture(t)
  const asset = (await webNode.validateViewerAssets({ sourceDir: f.source })).assets.find(
    item => item.required && item.rendererId === 'pdf' && item.kind === 'worker'
  )
  assert.ok(asset)
  await rm(join(f.source, asset.relativePath))
  await assert.rejects(f.stage(), error => error.message.includes(asset.relativePath))
})

test('stale dist assets cannot hide a source tree missing required WASM', async t => {
  const f = await fixture(t)
  await cp(join(f.source, 'wasm'), join(f.dist, 'wasm'), { recursive: true })
  await rm(join(f.source, 'wasm'), { recursive: true })
  await assert.rejects(f.stage(), /missing required resources:.*wasm\//)
})

test('a build without a viewer asset source fails explicitly', async t => {
  const f = await fixture(t)
  await rm(f.source, { recursive: true })
  await assert.rejects(f.stage(), /Missing viewer asset source/)
  assert.deepEqual(f.calls, [])
})

test('the build uses the production stagers', () => {
  assert.equal(Object.isFrozen(fullAssetStagers), true)
  assert.deepEqual(Object.keys(fullAssetStagers).sort(), [
    'assertAssetDependencies', 'stageBuiltWorkers', 'stageCadRuntime', 'stageDesignRuntime', 'stagePptRuntime',
    'stageRetainedNotices', 'withNoticeManifests', 'withNoticeValidation'
  ])
})

test('exact installed asset versions work in workspace, exported and local tarball builds', async t => {
  const f = await fixture(t)
  const packageJsonPath = join(f.targetPackage, 'package.json')
  const manifest = JSON.parse(await readFile(packageJsonPath, 'utf8'))
  for (const spec of [`workspace:${manifest.version}`, manifest.version, 'file:./candidate.tgz']) {
    const candidate = { ...manifest, dependencies: { ...manifest.dependencies, '@file-viewer/assets-cad': spec, '@file-viewer/assets-drawing': spec } }
    await assertFullAssetDependencies(candidate, packageJsonPath)
  }
})

test('an open asset range or a mismatched installed tarball cannot weaken version ownership', async t => {
  const f = await fixture(t)
  const packageJsonPath = join(f.targetPackage, 'package.json')
  const manifest = JSON.parse(await readFile(packageJsonPath, 'utf8'))
  await assert.rejects(assertFullAssetDependencies({ ...manifest, dependencies: { ...manifest.dependencies, '@file-viewer/assets-cad': `^${manifest.version}` } }, packageJsonPath), /must match the full package version/)
  manifest.dependencies['@file-viewer/assets-cad'] = 'file:./mismatched.tgz'
  await writeFile(join(f.targetPackage, 'node_modules/@file-viewer/assets-cad/package.json'), JSON.stringify({ name: '@file-viewer/assets-cad', version: '0.0.0', exports: { './package.json': './package.json' } }))
  await assert.rejects(assertFullAssetDependencies(manifest, packageJsonPath), /assets-cad@0.0.0 must match/)
})

test('the copier resolves actual asset-pack groups and rejects stale or duplicate owners', async t => {
  const f = await fixture(t)
  const packageJsonPath = join(f.targetPackage, 'package.json')
  const manifest = JSON.parse(await readFile(packageJsonPath, 'utf8'))
  const sources = await resolveFullAssetSources(manifest, packageJsonPath)
  assert.deepEqual(Object.keys(sources).sort(), ['cad', 'drawing', 'indesign-idml-design'])
  assert.equal(sources['indesign-idml-design'], await realpath(join(f.targetPackage, 'node_modules/@file-viewer/assets-design/viewer')))
  const path = join(sources['indesign-idml-design'], 'file-viewer-asset-pack.json')
  const pack = JSON.parse(await readFile(path, 'utf8'))
  await writeFile(path, JSON.stringify({ ...pack, packageVersion: '0.0.0' }))
  await assert.rejects(resolveFullAssetSources(manifest, packageJsonPath), /Asset pack version mismatch/)
  await writeFile(path, JSON.stringify({ ...pack, copyGroups: ['cad'], rendererAssetManifests: [{ rendererId: 'cad', assets: [] }] }))
  await assert.rejects(resolveFullAssetSources(manifest, packageJsonPath), /Duplicate or invalid asset group: cad/)
})
