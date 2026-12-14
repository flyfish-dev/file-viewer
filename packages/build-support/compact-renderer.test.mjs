import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { compactRenderer } from './compact-renderer.mjs'

async function fixture(t, overrides = {}, extra = []) {
  const root = await mkdtemp(join(tmpdir(), 'renderer-compact-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const files = ['dist', '!dist/view.d.ts', '!dist/leaf.d.ts', '!dist/leaf.js',
    '!dist/shared.d.ts', '!dist/optional.d.ts', ...extra]
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'example', type: 'module', files }))
  await mkdir(join(root, 'dist'))
  await mkdir(join(root, 'src'))
  for (const [name, code] of Object.entries({
    index: 'export const open = () => import("./view.js");',
    view: 'import { value } from "./leaf.js"; export { state } from "./shared.js"; export { value }; export const more = () => import("./optional.js");',
    leaf: 'export const value = "✓";',
    optional: 'export { state } from "./shared.js";',
    shared: 'export const state = {};',
    ...overrides,
  })) {
    await writeFile(join(root, 'src', name + '.ts'), code)
    await writeFile(join(root, 'dist', name + '.js'), code)
  }
  return root
}

test('fold only one-owner leaves; keep the public entry, shared identity and lazy chunks', async t => {
  const root = await fixture(t)
  const entry = join(root, 'dist/index.js')
  const before = await readFile(entry)
  await compactRenderer(root)
  assert.deepEqual(await readFile(entry), before)
  await unlink(join(root, 'dist/leaf.js'))
  const source = await readFile(join(root, 'dist/view.js'), 'utf8')
  assert.doesNotMatch(source, /leaf\.js/)
  assert.match(source, /import\("\.\/optional\.js"\)/)
  const { open } = await import(pathToFileURL(entry))
  const view = await open()
  assert.equal(view.value, '✓')
  assert.equal((await view.more()).state, view.state)
})

test('reject missing, shared, dynamically loaded or non-local leaves before writing', async t => {
  for (const [code, extra] of [
    [{ view: 'export {}' }],
    [{ optional: 'export { value } from "./leaf.js";' }],
    [{ view: 'export const load = () => import("./leaf.js");' }],
    [{}, ['!dist/../private.d.ts']],
    [{}, ['!dist/index.js']],
    [{ leaf: '/*! retained */ export const value = "test";' }],
    [{ view: 'export const load = () => import(/* @vite-ignore */ "./leaf.js")' }],
  ]) {
    const root = await fixture(t, code, extra)
    const entry = join(root, 'dist/view.js')
    const before = await readFile(entry)
    await assert.rejects(compactRenderer(root))
    assert.deepEqual(await readFile(entry), before)
  }
})

test('do not write linked outputs', async t => {
  for (const linkFile of [link, symlink]) {
    const root = await fixture(t)
    const file = join(root, 'dist/view.js')
    const source = join(root, 'src/view.ts')
    const original = await readFile(source)
    await unlink(file)
    await linkFile(source, file)
    await assert.rejects(compactRenderer(root), /view\.js/)
    assert.deepEqual(await readFile(source), original)
  }
})
