import assert from 'node:assert/strict'
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { stageInstalledPptRuntime } from '../../../components/web-full/scripts/stage-ppt-runtime.mjs'
import { stagePreparedDesignRuntime } from '../../../build-support/stage-design-runtime.mjs'
import { stageInstalledCadRuntime } from '../../../build-support/stage-cad-runtime.mjs'
import { cadCompatibilityAssets, withCurrentCadManifest } from './cad-compatibility.mjs'
import { sanitizeOfflineViewerAssetTree } from '../../../components/web-full/scripts/offline-asset-sanitize.mjs'
import { stageBuiltRetainedWorkers, stageRetainedAssetNotices, withRetainedAssetNoticeManifests } from '../../../build-support/retained-asset-notices.mjs'
import { stableAssetManifest } from '../../../build-support/stable-asset-manifest.mjs'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const packageDir = resolve(scriptDir, '..')
const workspaceRoot = resolve(packageDir, '../../..')
const packageManifest = JSON.parse(await readFile(resolve(packageDir, 'package.json'), 'utf8'))
const componentViewerDir = resolve(workspaceRoot, 'packages/components/web/viewer')
const demoDistDir = resolve(workspaceRoot, 'apps/viewer-demo/dist')
const demoPublicDir = resolve(workspaceRoot, 'apps/viewer-demo/public')
const targetDir = resolve(packageDir, 'viewer')
const manifestFilename = 'flyfish-viewer-assets.json'
const previousManifestPath = resolve(targetDir, manifestFilename)
const previousManifest = existsSync(previousManifestPath)
  ? JSON.parse(await readFile(previousManifestPath, 'utf8')) : null

const sourceDir = process.env.FILE_VIEWER_ASSET_SOURCE_DIR
  ? resolve(process.env.FILE_VIEWER_ASSET_SOURCE_DIR)
  : existsSync(resolve(componentViewerDir, manifestFilename))
    ? componentViewerDir
    : existsSync(resolve(demoDistDir, 'index.html'))
      ? demoDistDir
      : demoPublicDir

const manifestPath = resolve(sourceDir, manifestFilename)
const coreAssetsEntry = resolve(workspaceRoot, 'packages/core/dist/assets.js')
if (!existsSync(coreAssetsEntry)) throw new Error('Build @file-viewer/core before staging viewer assets.')
const coreAssets = await import(pathToFileURL(coreAssetsEntry).href)
const current = coreAssets.listFileViewerRendererAssetManifests()
const sourceGroups = existsSync(manifestPath)
  ? JSON.parse(await readFile(manifestPath, 'utf8')).rendererAssetManifests
  : current
let rendererAssetManifests = withCurrentCadManifest(sourceGroups, current)

const declaredAssets = rendererAssetManifests
  .flatMap((renderer) => renderer.assets)
  .filter((asset) => asset.target === 'public' && asset.defaultPath)
const relativePaths = new Set(declaredAssets.map((asset) => asset.defaultPath))

await rm(targetDir, { recursive: true, force: true })
await mkdir(targetDir, { recursive: true })
await stageInstalledCadRuntime(targetDir)

const validationAssets = []
for (const asset of declaredAssets) {
  const relativePath = asset.defaultPath
  const declaredSourcePath = resolve(sourceDir, relativePath)
  const targetPath = resolve(targetDir, relativePath)
  // Never overwrite a verified CAD runtime or its source offers with
  // compatibility files from a previous deployment.
  const sourcePath = asset.rendererId === 'cad' ? targetPath : declaredSourcePath
  if (!existsSync(sourcePath)) {
    validationAssets.push({
      id: asset.id,
      rendererId: asset.rendererId,
      kind: asset.kind,
      target: asset.target,
      required: asset.required,
      relativePath,
      exists: false,
      description: asset.description
    })
    if (!asset.required) {
      continue
    }
    throw new Error(`Missing staged viewer asset: ${sourcePath}`)
  }
  await mkdir(dirname(targetPath), { recursive: true })
  if (sourcePath !== targetPath) {
    await cp(sourcePath, targetPath, { recursive: true, force: true })
  }
  const pathStat = await stat(targetPath)
  const exists =
    asset.kind === 'directory' || asset.kind === 'wasm-directory'
      ? pathStat.isDirectory()
      : pathStat.isFile()
  validationAssets.push({
    id: asset.id,
    rendererId: asset.rendererId,
    kind: asset.kind,
    target: asset.target,
    required: asset.required,
    relativePath,
    exists,
    description: asset.description
  })
}

