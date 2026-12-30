import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, normalizePath } from 'vite'
import { stageFullViewerAssets } from './stage-full-assets.mjs'
import { packagedWorkers } from './packaged-workers.mjs'
import { isolateAmd, writeAmdEntry } from '../../web/scripts/amd-entry.mjs'
import * as webNode from '@file-viewer/web/node'
import { writeBundleNotices } from '../../../build-support/bundle-notices.mjs'
import { fullWorkspaceLicensePackages } from '../../../build-support/full-workspace-notices.mjs'
import { appendCadIntegrationSourceNotice } from '../../../build-support/cad-source-offer.mjs'
import { writeBundleInventory } from '../../../build-support/bundle-inventory.mjs'
import { prebundledRuntimePathsFromInputs } from '../../../build-support/prebundled-notices.mjs'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageManifest = JSON.parse(await readFile(resolve(packageDir, 'package.json'), 'utf8'))
const entry = join(packageDir, 'src', 'global.ts')
const excalidrawStub = resolve(packageDir, '..', 'web', 'scripts', 'excalidraw-iife-stub.ts')
const pptPackagedRuntimeFallback = resolve(packageDir, 'scripts', 'ppt-packaged-runtime-fallback.ts')
const prettierIifeStub = resolve(packageDir, 'scripts', 'prettier-iife-stub.ts')
// The frozen full contract must not carry megabytes of Prettier parser code inside a
// script-tag bundle, and Prettier's ESM build uses `import.meta.resolve`, which the
// published-package bundler-compatibility gate rejects. Aliasing every Prettier entry
// point keeps the lazy chunk out of the shipped IIFE, so `text.prettyPrint` fails closed
// and previews the original source exactly like an unsupported or oversized file.
const prettierIifeAliases = Object.fromEntries(
  [
    'prettier/standalone',
    'prettier/plugins/babel',
    'prettier/plugins/estree',
    'prettier/plugins/typescript',
    'prettier/plugins/postcss',
    'prettier/plugins/html',
    'prettier/plugins/markdown',
    'prettier/plugins/yaml',
    'prettier/plugins/graphql',
    '@prettier/plugin-xml'
  ].flatMap((specifier) => {
    // The same dynamic imports resolve to local chunks in the built ESM
    // renderer. Keep both source and package builds on the IIFE fallback.
    const name = specifier === '@prettier/plugin-xml' ? 'plugin' : specifier.split('/').at(-1)
    return [[specifier, prettierIifeStub], ['./prettyPrintPlugins/' + name + '.js', prettierIifeStub]]
  })
)
const outDir = join(packageDir, 'dist')
const previousAssetManifestPath = join(outDir, webNode.VIEWER_ASSET_MANIFEST_FILENAME)
const previousAssetManifest = existsSync(previousAssetManifestPath)
  ? JSON.parse(await readFile(previousAssetManifestPath, 'utf8')) : null
const fileName = 'flyfish-file-viewer-web-full.iife.js'
const coreEntries = ['@file-viewer/core', '@file-viewer/core/headless']
const coreBindings = new Set()

// Capture named imports from the actual renderer builds, including helpers
// used by transitive dependencies. Keep every worker and the CAD recipe standalone.
const collectCoreBindings = {
  name: 'file-viewer-renderer-core-imports',
  moduleParsed(info) {
    if (info.dynamicallyImportedIds.some(id => coreEntries.includes(id))) {
      this.error('Lazy renderer Core imports must be static named imports: ' + info.id)
    }
    if (!info.importedIds.some(id => coreEntries.includes(id))) return
    for (const node of this.parse(info.code).body) {
      if (!coreEntries.includes(node.source?.value)) continue
      if (node.type !== 'ImportDeclaration' || node.specifiers.some(spec => spec.type !== 'ImportSpecifier')) {
        this.error('Expected named renderer Core imports: ' + info.id)
      }
      for (const spec of node.specifiers) coreBindings.add(spec.imported.name)
    }
  }
}

