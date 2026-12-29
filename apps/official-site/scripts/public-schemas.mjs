import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// The ecosystem files are authoritative. Serve these stable JSON Schema IDs
// without creating a second tracked copy that can drift from the source.
const origin = 'https://file-viewer.app'
export const publicSchemaNames = Object.freeze([
  'capability-manifest.schema.json',
  'format-catalog.schema.json',
  'profile-manifest.schema.json'
])

export function publicSchemaNameForUrl(url) {
  return publicSchemaNames.find(name => url.href === `${origin}/schemas/${name}`)
}

export async function readPublicSchema(root, name) {
  assert.ok(publicSchemaNames.includes(name), `Unknown public schema: ${name}`)
  const bytes = await readFile(join(root, 'ecosystem', name))
  const schema = JSON.parse(bytes)
  assert.equal(schema.$id, `${origin}/schemas/${name}`)
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema')
  assert.equal(schema.type, 'object')
  assert.ok(schema.properties && Array.isArray(schema.required), `Incomplete schema: ${name}`)
  return bytes
}

export async function emitPublicSchemas(root, dist) {
  await mkdir(join(dist, 'schemas'), { recursive: true })
  for (const name of publicSchemaNames) {
    await writeFile(join(dist, 'schemas', name), await readPublicSchema(root, name))
  }
}

export async function verifyPublicSchemaDist(root, dist) {
  for (const name of publicSchemaNames) {
    assert.deepEqual(await readFile(join(dist, 'schemas', name)),
      await readPublicSchema(root, name), `Built public schema differs from ecosystem source: ${name}`)
  }
}

export async function verifyLivePublicSchemas(root, siteOrigin = origin) {
  for (const name of publicSchemaNames) {
    const url = new URL(`/schemas/${name}`, siteOrigin)
    const response = await fetch(url, {
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000)
    })
    assert.equal(response.status, 200, `Public schema HTTP status: ${url}`)
    assert.match(response.headers.get('content-type') || '',
      /^application\/(?:schema\+)?json(?:\s*;|$)/i, `Public schema content type: ${url}`)
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),
      await readPublicSchema(root, name), `Live public schema differs from ecosystem source: ${url}`)
  }
}
