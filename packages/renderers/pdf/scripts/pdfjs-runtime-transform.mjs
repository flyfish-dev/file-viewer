import { removeRuntimeSourceReferences } from '../../../build-support/runtime-only-javascript.mjs'
import { transform, version as esbuildVersion } from 'esbuild'

export const pdfJsRuntimeIsolationTransform = 'isolate-pdfjs-webpack4-runtime-v2'
export const pdfJsRuntimeModificationNotice =
  '/* File Viewer modification: isolated PDF.js internal webpack runtime identifiers for webpack 4 compatibility and removed unavailable source-map metadata. */\n'

const runtimeIdentifierPattern = /\b__webpack_(modules|module_cache|exports|require)__\b/g

export const pdfJsMainRuntimePath = 'legacy/build/pdf.mjs'
export const pdfJsWorkerRuntimePath = 'legacy/build/pdf.worker.mjs'
export const pdfJsMainRuntimeProjection = Object.freeze({
  id: 'pdfjs-main-whitespace-v1',
  tool: 'esbuild',
  version: '0.28.2',
  leadingComments: 'retain-original-isolated-leading-trivia-bytes',
  options: Object.freeze({
    loader: 'js',
    minifyWhitespace: true,
    minifyIdentifiers: false,
    minifySyntax: false,
    target: 'esnext',
    legalComments: 'inline',
    treeShaking: false,
    ignoreAnnotations: true,
  }),
})
export const pdfJsWorkerRuntimeProjection = Object.freeze({
  ...pdfJsMainRuntimeProjection,
  id: 'pdfjs-worker-whitespace-v1',
  dynamicImportAnnotations: 'retain-exact-single-openjpeg-runtime-import',
  modificationNotice: 'retain-source-patch-provenance-in-leading-comment',
})
// These comments are part of bundler behavior, not simply whitespace. The
// pinned PDF.js OpenJPEG fallback dynamically imports a same-origin asset;
// Webpack and Vite must never rewrite that expression into a context import.
const openJpegImportSource = `const mod = await import(
      /*webpackIgnore: true*/
      /*@vite-ignore*/
      path);
      instance = mod.default();`
const openJpegImportProjected = 'const mod=await import(path);instance=mod.default()'
const openJpegImportRetained = 'const mod=await import(/*webpackIgnore: true*//*@vite-ignore*/path);instance=mod.default()'
const openJpegFilename = 'openjpeg_nowasm_fallback.js'
const count = (source, value) => source.split(value).length - 1

function retainOpenJpegImport(original, projected) {
  // Fail closed if a new upstream source changes the reviewed context,
  // introduces another annotation, or produces an unexpected output.
  if (count(original, openJpegFilename) !== 1 ||
      count(original, openJpegImportSource) !== 1 ||
      count(original, '/*webpackIgnore: true*/') !== 1 ||
      count(original, '/*@vite-ignore*/') !== 1 ||
      count(projected, openJpegFilename) !== 1 ||
      count(projected, openJpegImportProjected) !== 1 ||
      count(projected, 'import(path)') !== 1 ||
      count(projected, '/*webpackIgnore: true*/') !== 0 ||
      count(projected, '/*@vite-ignore*/') !== 0) {
    throw new Error('PDF.js Worker OpenJPEG import no longer matches the reviewed source projection')
  }
  return projected.replace(openJpegImportProjected, openJpegImportRetained)
}

export function pdfJsRuntimeProjection(runtimePath) {
  if (runtimePath === pdfJsMainRuntimePath) return pdfJsMainRuntimeProjection
  if (runtimePath === pdfJsWorkerRuntimePath) return pdfJsWorkerRuntimeProjection
  return undefined
}

// Preserve every original leading comment, including complete upstream grants,
// rather than asking the formatter to classify or reconstruct legal text.
const leadingTriviaEnd = source => {
  let offset = 0
  for (;;) {
    const whitespace = /^\s+/.exec(source.slice(offset))
    if (whitespace) { offset += whitespace[0].length; continue }
    if (source.startsWith('/*', offset)) {
      const end = source.indexOf('*/', offset + 2)
      if (end < 0) throw new Error('Unterminated leading PDF.js comment')
      offset = end + 2
      continue
    }
    if (source.startsWith('//', offset)) {
      const end = source.indexOf('\n', offset + 2)
      offset = end < 0 ? source.length : end + 1
      continue
    }
    return offset
  }
}

export function isolatePdfJsWebpackRuntime(source) {
  let replacements = 0
  const output = removeRuntimeSourceReferences(source, 'pdfjs-runtime.mjs').output.replace(runtimeIdentifierPattern, (_match, name) => {
    replacements += 1
    return `__pdfjs_webpack_${name}__`
  })
  return {
    output: replacements > 0 ? `${pdfJsRuntimeModificationNotice}${output}` : output,
    replacements,
  }
}

/** Normal source-derived whitespace projection of main and Worker; viewer is unchanged. */
export async function projectPdfJsRuntime(source, runtimePath) {
  const isolated = isolatePdfJsWebpackRuntime(source)
  const projection = pdfJsRuntimeProjection(runtimePath)
  if (!projection) return isolated
  if (esbuildVersion !== projection.version) {
    throw new Error('PDF.js runtime projection requires the reviewed esbuild version')
  }
  const offset = leadingTriviaEnd(isolated.output)
  const leading = isolated.output.slice(0, offset)
  const result = await transform(
    isolated.output.slice(offset),
    { ...projection.options }
  )
  const projected = runtimePath === pdfJsWorkerRuntimePath
    ? retainOpenJpegImport(isolated.output, result.code)
    : result.code
  const workerNotice = runtimePath === pdfJsWorkerRuntimePath
    ? '/* File Viewer modification: whitespace-only Worker projection; the pinned source patch, including composite CID and startup cancellation fixes, remains in the accompanying provenance. */\n'
    : ''
  return {
    output: leading + workerNotice + projected,
    replacements: isolated.replacements,
    projection,
  }
}
