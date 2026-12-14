import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { access, cp, lstat, mkdir, readFile, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import {
  projectPdfJsRuntime,
  pdfJsRuntimeIsolationTransform,
} from './pdfjs-runtime-transform.mjs'
import {
  pdfJsAssetDirectories,
  pdfJsProvenanceSchemaVersion,
  pdfJsRuntimePaths,
  pdfJsRuntimeVersion,
  pdfJsSourcePatchPath,
  verifyPdfJsRuntimeProvenance,
} from './pdfjs-runtime-provenance.mjs'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pdfJsRoot = resolve(packageDir, 'node_modules/pdfjs-dist')
const vendorRoot = resolve(packageDir, 'dist/vendor/pdfjs')
const legacyFontVendorRoot = resolve(packageDir, 'dist/vendor/noto-sans-sc')
const provenancePath = resolve(vendorRoot, 'provenance.json')
const outputPath = resolve(packageDir, 'dist/pdf.js')
const expectedVersion = pdfJsRuntimeVersion
const checkOnly = process.argv.includes('--check')
const patchSource = resolve(packageDir, '../../..', pdfJsSourcePatchPath)
const patchTarget = pdfJsSourcePatchPath

const runtimeFiles = pdfJsRuntimePaths.map(path => [path, path])
const assetDirectories = pdfJsAssetDirectories
const requiredAssetFiles = [
  'cmaps/UniGB-UCS2-H.bcmap',
  'cmaps/Adobe-GB1-UCS2.bcmap',
  'wasm/jbig2.wasm',
  'wasm/openjpeg.wasm',
  'wasm/qcms_bg.wasm',
  'standard_fonts/FoxitFixed.pfb',
]

const sha256 = value => createHash('sha256').update(value).digest('hex')
const readBuffer = path => readFile(path)
const exists = async path => access(path).then(() => true, () => false)
const packageJson = JSON.parse(await readFile(resolve(pdfJsRoot, 'package.json'), 'utf8'))
const patchBytes = await readBuffer(patchSource)
const sourcePatches = [{ path: patchTarget, sha256: sha256(patchBytes), size: patchBytes.byteLength }]
if (packageJson.version !== expectedVersion) {
  throw new Error(`PDF.js runtime version drifted: expected ${expectedVersion}, found ${packageJson.version}`)
}

const assertOutputImports = async () => {
  const output = await readFile(outputPath, 'utf8')
  if (output.includes("'pdfjs-dist/legacy/") || output.includes('"pdfjs-dist/legacy/')) {
    throw new Error('PDF renderer still imports PDF.js from a package dependency.')
  }
  for (const [, target] of runtimeFiles) {
    const importPath = `./vendor/pdfjs/${target}`
    if (!output.includes(importPath)) {
      throw new Error(`PDF renderer is missing staged runtime import ${importPath}`)
    }
  }
}

// Keep the full runtime and its original grants. Only these private, generated
// declarations can be omitted; new modules are published until reviewed.
const privateTypes = [
  'pdf', 'pdfAnnotationStyles', 'pdfBbox', 'pdfBboxController', 'pdfConsoleLifecycle',
  'pdfFit', 'pdfFontFallback', 'pdfHandTool', 'pdfIdentityFontName', 'pdfPageScroll',
  'pdfStyles', 'pdfViewState', 'pdfWorkerCache', 'pdfWorkerGlobal', 'pdfWorkerProbe', 'pdfWorkerVersion',
]

async function stagePublicTypes() {
  const dist = resolve(packageDir, 'dist')
  assert.equal(await realpath(dist), dist, 'Expected a physical PDF build directory')
  const manifest = JSON.parse(await readFile(resolve(packageDir, 'package.json'), 'utf8'))
  assert.equal(manifest.types, manifest.exports['.'].types, 'Unexpected default PDF type entry')
  assert.ok(!manifest.typesVersions, 'Review version-specific PDF type entries before pruning')
  const roots = []
  for (const [name, entry] of Object.entries(manifest.exports)) {
    if (name === './package.json' && entry === name) continue
    assert.deepEqual(Object.keys(entry).sort(), ['default', 'import', 'types'], 'Review PDF export conditions: ' + name)
    assert.equal(entry.import, entry.default, 'Review alternate PDF runtime entry: ' + name)
    assert.match(entry.types, /^\.\/dist\/[\w-]+\.d\.ts$/, 'Review the new PDF declaration entry: ' + name)
    assert.equal(entry.import, entry.types.replace(/\.d\.ts$/, '.js'), 'Mismatched PDF declaration: ' + name)
    roots.push(resolve(packageDir, entry.types))
  }
  // Resolve the emitted graph, including re-exports, import types and reference
  // directives. A new public dependency must stop the build before any removal.
  const program = ts.createProgram(roots, {
    module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ES2020, types: [],
    strict: true, noUncheckedSideEffectImports: true, noEmit: true,
  })
  const diagnostics = ts.getPreEmitDiagnostics(program)
  if (diagnostics.length) {
    throw new Error(ts.formatDiagnostics(diagnostics, ts.createCompilerHost(program.getCompilerOptions())))
  }
  const pending = []
  for (const name of privateTypes) {
    const file = resolve(dist, name + '.d.ts')
    assert.ok(!program.getSourceFile(file), 'Public PDF types require ' + file)
    const info = await lstat(file).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!info) continue
    assert.ok(!checkOnly, 'Unexpected internal declaration; rebuild the PDF renderer: ' + file)
    assert.ok(info.isFile() && info.nlink === 1 && (await lstat(resolve(dist, name + '.js'))).isFile(),
      'Expected a generated PDF declaration with its runtime sibling: ' + file)
    pending.push(file)
  }
  for (const file of pending) await unlink(file)
}