// The host exposes just those exports to its lazy scripts. Vite still checks
// them against the real module and can drop the rest of the Core namespace.
const rendererCoreId = '\0file-viewer:renderer-core'
const provideRendererCore = {
  name: 'file-viewer-renderer-core-exports',
  enforce: 'pre',
  resolveId(id, importer) {
    if (importer === normalizePath(entry) && id === '@file-viewer/core') return rendererCoreId
  },
  load(id) {
    if (id !== rendererCoreId) return
    if (!coreBindings.size) this.error('Missing lazy renderer Core imports')
    const imports = normalizePath(join(packageDir, 'scripts/renderer-imports.mjs'))
    return `export { ${[...coreBindings].sort().join(', ')} } from '@file-viewer/core'
      export { loadRendererModule } from ${JSON.stringify(imports)}`
  }
}

const coreChannel = '@file-viewer/web-full/core@' + packageManifest.version
const presentationChannel = '@file-viewer/web-full/pptx@' + packageManifest.version + '/'
const textChannel = '@file-viewer/web-full/text@' + packageManifest.version + '/'
const dataChannel = '@file-viewer/web-full/data@' + packageManifest.version + '/'
const drawingRequire = createRequire(import.meta.resolve('@file-viewer/renderer-drawing/package.json'))
const mermaidRoot = dirname(drawingRequire.resolve('@file-viewer/capability-mermaid/package.json'))

// A lazy IIFE normally runs after its host, but a script preload can finish
// first. Defer registration until this exact host version has installed Core.
// Keep the standalone CAD build identical to its corresponding source recipe.
function sharedRendererWrapper(captureScript) {
  const script = captureScript ? ', fileViewerRendererScript' : ''
  return {
    globals: Object.fromEntries(coreEntries.map(id => [id, 'fileViewerSharedCore'])),
    banner: `${isolateAmd.banner}
      (function (install) {
        const channel = ${JSON.stringify(coreChannel)};
        const key = Symbol.for(channel);
        ${captureScript ? "const fileViewerRendererScript = typeof document !== 'undefined' && document.currentScript;" : ''}
        const start = () => install(globalThis[key]${script});
        if (globalThis[key]) start();
        else globalThis.addEventListener(channel, start, { once: true });
      })(function (fileViewerSharedCore${script}) {`,
    footer: `});\n${isolateAmd.footer}`
  }
}
const rendererOutDir = join(outDir, 'renderers')
const workers = packagedWorkers(packageDir)
const generatedDir = join(packageDir, '.generated-iife-renderers')
const bundledInputs = new Set()
const bundleInventoryPlugin = () => ({
  name: 'file-viewer-full-bundle-input-inventory',
  generateBundle(_options, bundle) {
    for (const output of Object.values(bundle)) {
      if (output.type !== 'chunk') continue
      for (const id of Object.keys(output.modules)) {
        if (isAbsolute(id) && !id.startsWith('\0')) bundledInputs.add(id.split('?')[0])
      }
    }
  }
})

