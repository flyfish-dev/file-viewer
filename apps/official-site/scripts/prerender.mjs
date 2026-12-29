// Render each product route with the same pathname used by the browser at hydration.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { build } from 'vite'
import { emitPublicSchemas } from './public-schemas.mjs'

const siteRoot = fileURLToPath(new URL('..', import.meta.url))
const pages = ['/', '/en/', '/cli/', '/en/cli/', '/commercial/', '/en/commercial/']
  .map(pathname => ({ file: 'dist' + pathname + 'index.html', pathname }))
const emptyRoot = '<div id="app"></div>'

const ssrOutDir = await mkdtemp(join(tmpdir(), 'file-viewer-site-ssr-'))

try {
  await build({
    root: siteRoot,
    logLevel: 'error',
    configFile: join(siteRoot, 'vite.config.ts'),
    build: {
      ssr: 'src/entry-server.ts',
      outDir: ssrOutDir,
      emptyOutDir: true,
      // Assets are already emitted by the client build in dist/; only reference their URLs here.
      ssrEmitAssets: false,
      rollupOptions: {
        input: undefined,
        output: { entryFileNames: 'entry-server.mjs', format: 'es' }
      }
    },
    ssr: { noExternal: true }
  })
  const { render, readingRoutes, renderReading } = await import(pathToFileURL(join(ssrOutDir, 'entry-server.mjs')).href)
  for (const page of pages) {
    const path = fileURLToPath(new URL(`../${page.file}`, import.meta.url))
    const html = await readFile(path, 'utf8')
    if (!html.includes(emptyRoot)) {
      throw new Error(`${page.file}: expected an empty ${emptyRoot}; was it already prerendered?`)
    }
    const body = await render(page.pathname)
    if (body.length < 5000 || !body.includes('<h1')) {
      throw new Error(`${page.file}: prerendered body looks empty (${body?.length ?? 0} bytes)`)
    }
    if (body.includes('/src/')) {
      throw new Error(`${page.file}: prerendered HTML still references source paths (/src/)`)
    }
    await writeFile(
      path,
      html.replace(emptyRoot, () => `<div id="app">${body}</div>`)
    )
    console.log(`[prerender] ${page.file}: ${body.length} bytes of HTML`)
  }
  const dist = join(siteRoot, 'dist')
  await emitPublicSchemas(join(siteRoot, '../..'), dist)
  await copyFile(join(siteRoot, '../../docs/public/site-choices.js'), join(dist, 'site-choices.js'))
  for (const route of readingRoutes) {
    const file = join(dist, route.slice(1) + (route.endsWith('/') ? 'index.html' : ''))
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, await renderReading(route))
  }
  console.log(`[prerender] Wrote ${readingRoutes.length} static guide, information and error pages`)
} finally {
  await rm(ssrOutDir, { recursive: true, force: true })
}