const verify = async () => {
  await verifyPdfJsRuntimeProvenance(vendorRoot, { sourceRoot: pdfJsRoot, patchFile: patchSource })
  for (const path of requiredAssetFiles) {
    if (!await exists(resolve(vendorRoot, path))) {
      throw new Error(`PDF.js staged asset is missing: ${path}`)
    }
  }
  if (await exists(legacyFontVendorRoot)) {
    throw new Error('PDF renderer must not duplicate the standard profile CJK font payload.')
  }
  await assertOutputImports()
  await stagePublicTypes()
  console.log(`[renderer-pdf] verified PDF.js ${expectedVersion} browser runtime provenance`)
}

if (checkOnly) {
  await verify()
} else {
  await mkdir(vendorRoot, { recursive: true })
  await rm(legacyFontVendorRoot, { recursive: true, force: true })
  const provenance = {
    schemaVersion: pdfJsProvenanceSchemaVersion,
    packageName: 'pdfjs-dist',
    version: expectedVersion,
    sourceRepository: 'https://github.com/mozilla/pdf.js',
    licenseSpdx: 'Apache-2.0',
    runtimeTransform: pdfJsRuntimeIsolationTransform,
    sourcePatches,
    runtimeFiles: [],
    assetDirectories,
  }
  await mkdir(resolve(vendorRoot, 'patches'), { recursive: true })
  await cp(patchSource, resolve(vendorRoot, patchTarget))

  for (const [source, target] of runtimeFiles) {
    const targetPath = resolve(vendorRoot, target)
    await mkdir(dirname(targetPath), { recursive: true })
    const sourceContent = await readBuffer(resolve(pdfJsRoot, source))
    const transformed = await projectPdfJsRuntime(sourceContent.toString('utf8'), target)
    if (transformed.replacements < 1) {
      throw new Error(`PDF.js runtime did not contain the expected webpack bindings: ${source}`)
    }
    await writeFile(targetPath, transformed.output, 'utf8')
    const content = await readBuffer(targetPath)
    provenance.runtimeFiles.push({
      path: target,
      sourceSize: sourceContent.byteLength,
      sourceSha256: sha256(sourceContent),
      runtimeBindingReplacements: transformed.replacements,
      ...(transformed.projection ? { projection: transformed.projection } : {}),
      size: content.byteLength,
      sha256: sha256(content),
    })
  }

  for (const directory of assetDirectories) {
    await cp(resolve(pdfJsRoot, directory), resolve(vendorRoot, directory), {
      recursive: true,
      force: true,
    })
  }
  const licenseTarget = resolve(vendorRoot, 'LICENSE')
  await cp(resolve(pdfJsRoot, 'LICENSE'), licenseTarget)
  const licenseContent = await readBuffer(licenseTarget)
  provenance.license = {
    path: 'LICENSE',
    source: 'LICENSE',
    size: licenseContent.byteLength,
    sha256: sha256(licenseContent),
  }

  const upstreamNotice = ['NOTICE', 'NOTICE.txt'].map(name => resolve(pdfJsRoot, name))
  let noticeSource = null
  for (const candidate of upstreamNotice) {
    if (await exists(candidate)) {
      noticeSource = candidate
      break
    }
  }
  const noticeTarget = resolve(vendorRoot, 'NOTICE')
  if (noticeSource) {
    await cp(noticeSource, noticeTarget)
  } else {
    await writeFile(
      noticeTarget,
      `PDF.js browser runtime\n\nPackage: pdfjs-dist@${expectedVersion}\nSource: https://github.com/mozilla/pdf.js\nLicense: Apache-2.0 (see LICENSE)\n\nThe upstream npm package does not contain a standalone NOTICE file.\n`,
      'utf8',
    )
  }
  const noticeContent = await readBuffer(noticeTarget)
  provenance.notice = {
    path: 'NOTICE',
    upstreamPresent: Boolean(noticeSource),
    source: noticeSource ? relative(pdfJsRoot, noticeSource) : null,
    size: noticeContent.byteLength,
    sha256: sha256(noticeContent),
  }

  const output = await readFile(outputPath, 'utf8')
  const rewritten = output
    .replaceAll("'pdfjs-dist/legacy/build/pdf.mjs'", "'./vendor/pdfjs/legacy/build/pdf.mjs'")
    .replaceAll("'pdfjs-dist/legacy/build/pdf.worker.mjs'", "'./vendor/pdfjs/legacy/build/pdf.worker.mjs'")
    .replaceAll("'pdfjs-dist/legacy/web/pdf_viewer.mjs'", "'./vendor/pdfjs/legacy/web/pdf_viewer.mjs'")
  if (rewritten === output && !runtimeFiles.every(([, target]) => output.includes(`./vendor/pdfjs/${target}`))) {
    throw new Error('Could not isolate the PDF.js browser runtime imports.')
  }
  await writeFile(outputPath, rewritten, 'utf8')
  await writeFile(provenancePath, `${JSON.stringify(provenance, null, 2)}\n`, 'utf8')
  await verify()
}