await stageBuiltRetainedWorkers(targetDir)
await stageRetainedAssetNotices(targetDir)
rendererAssetManifests = withRetainedAssetNoticeManifests(rendererAssetManifests)
await stageInstalledPptRuntime(resolve(targetDir, 'vendor/ppt'))
await stagePreparedDesignRuntime(targetDir)
await sanitizeOfflineViewerAssetTree(targetDir)

// The CLI does not export its viewer tree. Keep current and explicitly
// required paths intact. Retired routes share the unversioned runtime, but
// retain all notices, licenses and source offers in each physical directory.
async function stageCompatibilityRoots() {
  const contract = JSON.parse(await readFile(resolve(workspaceRoot, 'ecosystem/copy-assets-backward-compat.json'), 'utf8'))
  const cad = rendererAssetManifests.find(group => group.rendererId === 'cad')
  const ppt = rendererAssetManifests.find(group => group.rendererId === 'office-presentation-binary')
  const add = async (group, { id, defaultPath, kind, ...extra }) => {
    const info = await stat(resolve(targetDir, defaultPath))
    assert.ok(group && (kind === 'directory' ? info.isDirectory() : info.isFile()), 'Missing compatibility asset: ' + defaultPath)
    const asset = {
      id, rendererId: group.rendererId, kind, target: 'public', required: true,
      defaultPath, description: kind === 'directory' ? 'Compatibility directory for existing offline installations.' : 'CAD redistribution notice.',
      ...extra
    }
    group.assets.push(asset)
    validationAssets.push({
      id, rendererId: group.rendererId, kind: asset.kind, target: asset.target, required: true,
      relativePath: defaultPath, exists: true, description: asset.description
    })
  }
  if (!relativePaths.has('vendor/ppt/')) {
    await add(ppt, { id: 'ppt-compat-directory', defaultPath: 'vendor/ppt/', kind: 'directory' })
  }
  const cadDir = resolve(targetDir, 'wasm/cad')
  const { assets, exclude } = await cadCompatibilityAssets(cadDir, cad, contract.legacyFullAssetRoots)
  for (const asset of assets) await add(cad, asset)
  // Only npm payloads are compacted. Local staging, static CDN exports and
  // version-specific browser asset packs keep their ordinary physical files.
  if (exclude.length) await writeFile(resolve(cadDir, '.npmignore'), exclude.join('\n') + '\n')
}
await stageCompatibilityRoots()

const missingRequired = validationAssets.filter((asset) => asset.required && !asset.exists)
const missingOptional = validationAssets.filter((asset) => !asset.required && !asset.exists)
const generatedAt = new Date().toISOString()
const currentManifest = {
  schemaVersion: 1,
  generatedAt,
  rendererAssetManifests,
  validation: {
    valid: missingRequired.length === 0,
    checkedAt: generatedAt,
    assets: validationAssets,
    missingRequired,
    missingOptional
  }
}
const publicationManifest = stableAssetManifest(previousManifest, currentManifest)
const privateEvidenceDir = resolve(packageDir, '.build')
await mkdir(privateEvidenceDir, { recursive: true })
await writeFile(resolve(privateEvidenceDir, 'staged-asset-validation.json'), JSON.stringify({
  ...currentManifest,
  reusedPublicTimestamps: publicationManifest === previousManifest
}, null, 2) + '\n')
await writeFile(
  resolve(targetDir, manifestFilename),
  JSON.stringify(publicationManifest, null, 2) + '\n',
  'utf8'
)
await writeFile(
  resolve(targetDir, 'flyfish-viewer-manifest.json'),
  `${JSON.stringify(
    {
      name: packageManifest.name,
      version: packageManifest.version,
      kind: 'viewer-assets',
      assets: manifestFilename
    },
    null,
    2
  )}\n`,
  'utf8'
)

console.log(`[file-viewer-copy-assets] staged ${relativePaths.size} asset roots from ${sourceDir}`)