const rendererBuilds = [
  { key: 'word', packageName: '@file-viewer/renderer-word', exportName: 'wordRenderer', globalName: 'FlyfishFileViewerWebFullRendererWord' },
  {
    key: 'pdf',
    packageName: '@file-viewer/renderer-pdf',
    exportName: 'pdfRenderer',
    globalName: 'FlyfishFileViewerWebFullRendererPdf',
    sideEffectImports: ['@file-viewer/capability-pdf-identity-repair']
  },
  { key: 'ofd', packageName: '@file-viewer/renderer-ofd', exportName: 'ofdRenderer', globalName: 'FlyfishFileViewerWebFullRendererOfd' },
  { key: 'presentation', packageName: '@file-viewer/renderer-presentation', exportName: 'presentationRenderer', globalName: 'FlyfishFileViewerWebFullRendererPresentation' },
  { key: 'spreadsheet', packageName: '@file-viewer/renderer-spreadsheet', exportName: 'spreadsheetRenderer', globalName: 'FlyfishFileViewerWebFullRendererSpreadsheet' },
  { key: 'iwork', packageName: '@file-viewer/renderer-iwork', exportName: 'iworkRenderer', globalName: 'FlyfishFileViewerWebFullRendererIwork' },
  { key: 'wordperfect', packageName: '@file-viewer/renderer-wordperfect', exportName: 'wordPerfectRenderer', globalName: 'FlyfishFileViewerWebFullRendererWordPerfect' },
  { key: 'hangul', packageName: '@file-viewer/renderer-hangul', exportName: 'hangulRenderer', globalName: 'FlyfishFileViewerWebFullRendererHangul' },
  { key: 'cad', packageName: '@file-viewer/renderer-cad', exportName: 'cadRenderer', globalName: 'FlyfishFileViewerWebFullRendererCad' },
  { key: 'typst', packageName: '@file-viewer/renderer-typst', exportName: 'typstRenderer', globalName: 'FlyfishFileViewerWebFullRendererTypst' },
  { key: 'drawing', packageName: '@file-viewer/renderer-drawing', exportName: 'drawingRenderer', globalName: 'FlyfishFileViewerWebFullRendererDrawing' },
  { key: 'model', packageName: '@file-viewer/renderer-3d', exportName: 'modelRenderer', globalName: 'FlyfishFileViewerWebFullRendererModel' },
  { key: 'archive', packageName: '@file-viewer/renderer-archive', exportName: 'archiveRenderer', globalName: 'FlyfishFileViewerWebFullRendererArchive' },
  { key: 'email', packageName: '@file-viewer/renderer-email', exportName: 'emailRenderer', globalName: 'FlyfishFileViewerWebFullRendererEmail' },
  { key: 'ebook', packageName: '@file-viewer/renderer-epub', exportName: 'ebookRenderer', globalName: 'FlyfishFileViewerWebFullRendererEbook' },
  {
    key: 'text',
    packageName: '@file-viewer/renderer-text',
    exportName: 'textRenderer',
    globalName: 'FlyfishFileViewerWebFullRendererText',
    sideEffectImports: ['../scripts/markdown-mermaid.mjs']
  },
  { key: 'image', packageName: '@file-viewer/renderer-image', exportName: 'imageRenderer', globalName: 'FlyfishFileViewerWebFullRendererImage' },
  { key: 'media', packageName: '@file-viewer/renderer-media', exportName: 'mediaRenderer', globalName: 'FlyfishFileViewerWebFullRendererMedia' },
  { key: 'mindmap', packageName: '@file-viewer/renderer-mindmap', exportName: 'mindmapRenderer', globalName: 'FlyfishFileViewerWebFullRendererMindmap' },
  { key: 'geo', packageName: '@file-viewer/renderer-geo', exportName: 'geoRenderer', globalName: 'FlyfishFileViewerWebFullRendererGeo' },
  { key: 'data', packageName: '@file-viewer/renderer-data', exportName: 'dataRenderer', globalName: 'FlyfishFileViewerWebFullRendererData' },
  { key: 'eda', packageName: '@file-viewer/renderer-eda', exportName: 'edaRenderer', globalName: 'FlyfishFileViewerWebFullRendererEda' }
]

if (!existsSync(entry)) {
  throw new Error(`Missing web full global entry: ${entry}`)
}

await mkdir(outDir, { recursive: true })
await rm(rendererOutDir, { recursive: true, force: true })
await mkdir(rendererOutDir, { recursive: true })

await rm(generatedDir, { recursive: true, force: true })
await mkdir(generatedDir, { recursive: true })

