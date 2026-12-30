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

test('only the email owner compacts its public ESM entry while preserving exports and lazy loading', async t => {
  const index = 'export const open = () => import("./view.js"); export const label = "email"; export default open;'
  for (const name of ['@file-viewer/renderer-email', '@file-viewer/renderer-email-other']) {
    const root = await fixture(t, { index })
    const manifestPath = join(root, 'package.json')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    await writeFile(manifestPath, JSON.stringify({ ...manifest, name }))
    const entry = join(root, 'dist/index.js')
    const before = await readFile(entry)
    await compactRenderer(root)
    const output = await readFile(entry)
    if (name === '@file-viewer/renderer-email') assert.ok(output.length < before.length)
    else assert.deepEqual(output, before)
    const api = await import(pathToFileURL(entry))
    assert.deepEqual(Object.keys(api).sort(), ['default', 'label', 'open'])
    assert.equal(api.default, api.open)
    assert.equal(api.label, 'email')
    await unlink(join(root, 'dist/leaf.js'))
    const view = await api.open()
    assert.equal(view.value, '✓')
    assert.equal((await view.more()).state, view.state)
  }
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

const viewportUtility = `
export function isPositiveFinite(value) {
  return Number.isFinite(value) && value > 0;
}
export function clampWordScale(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
export function readWordFitViewport(target, request) {
  var _a, _b;
  const width = (_a = request.viewportWidth) !== null && _a !== void 0 ? _a : target.clientWidth;
  const height = (_b = request.viewportHeight) !== null && _b !== void 0 ? _b : target.clientHeight;
  if (![width, height, target.clientWidth, target.clientHeight].every(isPositiveFinite)) {
    return null;
  }
  return { width, height };
}
`
const viewportEntry = `import { clampWordScale, readWordFitViewport } from './wordViewport.js';
export const fit = (target, request, value) => [readWordFitViewport(target, request), clampWordScale(value, 0.24, 3)];`
async function wordViewportFixture(t, code = {}, name = '@file-viewer/renderer-word') {
  const root = await fixture(t, {
    wordDoc: viewportEntry,
    wordDocx: viewportEntry,
    wordViewport: viewportUtility,
    ...code
  }, ['!dist/wordDoc.d.ts', '!dist/wordDocx.d.ts', '!dist/wordViewport.d.ts', '!dist/wordViewport.js'])
  const path = join(root, 'package.json')
  const pkg = JSON.parse(await readFile(path, 'utf8'))
  await writeFile(path, JSON.stringify({ ...pkg, name }))
  return root
}

test('inline the bounded stateless viewport utility into exactly the two lazy Word owners', async t => {
  const root = await wordViewportFixture(t)
  const original = await readFile(join(root, 'dist/index.js'))
  await compactRenderer(root)
  assert.deepEqual(await readFile(join(root, 'dist/index.js')), original)
  await unlink(join(root, 'dist/wordViewport.js'))
  for (const name of ['wordDoc', 'wordDocx']) {
    const path = join(root, 'dist', name + '.js')
    assert.doesNotMatch(await readFile(path, 'utf8'), /wordViewport\.js/)
    const { fit } = await import(pathToFileURL(path))
    assert.deepEqual(fit({ clientWidth: 640, clientHeight: 480 }, { viewportHeight: 320 }, 7),
      [{ width: 640, height: 320 }, 3])
    assert.deepEqual(fit({ clientWidth: 0, clientHeight: 480 }, { viewportWidth: 640 }, 0.01), [null, 0.24])
  }
})

test('reject additional, missing, dynamic, oversized or stateful Word viewport leaf owners', async t => {
  for (const [code, name] of [
    [{ optional: viewportEntry }],
    [{ wordDocx: 'export {}' }],
    [{ wordDocx: 'export const load = () => import("./wordViewport.js")' }],
    [{ wordViewport: 'let counter = 0;\n' + viewportUtility }],
    [{ wordViewport: viewportUtility + '\n// ' + 'x'.repeat(1024) }],
    [{ wordViewport: viewportUtility.replace('return { width, height };', 'return import("./optional.js");') }],
    [{ wordViewport: viewportUtility.replace('return { width, height };',
      'readWordFitViewport.cached = { width, height }; return readWordFitViewport.cached;') }],
    [{}, 'example']
  ]) {
    const root = await wordViewportFixture(t, code, name)
    const path = join(root, 'dist/wordDoc.js')
    const before = await readFile(path)
    await assert.rejects(compactRenderer(root))
    assert.deepEqual(await readFile(path), before)
  }
})
