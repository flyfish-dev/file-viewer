import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstat, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

export const cadLocaleGenerator = 'packages/core/scripts/build-locale-exports.mjs'
const fixedInputs = [
  'packages/core/package.json', 'packages/core/tsconfig.json',
  'packages/renderers/cad/package.json', 'packages/renderers/cad/tsconfig.json',
  'packages/core/scripts/fix-core-esm-extensions.mjs',
  'packages/components/web/scripts/amd-entry.mjs',
  'packages/components/web-full/scripts/offline-asset-sanitize.mjs'
]
const jsonInputs = new Set(fixedInputs.filter(path => path.endsWith('.json')))
const sortedJson = value => Array.isArray(value) ? value.map(sortedJson)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortedJson(value[key])]))
    : value

export const cadPreferredSourceHashMode = path => jsonInputs.has(path) ? 'json' : 'bytes'
export const cadSourceSnapshotIdentifier = (version, revision) => {
  assert.match(version, /^\d+\.\d+\.\d+$/, 'An explicit source version is required')
  if (revision === undefined || revision === '') return version
  assert.ok(typeof revision === 'string' && revision.length <= 48 &&
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(revision), 'An explicit safe CAD source revision is required')
  return `${version}-${revision}`
}
export const cadPreferredSourceDigest = (path, bytes) => createHash('sha256').update(
  jsonInputs.has(path) ? Buffer.from(JSON.stringify(sortedJson(JSON.parse(bytes.toString('utf8'))))) : bytes
).digest('hex')

/** The producer and verifier must own exactly the same input membership. */
export async function listCadPreferredSourcePaths(root) {
  const paths = [...fixedInputs]
  async function walk(relative) {
    const info = await lstat(join(root, relative))
    assert.ok(info.isDirectory() && !info.isSymbolicLink(), 'Unsafe CAD preferred-source directory')
    for (const entry of await readdir(join(root, relative), { withFileTypes: true })) {
      assert.ok(!entry.isSymbolicLink(), 'Unsafe CAD preferred-source symlink')
      const next = `${relative}/${entry.name}`
      if (entry.isDirectory()) await walk(next)
      else { assert.ok(entry.isFile(), 'Unsafe CAD preferred-source input'); paths.push(next) }
    }
  }
  // Historical snapshots did not contain a locale generator. Enumerate
  // their actual membership, but require the generator for new output.
  if ((await readdir(join(root, 'packages/core/scripts'))).includes('build-locale-exports.mjs')) {
    paths.push(cadLocaleGenerator)
  }
  // The legacy text-decoder package entry was added after the original source
  // snapshots. A current source tree must retain both physical entries and the
  // corresponding npm file-list declarations; historical snapshots without
  // either still have the same preferred-source membership.
  const coreRoot = 'packages/core'
  const legacyEntryNames = ['text-encoding.js', 'text-encoding.d.ts']
  const coreManifest = JSON.parse(await readFile(join(root, coreRoot, 'package.json'), 'utf8'))
  const entries = await readdir(join(root, coreRoot), { withFileTypes: true })
  const declared = legacyEntryNames.filter(name => coreManifest.files?.includes(name))
  const present = legacyEntryNames.filter(name => entries.some(entry => entry.name === name))
  if (declared.length || present.length) {
    assert.equal(declared.length, legacyEntryNames.length, 'CAD legacy text entry must declare both npm files')
    assert.equal(present.length, legacyEntryNames.length, 'CAD legacy text entry must contain both physical files')
    for (const name of legacyEntryNames) {
      const path = `${coreRoot}/${name}`
      const info = await lstat(join(root, path))
      assert.ok(info.isFile() && !info.isSymbolicLink(), 'Unsafe CAD legacy text entry: ' + path)
      paths.push(path)
    }
  }
  await walk('packages/core/src')
  await walk('packages/renderers/cad/src')
  return paths.sort()
}
