import { build as buildBundle } from 'esbuild'
import { captureBundleEvidence } from '../../../build-support/bundle-evidence.mjs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const evidence = captureBundleEvidence(buildBundle, packageDir, 'worker')
const build = options => evidence.build(options)
const outfile = resolve(packageDir, 'dist/worker/sheet.worker.js')
const coreRoot = dirname(fileURLToPath(import.meta.resolve('@file-viewer/core/package.json')))
const decoder = resolve(coreRoot, 'dist/source/textEncoding.js')

// Keep the full legacy codec out of the default XLSX worker. The stable sibling
// URL works for copied assets and disconnected, self-hosted deployments.
await build({
  entryPoints: [fileURLToPath(import.meta.resolve('styled-exceljs/dist/cpexcel'))],
  bundle: true, format: 'esm', platform: 'browser', target: ['es2019'], minify: true,
  // Tables contain literal tab/newline characters. Quote them with escapes so that
  // formatters or Git cannot strip a character from the mapping at a physical EOL.
  supported: { 'template-literal': false },
  outfile: resolve(packageDir, 'dist/worker/sheet.codepages.js')
})

await build({
  plugins: [{name: 'lazy-spreadsheet-codepages', setup(build) {
    build.onResolve({filter: /^styled-exceljs\/dist\/cpexcel$/}, () => ({path: './sheet.codepages.js', external: true}))
  }}],
  bundle: true,
  // The standalone Worker uses only the three decoder functions re-exported by
  // Core's headless entry. Its format registry and asset catalog run at import
  // time, so tree shaking the barrel alone would still ship both registries.
  alias: { '@file-viewer/core/headless': decoder },
  conditions: ['file-viewer-custom-locales', 'module'],
  entryPoints: [resolve(packageDir, 'src/spreadsheet/worker/sheetjs/sheet.worker.ts')],
  format: 'esm',
  minify: true,
  outfile,
  platform: 'browser',
  target: ['es2019'],
})

const source = await readFile(outfile, 'utf8')
await writeFile(outfile, source.replace(/[ \t]+$/gm, ''))

await evidence.finish()
