import { build as buildBundle } from 'esbuild'
import { captureBundleEvidence } from '../../../build-support/bundle-evidence.mjs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const evidence = captureBundleEvidence(buildBundle, packageDir, 'workers')
const build = options => evidence.build(options)
const workerOutput = resolve(packageDir, 'dist/hangul.worker.js')
const parserOutput = resolve(packageDir, 'dist/hangul.parser.js')
const stripTrailingWhitespace = async filename => {
  const source = await readFile(filename, 'utf8')
  await writeFile(filename, source.replace(/[ \t]+$/gm, ''))
}

await build({
  entryPoints: [resolve(packageDir, 'src/hangul.worker.ts')],
  outfile: workerOutput,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'eof',
})

await build({
  entryPoints: [resolve(packageDir, 'src/hangul.parser.ts')],
  outfile: parserOutput,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2017',
  minify: true,
  legalComments: 'eof',
})

await Promise.all([workerOutput, parserOutput].map(stripTrailingWhitespace))

console.log('[renderer-hangul] Built standalone module Worker and legacy-bundler-safe parser fallback.')

await evidence.finish()

// Both public parser paths are self-contained. Only the type declarations
// reference these private modules, not the emitted JavaScript.
for (const file of ['parser.js', 'model.js']) {
  await rm(resolve(packageDir, 'dist', file), { force: true })
}