// The library-mode IIFE build would inline even a dynamic import. Preserve
// the ESM loading boundaries under classic scripts as well. Register with
// the requesting tag, not a mutable global shared across versions and apps.
const { pptxDist } = workers
const modelEntry = join(packageDir, 'scripts', 'pptx-model-entry.mjs')
const textRoot = dirname(fileURLToPath(import.meta.resolve('@file-viewer/renderer-text/package.json')))
const toolsRoot = dirname(fileURLToPath(import.meta.resolve('@file-viewer/capability-text-tools/package.json')))
const syntaxDist = join(textRoot, 'dist/syntaxGrammars')
const grammarEntries = ['core', 'native', 'managed', 'web', 'scripting', 'tooling', 'data', 'php', 'documents']
const textTools = join(toolsRoot, 'dist/runtime.js')
const dataRoot = dirname(fileURLToPath(import.meta.resolve('@file-viewer/renderer-data/package.json')))
const dataReaders = {
  avro: 'dist/avro.js',
  parquet: 'dist/vendor/parquet.js',
  psd: 'dist/vendor/psd.js',
  sqlite: 'dist/vendor/sql-wasm.cjs'
}
for (const [fileName, source, channel] of [
  ...Object.entries(dataReaders).map(([name, path]) => [`data-${name}.js`, join(dataRoot, path), dataChannel]),
  ['pptx-show.js', join(pptxDist, 'playback.js'), presentationChannel],
  ['pptx-model.js', modelEntry, presentationChannel],
  ['mermaid.js', join(packageDir, 'scripts/mermaid-entry.mjs'), textChannel],
  ['text-tools.js', textTools, textChannel],
  ['text-inflate.js', join(packageDir, 'scripts/text-inflate.mjs'), textChannel],
  ...grammarEntries.map(name => [`text-${name}.js`, join(syntaxDist, name + '.js'), textChannel])
]) {
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    plugins: [bundleInventoryPlugin()],
    resolve: {
      alias: {
        '@file-viewer/capability-mermaid/engine': join(mermaidRoot, 'dist/engine.js'),
        '@file-viewer/pptx/playback-model.js': join(pptxDist, 'playback-model.js'),
        '@file-viewer/pptx/playback-model-services.js': join(pptxDist, 'playback-model-services.js')
      }
    },
    build: {
      emptyOutDir: false,
      minify: 'esbuild',
      outDir: rendererOutDir,
      target: 'es2020',
      lib: {
        entry: source,
        name: 'fileViewerRendererModule',
        formats: ['iife'],
        fileName: () => fileName
      },
      rollupOptions: {
        output: {
          exports: 'named',
          banner: isolateAmd.banner,
          footer: `if (typeof document !== 'undefined' && document.currentScript) document.currentScript[Symbol.for(${JSON.stringify(channel + fileName)})] = fileViewerRendererModule;\n${isolateAmd.footer}`
        }
      }
    }
  })
}

