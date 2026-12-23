import { resolve } from 'node:path'
import { buildBrowserRuntime } from '../../../build-support/build-browser-runtime.mjs'

await buildBrowserRuntime({
  packageDir: resolve(import.meta.dirname, '..'),
  entries: ['index', 'engine'],
  requiredVersions: { katex: '0.18.2', mermaid: '12.4.1', 'es-toolkit': '1.53.1' },
  readmeLicensePackages: ['fastdom']
})
