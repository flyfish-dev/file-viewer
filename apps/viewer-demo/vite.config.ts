import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { fileURLToPath, URL } from 'node:url'

import type { Alias, Plugin, UserConfigExport } from 'vite'
import { defineConfig, normalizePath } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import { createOfflineAssetSanitizerPlugin } from '../../packages/components/web-full/scripts/offline-asset-sanitize.mjs'

const require = createRequire(import.meta.url)

// The model and point-cloud loaders need different Three.js releases. Share
// only identical shader strings, leaving constructors and GPU state separate.
const sharedThreeShaders = (): Plugin => {
  const prefix = 'virtual:file-viewer-shader/'
  const modules = new Map<string, string>()
  return {
    name: 'file-viewer-shared-shaders',
    apply: 'build',
    buildStart() {
      modules.clear()
    },
    resolveId(id) {
      if (modules.has(id)) return '\0' + id
    },
    load(id) {
      if (!id.startsWith('\0' + prefix)) return
      const literal = modules.get(id.slice(1))
      if (literal) return 'export default ' + literal
    },
    transform: {
      filter: { id: /\/three\/build\/three\.module\.js$/ },
      handler(code) {
        let cursor = 0
        let output = ''
        for (const node of this.parse(code).body) {
          if (node.type !== 'VariableDeclaration' || node.declarations.length !== 1) continue
          const { id, init } = node.declarations[0]
          if (id.type !== 'Identifier' || init?.type !== 'Literal' || typeof init.value !== 'string') continue
          if (init.value.length < 64 || !init.value.includes('\n')) continue
          const literal = code.slice(init.start, init.end)
          const hash = createHash('sha256').update(literal).digest('hex')
          const key = prefix + hash + '/three.module.js'
          modules.set(key, literal)
          output += code.slice(cursor, node.start) + `import ${id.name} from "${key}";`
          cursor = node.end
        }
        return cursor ? { code: output + code.slice(cursor), map: null } : null
      }
    }
  }
}

const demoBuildInfoPlugin = (): Plugin => ({
  name: 'file-viewer-demo-build-info',
  generateBundle() {
    const sourceRoot = fileURLToPath(new URL('../..', import.meta.url))
    let sourceCommit: string | null = null
    let sourceDirty: boolean | null = null
    try {
      sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sourceRoot, encoding: 'utf8' }).trim()
      sourceDirty = execFileSync('git', ['status', '--porcelain'], { cwd: sourceRoot, encoding: 'utf8' }).trim().length > 0
    } catch {
      // Source archives can be built without Git metadata. Do not invent a revision.
    }
    this.emitFile({
      type: 'asset',
      fileName: 'build-info.json',
      source: JSON.stringify({
        version: require('../../package.json').version,
        sourceCommit,
        sourceDirty,
        builtAt: new Date().toISOString()
      }, null, 2) + '\n'
    })
  }
})