for (const renderer of rendererBuilds) {
  const presentation = renderer.key === 'presentation'
  const text = renderer.key === 'text'
  const data = renderer.key === 'data'
  const diagrams = text || renderer.key === 'drawing'
  const iwork = renderer.key === 'iwork'
  const worker = workers.plugin(renderer.key)
  const rendererEntry = join(generatedDir, `${renderer.key}.ts`)
  const sideEffectImports = (renderer.sideEffectImports || [])
    .map(packageName => `import '${packageName}'`)
    .join('\n')
  await writeFile(rendererEntry, `
${sideEffectImports}
import { ${renderer.exportName} as renderer } from '${renderer.packageName}'

const host = globalThis
const bucket = host.FlyfishFileViewerWebFullRenderers || (host.FlyfishFileViewerWebFullRenderers = {})
bucket['${renderer.key}'] = renderer
bucket[renderer.id] = renderer
`, 'utf8')

  await build({
    base: './',
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    plugins: [worker, bundleInventoryPlugin(), renderer.key !== 'cad' && collectCoreBindings],
    // Full's lazy image renderer may live under a nested CDN path. Capture
    // the actual renderer script URL when the IIFE executes, not at file-open.
    ...(renderer.key === 'image' ? {
      experimental: {
        renderBuiltUrl(filename, { hostType }) {
          if (hostType === 'js' && /^assets\/heicWorker-[\w-]+\.js$/.test(filename)) {
            return { runtime: `new URL(${JSON.stringify(filename)}, fileViewerRendererScript.src).href` }
          }
          return { relative: true }
        }
      }
    } : {}),
    worker: { plugins: () => [bundleInventoryPlugin()] },
    define: {
      '__FILE_VIEWER_RENDERER_CHANNEL__': JSON.stringify(data ? dataChannel : diagrams ? textChannel : presentationChannel),
      'process.env.NODE_ENV': JSON.stringify('production'),
      'process.env': JSON.stringify({ NODE_ENV: 'production' }),
      'import.meta.url': 'document.currentScript?.src || location.href'
    },
    resolve: {
      alias: {
        ...(diagrams ? { '@file-viewer/capability-mermaid/engine': join(packageDir, 'scripts/mermaid-imports.mjs') } : {}),
        ...(presentation ? { './presentation-imports.js': join(packageDir, 'scripts/presentation-imports.mjs') } : {}),
        ...(data ? { './data-imports.js': join(packageDir, 'scripts/data-imports.mjs') } : {}),
        ...(iwork ? { './iwork.parser.js': join(packageDir, 'scripts/iwork-parser.mjs') } : {}),
        ...(text ? {
          './syntaxImports.js': join(packageDir, 'scripts/text-imports.mjs'),
          './textTools.js': join(packageDir, 'scripts/text-imports.mjs')
        } : {}),
        '@excalidraw/excalidraw': excalidrawStub,
        '@file-viewer/ppt': pptPackagedRuntimeFallback,
        ...prettierIifeAliases
      },
      dedupe: ['@file-viewer/core']
    },
    build: {
      emptyOutDir: false,
      minify: 'esbuild',
      outDir: rendererOutDir,
      sourcemap: false,
      target: 'es2020',
      lib: {
        entry: rendererEntry,
        name: renderer.globalName,
        formats: ['iife'],
        fileName: () => `${renderer.key}.iife.js`
      },
      rollupOptions: {
        external: renderer.key === 'cad' ? [] : coreEntries,
        output: {
          ...(renderer.key === 'cad' ? isolateAmd : sharedRendererWrapper(presentation || diagrams || iwork || data || worker || renderer.key === 'image')),
          exports: 'none',
          extend: true
        }
      }
    }
  })
}

await build({
  base: './',
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  plugins: [provideRendererCore, bundleInventoryPlugin()],
  worker: { plugins: () => [bundleInventoryPlugin()] },
  define: {
    '__FILE_VIEWER_WEB_FULL_VERSION__': JSON.stringify(packageManifest.version),
    '__FILE_VIEWER_CORE_CHANNEL__': JSON.stringify(coreChannel),
    'process.env.NODE_ENV': JSON.stringify('production'),
    'process.env': JSON.stringify({ NODE_ENV: 'production' }),
    'import.meta.url': 'document.currentScript?.src || location.href'
  },
  resolve: {
    alias: {
      // Keep the CDN full bundle usable without React peer dependencies.
      '@excalidraw/excalidraw': excalidrawStub,
      ...prettierIifeAliases
    },
    dedupe: ['@file-viewer/core']
  },
  build: {
    emptyOutDir: false,
    minify: 'esbuild',
    sourcemap: false,
    target: 'es2020',
    lib: {
      entry,
      name: 'FlyfishFileViewerWebFull',
      formats: ['iife'],
      fileName: () => fileName
    },
    rollupOptions: {
      output: {
        ...isolateAmd,
        exports: 'named',
        extend: true
      }
    }
  }
})

await writeAmdEntry(join(outDir, fileName), 'FlyfishFileViewerWebFull')

