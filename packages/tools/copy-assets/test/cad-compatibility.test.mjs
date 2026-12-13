import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { copyFileViewerAssets } from '../dist/index.js'

test('CAD selection rehydrates retired runtime routes, keeps attribution, and owns only its copies', async t => {
  const targetDir = await mkdtemp(join(tmpdir(), 'viewer-aliases-'))
  t.after(() => rm(targetDir, { recursive: true, force: true }))
  const copy = () => copyFileViewerAssets({ targetDir, rendererIds: ['cad'] })
  await copy()
  const receipt = () => readFile(join(targetDir, 'file-viewer-copy-assets.receipt.json'), 'utf8')
  const first = await receipt()
  const { files } = JSON.parse(first)
  for (const name of ['dwfv-render.wasm', 'dwg-worker.js', 'libredwg-web.js', 'libredwg-web.wasm']) {
    const expected = await readFile(join(targetDir, 'wasm/cad', name))
    for (const version of ['0.8.0', '0.8.1', '0.8.3', '0.8.4']) {
      const path = 'wasm/cad/' + version + '/' + name
      const entry = files.find(file => file.path === path)
      assert.ok(entry, path)
      assert.deepEqual(entry.copyGroups, ['cad'])
      assert.equal(entry.sha256, createHash('sha256').update(expected).digest('hex'))
      assert.ok(expected.equals(await readFile(join(targetDir, path))), path)
    }
  }
  for (const version of ['0.8.1', '0.8.3']) {
    for (const name of ['CORRESPONDING_SOURCE_NOTICE.txt', 'GPL-3.0.txt', 'LICENSE', 'NOTICE']) {
      assert.ok((await readFile(join(targetDir, 'wasm/cad', version, name))).length)
    }
  }
  await copy()
  assert.equal(await receipt(), first)
  const modified = join(targetDir, 'wasm/cad/0.8.1/libredwg-web.wasm')
  await writeFile(modified, 'host change')
  await assert.rejects(copy, /modified|conflict/i)
  assert.equal(await readFile(modified, 'utf8'), 'host change')
  assert.equal(await receipt(), first)
})
