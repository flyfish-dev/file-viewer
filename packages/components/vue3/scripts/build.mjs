import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { normalizeRuntimeOnlyDeclarations } from '../../../build-support/runtime-only-typescript.mjs'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const distDir = resolve(packageDir, 'dist')
const args = new Set(process.argv.slice(2))

async function collectFiles(dir, files = []) {
  const entries = await readdir(dir)
  for (const entry of entries) {
    const filePath = join(dir, entry)
    const fileStat = await stat(filePath)
    if (fileStat.isDirectory()) {
      await collectFiles(filePath, files)
    } else {
      files.push(filePath)
    }
  }
  return files
}

async function installComponentCss(verifyOnly) {
  const entry = resolve(distDir, 'index.mjs')
  const [source, css] = await Promise.all([
    readFile(entry, 'utf8'),
    readFile(resolve(distDir, 'vue3.css'), 'utf8')
  ])
  if (!css.includes('.file-viewer[data-v-')) {
    throw new Error('[file-viewer-vue3] Missing scoped component styles.')
  }

  // Match only the library slot, never a consumer asset or an unrelated URL.
  const slot = JSON.stringify('__FV_VUE3_SCOPED_CSS__')
  const literal = JSON.stringify(css).replaceAll('<', '\\u003c')
  if (!verifyOnly) {
    if (source.split(slot).length !== 2) {
      throw new Error('[file-viewer-vue3] Expected exactly one component CSS slot.')
    }
    await writeFile(entry, source.replace(slot, () => literal))
  } else if (source.includes(slot) || source.split(literal).length !== 2) {
    throw new Error('[file-viewer-vue3] The packaged CSS must match vue3.css exactly once.')
  }
}

async function fixInlineWorkerBlobs() {
  const inlineWorkerBlobRE = /new Blob\(\[atob\(([^)]+)\)\],/g
  const files = await collectFiles(distDir)
  for (const filePath of files) {
    if (!/\.(mjs|js)$/.test(filePath)) {
      continue
    }
    const source = await readFile(filePath, 'utf8')
    let replacementCount = 0
    const fixed = source.replace(inlineWorkerBlobRE, (_match, base64Source) => {
      replacementCount += 1
      return `new Blob([Uint8Array.from(atob(${base64Source}), byte => byte.charCodeAt(0))],`
    })
    if (replacementCount) {
      await writeFile(filePath, fixed, 'utf8')
      console.log(`fixed ${replacementCount} inline worker blob(s) in ${filePath.replace(`${packageDir}/`, '')}`)
    }
  }
}

async function writeCompatibilityCss() {
  await mkdir(distDir, { recursive: true })
  const compatibility = await readFile(resolve(packageDir, 'src/package/style.css'), 'utf8')
  const scoped = "@import './vue3.css';\n"
  await writeFile(resolve(distDir, 'style.css'), scoped)
  await writeFile(resolve(distDir, 'file-viewer3.css'), scoped + '\n' + compatibility)
}

async function assertFile(relativePath) {
  const fullPath = join(packageDir, relativePath)
  const info = await stat(fullPath).catch(() => null)
  if (!info?.isFile()) {
    throw new Error(`[file-viewer-vue3] Missing required package file: ${relativePath}`)
  }
}

async function assertMissing(relativePath) {
  const info = await stat(join(packageDir, relativePath)).catch(() => null)
  if (info) {
    throw new Error(`[file-viewer-vue3] Unexpected demo artifact in library package output: ${relativePath}`)
  }
}

async function verifyPackageOutput() {
  await assertFile('dist/index.mjs')
  await installComponentCss(true)
  await assertFile('dist/src/package/index.d.ts')
  await assertFile('dist/style.css')
  await assertFile('dist/file-viewer3.css')

  await assertMissing('dist/index.html')
  await assertMissing('dist/compare.html')

  const packageJson = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'))
  const typeEntry = packageJson.exports?.['.']?.types || packageJson.types
  if (!typeEntry) {
    throw new Error('[file-viewer-vue3] package.json does not expose a type entry.')
  }
  const normalizedTypeEntry = typeEntry.replace(/^\.\//, '')
  await assertFile(normalizedTypeEntry)
  console.log(`[file-viewer-vue3] Verified library package output in ${distDir}`)
}

if (!args.has('--verify-only')) {
  await installComponentCss(false)
  await fixInlineWorkerBlobs()
  await writeCompatibilityCss()
  const result = await normalizeRuntimeOnlyDeclarations({
    ts, directory: distDir, legalDocumentPaths: [resolve(packageDir, 'LICENSE')],
    preserveComments: process.env.FILE_VIEWER_DISTRIBUTION_MODE !== 'runtime-only'
  })
  console.log(`[file-viewer-vue3] Normalized ${result.declarationFileCount} generated declarations for NodeNext`)
}

await verifyPackageOutput()