await writeBundleInventory([...bundledInputs], join(packageDir, '.build/iife-inputs.json'))
await writeBundleNotices(
  { inputs: Object.fromEntries([...bundledInputs].map(id => [id, {}])) },
  join(outDir, 'THIRD_PARTY_LICENSES.txt'),
  { readmeLicensePackages: ['@ljheee/xmind-parser'], includeWorkspacePackages: fullWorkspaceLicensePackages.map(owner => owner.packageName), includePrebundledSdkPackages: ['@file-viewer/capability-mermaid'],
    includePrebundledRuntimeNotices: [
      { packageName: '@file-viewer/capability-pdf-identity-repair',
        runtimePaths: prebundledRuntimePathsFromInputs(bundledInputs, resolve(packageDir, '../../capabilities/pdf-identity-repair')),
        noticePath: 'dist/pdf-identity-repair.THIRD_PARTY_LICENSES.txt', receiptPath: 'dist/prebundled-notices.json' },
      { packageName: '@file-viewer/pptx',
        runtimePaths: ['dist/playback-model.js', 'dist/playback-model-services.js', 'dist/model/chunk.js', 'dist/model/playback-model-clip.js'],
        noticePath: 'dist/model.THIRD_PARTY_LICENSES.txt', receiptPath: 'dist/prebundled-notices.json' },
      { packageName: '@file-viewer/renderer-data',
        runtimePaths: ['dist/avro.js', 'dist/vendor/parquet.js', 'dist/vendor/psd.js', 'dist/vendor/sql-wasm.cjs'],
        noticePath: 'dist/vendor/data.NOTICE.txt', receiptPath: 'dist/prebundled-notices.json' },
      { packageName: '@file-viewer/renderer-typst', runtimePaths: ['dist/engine.js'],
        noticePath: 'dist/engine.THIRD_PARTY_LICENSES.txt', receiptPath: 'dist/prebundled-notices.json' },
      { packageName: '@file-viewer/renderer-email',
        runtimePaths: ['dist/msgReader.js', 'dist/msgLegacy.js'],
        noticePath: 'dist/MSG-NOTICES.txt', receiptPath: 'dist/prebundled-notices.json' },
      { packageName: '@file-viewer/renderer-epub', runtimePaths: ['dist/vendor/epubjs.js'],
        noticePath: 'dist/vendor/epubjs.NOTICE.txt', receiptPath: 'dist/prebundled-notices.json' },
      { packageName: '@file-viewer/capability-text-tools',
        runtimePaths: ['dist/runtime.js'],
        noticePath: 'dist/patch.THIRD_PARTY_LICENSES.txt', receiptPath: 'dist/prebundled-notices.json' },
      { packageName: '@file-viewer/renderer-text',
        runtimePaths: [
          'dist/syntaxImports.js', 'dist/syntaxGrammars/chunk.js', 'dist/syntaxGrammars/core.js',
          'dist/syntaxGrammars/data.js', 'dist/syntaxGrammars/documents.js', 'dist/syntaxGrammars/managed.js',
          'dist/syntaxGrammars/native.js', 'dist/syntaxGrammars/php.js', 'dist/syntaxGrammars/scripting.js',
          'dist/syntaxGrammars/tooling.js', 'dist/syntaxGrammars/web.js'
        ],
        noticePath: 'dist/syntax.THIRD_PARTY_LICENSES.txt', receiptPath: 'dist/prebundled-notices.json' },
      { packageName: '@file-viewer/renderer-mindmap', runtimePaths: ['dist/vendor/xmind.js'],
        noticePath: 'dist/vendor/xmind.NOTICE.txt', receiptPath: 'dist/prebundled-notices.json' }
    ] }
)
await appendCadIntegrationSourceNotice(join(outDir, 'THIRD_PARTY_LICENSES.txt'), packageManifest.version)

await rm(generatedDir, { recursive: true, force: true })

const { sanitization } = await stageFullViewerAssets({ packageDir, outDir, packageManifest, webNode, previousAssetManifest })
await workers.verify(outDir)
console.log(
  `[web-full-iife] Sanitized ${sanitization.checkedFiles} shipped text assets; ` +
  `replaced ${sanitization.replacementCount} public runtime fallback markers in ` +
  `${sanitization.touchedFiles.length} files`
)
if (sanitization.touchedFiles.length) {
  console.log(
    `[web-full-iife] Localized public fallback markers in: ${sanitization.touchedFiles
      .map(file => relative(packageDir, file).replaceAll('\\', '/'))
      .join(', ')}`
  )
}

console.log(`[web-full-iife] Built ${join(outDir, fileName)} and ${rendererBuilds.length} async renderer bundles`)
