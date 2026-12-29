import { fileURLToPath, URL } from 'node:url'
import { readFile, rm } from 'node:fs/promises'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { publicSchemaNames, readPublicSchema } from './scripts/public-schemas.mjs'

const resolveSiteFile = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  appType: 'mpa',
  // The Flutter quickstart is a code sample embedded in a string, not a JS dependency.
  optimizeDeps: { exclude: ['package:file_viewer_flutter/file_viewer_flutter.dart'] },
  plugins: [
    vue(),
    {
      name: 'reading-pages',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          try {
            const path = req.url?.split('?')[0] ?? '/'
            const schema = publicSchemaNames.find(name => path === `/schemas/${name}`)
            if (schema) {
              res.setHeader('Content-Type', 'application/schema+json; charset=utf-8')
              res.end(await readPublicSchema(resolveSiteFile('../..'), schema))
              return
            }
            if (path === '/site-choices.js') {
              res.setHeader('Content-Type', 'text/javascript')
              res.end(await readFile(resolveSiteFile('../../docs/public/site-choices.js')))
              return
            }
            if (!req.headers.accept?.includes('text/html')) return next()
            const { readingRoutes, renderReading } = await server.ssrLoadModule('/src/reading/render.ts')
            const route = readingRoutes.includes(path) ? path : path + '/'
            if (!readingRoutes.includes(route)) return next()
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(await renderReading(route))
          } catch (error) {
            next(error)
          }
        })
      }
    },
    {
      name: 'omit-personal-donation-qr-assets',
      apply: 'build',
      async closeBundle() {
        for (const name of ['donate-wx.jpg', 'donate-alipay.jpg']) {
          await rm(resolveSiteFile(`./dist/${name}`), { force: true })
        }
      }
    }
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    host: '127.0.0.1'
  },
  preview: {
    host: '127.0.0.1'
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        main: resolveSiteFile('./index.html'),
        en: resolveSiteFile('./en/index.html'),
        cli: resolveSiteFile('./cli/index.html'),
        cliEn: resolveSiteFile('./en/cli/index.html'),
        commercial: resolveSiteFile('./commercial/index.html'),
        commercialEn: resolveSiteFile('./en/commercial/index.html')
      }
    }
  }
})
