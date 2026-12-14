import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { normalizePath } from 'vite'

// Vite's library mode inlines static new URL(..., import.meta.url) assets,
// even when the host always supplies the offline Worker. Redirect only the
// two known fallback expressions. ESM consumers retain native asset discovery.
export function packagedWorkers(packageDir) {
  // The standalone package has no sibling renderers. Follow the same
  // dependency edges as the generated entries, including nested installs.
  const local = createRequire(join(packageDir, 'package.json'))
  const presentation = createRequire(local.resolve('@file-viewer/renderer-presentation/package.json'))
  const renderer = createRequire(presentation.resolve('@file-viewer/renderer-pptx/package.json'))
  const pptxDist = join(dirname(renderer.resolve('@file-viewer/pptx/package.json')), 'dist')
  const archive = createRequire(local.resolve('@file-viewer/renderer-archive/package.json'))
  const workers = new Map([
    ['presentation', {
      module: join(pptxDist, 'worker.js'),
      source: './worker/pptx.worker.js',
      target: 'vendor/pptx/pptx.worker.js'
    }],
    ['archive', {
      module: archive.resolve('libarchive.js'),
      source: './worker-bundle.js',
      target: 'vendor/libarchive/worker-bundle.js'
    }]
  ])

  function plugin(key) {
    const worker = workers.get(key)
    if (!worker) return
    let matches = 0
    return {
      name: 'file-viewer-packaged-worker',
      enforce: 'pre',
      transform(code, id) {
        if (normalizePath(id) !== normalizePath(worker.module)) return
        const url = /new URL\(\s*(['"])([.\w/-]+)\1,\s*import\.meta\.url\s*\)/g
        return code.replace(url, (original, _quote, path) => {
          if (path !== worker.source) return original
          matches++
          return `new URL('../${worker.target}', fileViewerRendererScript.src)`
        })
      },
      buildEnd(error) {
        if (!error && matches !== 1) this.error(`Expected one ${key} Worker reference, found ${matches}`)
      }
    }
  }

  async function verify(dist) {
    for (const [key, worker] of workers) {
      const original = await readFile(resolve(dirname(worker.module), worker.source))
      const staged = await readFile(join(dist, worker.target))
      if (!original.equals(staged)) throw new Error(`Offline Worker differs from the ${key} fallback`)
    }
  }

  return { plugin, verify, pptxDist }
}
