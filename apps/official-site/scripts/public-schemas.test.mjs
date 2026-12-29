import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import {
  emitPublicSchemas, publicSchemaNameForUrl, publicSchemaNames, readPublicSchema,
  verifyLivePublicSchemas, verifyPublicSchemaDist
} from './public-schemas.mjs'

const root = resolve(import.meta.dirname, '../../..')

test('accepts only the three exact, established public schema IDs', async () => {
  for (const name of publicSchemaNames) {
    const id = `https://file-viewer.app/schemas/${name}`
    assert.equal(publicSchemaNameForUrl(new URL(id)), name)
    assert.equal(JSON.parse(await readPublicSchema(root, name)).$id, id)
    for (const variant of [id + '?other=1', id + '#other', id.replace('https:', 'http:'),
      id.replace('file-viewer.app', 'doc.file-viewer.app')]) {
      assert.equal(publicSchemaNameForUrl(new URL(variant)), undefined)
    }
  }
  assert.equal(publicSchemaNameForUrl(new URL('https://file-viewer.app/schemas/missing.schema.json')), undefined)
  await assert.rejects(readPublicSchema(root, '../package.json'), /Unknown public schema/)
})

test('fails when a schema ID does not match its canonical source path', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'fv-public-schema-source-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, 'ecosystem'))
  const name = publicSchemaNames[0]
  const actual = JSON.parse(await readPublicSchema(root, name))
  await writeFile(join(dir, 'ecosystem', name), JSON.stringify({ ...actual, $id: 'https://example.test/schema.json' }))
  await assert.rejects(readPublicSchema(dir, name), /Expected values to be strictly equal/)
  await writeFile(join(dir, 'ecosystem', name), '{')
  await assert.rejects(readPublicSchema(dir, name), SyntaxError)
})

test('emits exact source bytes and rejects a missing or tampered schema asset', async t => {
  const dist = await mkdtemp(join(tmpdir(), 'fv-public-schema-dist-'))
  t.after(() => rm(dist, { recursive: true, force: true }))
  await emitPublicSchemas(root, dist)
  await verifyPublicSchemaDist(root, dist)
  for (const name of publicSchemaNames) {
    assert.deepEqual(await readFile(join(dist, 'schemas', name)), await readPublicSchema(root, name))
  }
  const path = join(dist, 'schemas', publicSchemaNames[0])
  await writeFile(path, '{}')
  await assert.rejects(verifyPublicSchemaDist(root, dist), /Built public schema differs/)
  await rm(path)
  await assert.rejects(verifyPublicSchemaDist(root, dist), { code: 'ENOENT' })
})

test('requires live 200 schema JSON and rejects HTTP errors, redirects, HTML and stale bytes', async t => {
  const assets = new Map(await Promise.all(publicSchemaNames.map(async name => [`/schemas/${name}`, await readPublicSchema(root, name)])))
  const requests = []
  let invalid = null
  const server = createServer((req, res) => {
    requests.push(req.url)
    const bytes = assets.get(req.url)
    if (!bytes) return res.writeHead(404).end()
    if (invalid === '404') return res.writeHead(404).end()
    if (invalid === 'redirect') return res.writeHead(302, { Location: req.url }).end()
    if (invalid === 'html') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(bytes)
    res.writeHead(200, { 'Content-Type': 'application/schema+json; charset=utf-8' })
    res.end(invalid === 'stale' ? '{}' : bytes)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const origin = `http://127.0.0.1:${server.address().port}`
  await verifyLivePublicSchemas(root, origin)
  assert.deepEqual(requests, [...assets.keys()])
  for (const [mode, pattern] of [
    ['404', /Public schema HTTP status/], ['redirect', /fetch failed/],
    ['html', /Public schema content type/], ['stale', /Live public schema differs/]
  ]) {
    invalid = mode
    await assert.rejects(verifyLivePublicSchemas(root, origin), pattern)
  }
})
