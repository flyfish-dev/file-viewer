import { execFileSync } from 'node:child_process'
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const require = createRequire(import.meta.url)

// Run after building core, doc, renderer-word and react: this intentionally
// checks the emitted public declarations with the real TypeScript CLI.
test('official plugins compile in strict typed ViewerOptions without weakening custom handlers', () => {
  execFileSync(process.execPath, [
    require.resolve('typescript/bin/tsc'),
    '--project', fileURLToPath(new URL('./fixtures/renderer-options/tsconfig.json', import.meta.url)),
    '--pretty', 'false',
  ], { encoding: 'utf8', stdio: 'pipe' })
})

// Resolve like a fresh install. A workspace checkout also exposes dev-only
// dependencies, so a direct import there can hide a missing type dependency.
test('PPTX declarations work without the model or chart development SDKs', async t => {
  const owner = fileURLToPath(new URL('../packages/renderers/pptx/', import.meta.url))
  const metadata = JSON.parse(await readFile(join(owner, 'package.json'), 'utf8'))
  const dir = await mkdtemp(join(tmpdir(), 'pptx-types-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const modules = join(dir, 'node_modules')
  const pkg = join(modules, metadata.name)
  await mkdir(pkg, { recursive: true })
  await copyFile(join(owner, 'package.json'), join(pkg, 'package.json'))
  await cp(join(owner, 'dist'), join(pkg, 'dist'), {
    recursive: true,
    filter: path => !extname(path) || path.endsWith('.d.ts')
  })
  for (const name of Object.keys(metadata.dependencies)) {
    if (name.startsWith('@types/')) {
      await cp(await realpath(join(owner, 'node_modules', name)), join(modules, name), { recursive: true })
    }
  }
  await writeFile(join(dir, 'consumer.mts'), `
    import { PptxPresentation, PptxViewer, type PptxPlaybackOptions } from '@file-viewer/pptx'
    import { createPptxWorker } from '@file-viewer/pptx/worker'
    const options: PptxPlaybackOptions = { animations: true, transitions: true }
    export { PptxPresentation, PptxViewer, createPptxWorker, options }
  `)
  for (const [module, resolution] of [['NodeNext', 'NodeNext'], ['ESNext', 'Bundler']]) {
    execFileSync(process.execPath, [
      require.resolve('typescript/bin/tsc'), 'consumer.mts', '--strict', '--noEmit', '--skipLibCheck', 'false',
      '--target', 'ES2021', '--module', module, '--moduleResolution', resolution, '--lib', 'ES2021,DOM,DOM.Iterable',
      '--typeRoots', './empty-types', '--pretty', 'false'
    ], { cwd: dir, encoding: 'utf8', stdio: 'pipe' })
  }
})
