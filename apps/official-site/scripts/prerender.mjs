// Build-time prerender for the official site home pages.
//
// Runs after `vite build`. It bundles `src/entry-server.ts` with a Vite SSR build (so imported
// assets resolve to the same hashed URLs as the client build), renders `src/App.vue` with Vue's
// server renderer and injects the result into the
// built `dist/index.html` (zh, "/") and `dist/en/index.html` (en, "/en/"). The browser bundle then
// hydrates that markup (see `src/main.ts`). Search and AI crawlers that do not run JavaScript get
// the real hero, feature, FAQ and resource copy instead of an empty `<div id="app">`.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { build } from 'vite'

const siteRoot = fileURLToPath(new URL('..', import.meta.url))
const pages = [
  { file: 'dist/index.html', pathname: '/' },
  { file: 'dist/en/index.html', pathname: '/en/' }
]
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
  const { render } = await import(pathToFileURL(join(ssrOutDir, 'entry-server.mjs')).href)
  for (const page of pages) {
    const path = fileURLToPath(new URL(`../${page.file}`, import.meta.url))
    const html = await readFile(path, 'utf8')
    if (!html.includes(emptyRoot)) {
      throw new Error(`${page.file}: expected an empty ${emptyRoot}; was it already prerendered?`)
    }
    const body = await render(page.pathname)
    if (!body || body.length < 5000) {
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
} finally {
  await rm(ssrOutDir, { recursive: true, force: true })
}