const exactPackageAlias = (packageName: string, replacement: string): Alias => ({
  find: new RegExp(`^${packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
  replacement
})

// Keep Typst on the built package from prepare-assets. Source imports would
// bypass the scoped WASM callbacks needed for strict CSP.
const demoWorkspaceSourceAliases = [
  ['@file-viewer/preset-all', '../../packages/presets/all/src/index.ts'],
  ['@file-viewer/renderer-3d', '../../packages/renderers/3d/src/index.ts'],
  ['@file-viewer/renderer-3d/ifc', '../../packages/renderers/3d/src/ifc.ts'],
  ['@file-viewer/renderer-archive', '../../packages/renderers/archive/src/index.ts'],
  ['@file-viewer/renderer-binary', '../../packages/renderers/binary/src/index.ts'],
  ['@file-viewer/renderer-chm', '../../packages/renderers/chm/src/index.ts'],
  ['@file-viewer/renderer-cad', '../../packages/renderers/cad/src/index.ts'],
  ['@file-viewer/renderer-data', '../../packages/renderers/data/src/index.ts'],
  ['@file-viewer/renderer-design', '../../packages/renderers/design/src/index.ts'],
  ['@file-viewer/renderer-dicom', '../../packages/renderers/dicom/src/index.ts'],
  ['@file-viewer/renderer-drawing', '../../packages/renderers/drawing/src/index.ts'],
  ['@file-viewer/renderer-drawing/bpmn', '../../packages/renderers/drawing/src/bpmn.ts'],
  ['@file-viewer/renderer-eda', '../../packages/renderers/eda/src/index.ts'],
  // Use the prebuilt browser reader so only legacy MSG code pages load the fallback tables.
  ['@file-viewer/renderer-email', '../../packages/renderers/email/dist/index.js'],
  ['@file-viewer/renderer-epub', '../../packages/renderers/ebook/src/index.ts'],
  ['@file-viewer/renderer-geo', '../../packages/renderers/geo/src/index.ts'],
  ['@file-viewer/renderer-image', '../../packages/renderers/image/src/index.ts'],
  ['@file-viewer/renderer-media', '../../packages/renderers/media/src/index.ts'],
  ['@file-viewer/renderer-mindmap', '../../packages/renderers/mindmap/src/index.ts'],
  ['@file-viewer/renderer-ofd', '../../packages/renderers/ofd/src/index.ts'],
  ['@file-viewer/renderer-pdf', '../../packages/renderers/pdf/src/index.ts'],
  ['@file-viewer/renderer-presentation', '../../packages/renderers/presentation/src/index.ts'],
  // The Worker resolves its generated rPGP module and WASM relative to dist.
  ['@file-viewer/renderer-signature', '../../packages/renderers/signature/dist/index.js'],
  ['@file-viewer/renderer-spreadsheet', '../../packages/renderers/spreadsheet/src/index.ts'],
  ['@file-viewer/renderer-text', '../../packages/renderers/text/src/index.ts'],
  ['@file-viewer/renderer-text/xml-profiles', '../../packages/renderers/text/src/xml-profiles.ts'],
  ['@file-viewer/renderer-word', '../../packages/renderers/word/src/index.ts']
] as const

// Production needs the assets before Vite collects Worker dependencies.
// In dev, compile on the first OpenPGP preview, before the Worker's timeout starts.
function signatureWasm(command: 'build' | 'serve'): Plugin {
  const root = new URL('../../packages/renderers/signature/', import.meta.url)
  const preview = normalizePath(fileURLToPath(new URL('dist/signature.js', root)))
  const client = normalizePath(fileURLToPath(new URL('dist/openpgp/client.js', root)))
  const lazyClient = client + '?demo-openpgp'
  const script = fileURLToPath(new URL('scripts/build-wasm.mjs', root))
  let pending: Promise<void> | undefined
  function build() {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [script], { cwd: root, stdio: 'inherit' })
      child.once('error', reject)
      child.once('exit', (code, signal) => {
        if (code === 0) resolve()
        else reject(new Error(`OpenPGP WASM build failed (${signal ?? code}). Check the signature renderer toolchain.`))
      })
    })
  }
  return {
    name: 'file-viewer-demo-signature-wasm',
    enforce: 'pre',
    async buildStart() {
      if (command === 'build') await build()
    },
    resolveId(source, importer) {
      // index.js also re-exports the client. Only wait for the dynamic import
      // in the signature preview, so opening other files needs no Rust tools.
      if (command === 'serve' && source === './openpgp/client.js' &&
          importer && normalizePath(importer.split('?')[0]) === preview) return lazyClient
    },
    async load(id) {
      if (command !== 'serve' || id !== lazyClient) return
      pending ??= build().catch(error => {
        pending = undefined
        throw error
      })
      await pending
      return 'export { OpenPgpWorkerClient } from "./client.js"'
    }
  }
}

const viewerQueryFallbackPlugin = (): Plugin => ({
  name: 'viewer-query-fallback',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      // Vite 会把根路径 `?url=` 当成资源查询；Demo 需要保留直接预览参数入口。
      if (req.url?.startsWith('/?url=')) {
        req.url = `/index.html${req.url.slice(1)}`
      }
      next()
    })
  }
})

const pptBundledRuntimeAssetUrlPlugin = (): Plugin => ({
  name: 'file-viewer-ppt-bundled-runtime-assets',
  enforce: 'pre',
  transform(code, id) {
    const normalizedId = id.split('?', 1)[0]?.replace(/\\/g, '/') || ''
    if (!normalizedId.endsWith('/@file-viewer/ppt/dist/worker-client.js')) {
      return undefined
    }

    // Bundle the PPT JavaScript entry so generic static servers never need to
    // serve a native ESM module with the correct MIME type. Point its default
    // Worker URL at the authoritative vendor/ppt tree instead of emitting a
    // second hashed Worker copy. The TypeScript engine has no WASM/font assets.
    const runtimeBase = "(typeof document === 'undefined' ? import.meta.url : document.baseURI)"
    const replacements = [
      [
        "new URL('./pptjs.worker.js', import.meta.url)",
        `new URL('vendor/ppt/dist/pptjs.worker.js', ${runtimeBase})`
      ]
    ] as const
    let transformed = code
    for (const [source, target] of replacements) {
      if (!transformed.includes(source)) {
        throw new Error(`@file-viewer/ppt runtime asset expression changed: ${source}`)
      }
      transformed = transformed.replace(source, target)
    }
    return { code: transformed, map: null }
  }
})

// https://vitejs.dev/config/
export default defineConfig(ctx => {
  const alias: Alias[] = [
    { find: '@/package', replacement: fileURLToPath(new URL('../../packages/components/vue3/src/package', import.meta.url)) },
    { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
    exactPackageAlias('@file-viewer/vue3', fileURLToPath(new URL('../../packages/components/vue3/src/package/index.ts', import.meta.url))),
    exactPackageAlias('@file-viewer/web', fileURLToPath(new URL('../../packages/components/web/src/index.ts', import.meta.url))),
    exactPackageAlias('@flyfish-group/file-viewer3', fileURLToPath(new URL('../../packages/components/vue3/src/package/index.ts', import.meta.url))),
    exactPackageAlias('buffer', require.resolve('buffer/')),
    exactPackageAlias('events', require.resolve('events/')),
    exactPackageAlias('path', require.resolve('path-browserify')),
    exactPackageAlias('react/jsx-dev-runtime', require.resolve('react/jsx-dev-runtime')),
    exactPackageAlias('react/jsx-runtime', require.resolve('react/jsx-runtime')),
    exactPackageAlias('react', require.resolve('react')),
    exactPackageAlias('react-dom', require.resolve('react-dom')),
    exactPackageAlias('stream', require.resolve('stream-browserify'))
  ]

  // Do not alias Node's zlib globally. dicom-parser receives a deterministic
  // pako inflater, while browserify-zlib eagerly imports Node util and crashes
  // Vite dev sessions before a local DICOM can mount.

  if (ctx.mode !== 'lib') {
    alias.push(
      exactPackageAlias('@file-viewer/core/assets', fileURLToPath(new URL('../../packages/core/src/assets.ts', import.meta.url))),
      exactPackageAlias('@file-viewer/core/browser', fileURLToPath(new URL('../../packages/core/src/browser.ts', import.meta.url))),
      exactPackageAlias('@file-viewer/core', fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)))
    )
    for (const [packageName, sourcePath] of demoWorkspaceSourceAliases) {
      alias.push(exactPackageAlias(packageName, fileURLToPath(new URL(sourcePath, import.meta.url))))
    }
    if (ctx.command === 'serve') {
      // slideshow-test.ts is an app-level development entry, so pnpm cannot
      // resolve the renderer's transitive workspace dependency from there.
      // Keep this source alias out of production builds: the published PPTX
      // package owns its Worker URL and must preserve that package boundary.
      alias.push(exactPackageAlias('@file-viewer/pptx', fileURLToPath(new URL('../../packages/renderers/pptx/src/index.ts', import.meta.url))))
    }
  }
  const config: UserConfigExport = {
    plugins: [
      ctx.mode !== 'lib' && signatureWasm(ctx.command),
      viewerQueryFallbackPlugin(),
      demoBuildInfoPlugin(),
      sharedThreeShaders(),
      pptBundledRuntimeAssetUrlPlugin(),
      vue(),
      vueJsx(),
      createOfflineAssetSanitizerPlugin(
        fileURLToPath(new URL(ctx.mode === 'local-preview' ? './dist/local-preview' : './dist', import.meta.url)),
        { label: 'viewer-demo-offline-assets', preserveProductNavigation: true }
      )
    ],
    base: './',
    define: {
      global: 'globalThis'
    },
    resolve: {
      alias
    },
    optimizeDeps: {
      // Keep the parsing Worker URL in the normal transform pipeline so the
      // plugin above can use the single public/vendor/ppt tree.
      exclude: ['@file-viewer/ppt']
    }
  }
  config.build = {
    manifest: 'file-viewer-manifest.json',
    // The demo already renders an inline boot shell. Avoid Vite/Rolldown eagerly
    // preloading the dynamically imported viewer shell and every shared helper.
    modulePreload: false,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        compare: fileURLToPath(new URL('compare.html', import.meta.url)),
        iframe: fileURLToPath(new URL('iframe.html', import.meta.url)),
        'slideshow-test': fileURLToPath(new URL('slideshow-test.html', import.meta.url))
      }
    },
    outDir: 'dist'
  }

  return config
})
