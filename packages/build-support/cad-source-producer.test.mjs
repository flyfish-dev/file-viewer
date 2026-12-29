import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import JSZip from 'jszip'
import { CAD_INTEGRATION_SOURCE, CAD_NATIVE_CORRESPONDING_SOURCES } from './cad-source-offer.mjs'
import { readCadCorrespondingSource, verifyCadPreferredSourceInputs } from './cad-corresponding-source.mjs'
import { cadPreferredSourceDigest, cadSourceSnapshotIdentifier, listCadPreferredSourcePaths } from './cad-preferred-source.mjs'
import { assertCadOutputTree, buildCadStandaloneSource, cadGitBlobDigest, captureCadCommittedInputs,
  captureCadPreferredSource, createDeterministicCadArchive,
  generateCadSourceSnapshot, planCadSourceSnapshot, prepareCadSourcePayload } from './cad-source-producer.mjs'

const root = resolve(import.meta.dirname, '../..')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const priorPromise = readCadCorrespondingSource(root, CAD_INTEGRATION_SOURCE)
const json = value => JSON.stringify(value, null, 2) + '\n'
const previousSanitizerReview = JSON.parse(await readFile(new URL('./reviews/dompurify-3.5.0.json', import.meta.url), 'utf8'))
const sanitizerReview = JSON.parse(await readFile(new URL('./reviews/dompurify-3.5.1.json', import.meta.url), 'utf8'))
const currentSanitizerReview = JSON.parse(await readFile(new URL('./reviews/dompurify-3.5.2.json', import.meta.url), 'utf8'))
const sanitizerReviews = [previousSanitizerReview, sanitizerReview, currentSanitizerReview]
const reviewedSanitizerLock = version => {
  const entry = sanitizerReviews.flatMap(review => review.packages).find(entry => entry.version === version)
  assert.ok(entry, 'Missing reviewed DOMPurify package: ' + version)
  return { version, resolved: entry.resolved, integrity: entry.integrity, license: entry.license,
    optionalDependencies: structuredClone(entry.optionalDependencies) }
}
async function temporary(t) {
  const path = await mkdtemp(join(tmpdir(), 'cad-source-producer-test-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  // The source-root guard uses canonical paths; macOS /var may be an alias.
  return (await import('node:fs/promises')).realpath(path)
}
async function put(root, path, bytes) {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), bytes)
  await chmod(join(root, path), 0o644)
}
async function fixture(t, version = '9.8.7') {
  const path = await temporary(t)
  for (const input of await captureCadPreferredSource(root)) await put(path, input.path, input.bytes)
  for (const directory of ['packages/core', 'packages/renderers/cad']) {
    const name = directory + '/package.json'
    const manifest = JSON.parse(await readFile(join(path, name)))
    manifest.version = version
    if (directory.endsWith('/cad')) manifest.dependencies['@file-viewer/core'] = 'workspace:' + version
    await put(path, name, json(manifest))
  }
  await put(path, 'package.json', json({ name: 'cad-test-source', version }))
  await copyFile(join(root, 'packages/renderers/cad/CORRESPONDING_SOURCE.zip'), join(path, 'packages/renderers/cad/CORRESPONDING_SOURCE.zip'))
  return path
}
async function inventory(root, prefix = '') {
  const entries = []
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix ? prefix + '/' + entry.name : entry.name
    if (entry.isDirectory()) entries.push(...await inventory(root, path))
    else entries.push({ path, sha256: hash(await readFile(join(root, path))) })
  }
  return entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
}

test('new physical text-decoder entries are paired preferred source while historical snapshots remain valid', async t => {
  const source = await fixture(t)
  const names = ['text-encoding.js', 'text-encoding.d.ts']
  const paths = names.map(name => `packages/core/${name}`)
  const manifestPath = join(source, 'packages/core/package.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const current = await listCadPreferredSourcePaths(source)
  for (const path of paths) assert.ok(current.includes(path))
  const jsBytes = await readFile(join(source, paths[0]))
  const typesBytes = await readFile(join(source, paths[1]))

  await rm(join(source, paths[1]))
  await assert.rejects(listCadPreferredSourcePaths(source), /both physical files/)
  await symlink('text-encoding.js', join(source, paths[1]))
  await assert.rejects(listCadPreferredSourcePaths(source), /Unsafe CAD legacy text entry/)
  await rm(join(source, paths[1]))
  await put(source, paths[1], typesBytes)
  const partial = { ...manifest, files: manifest.files.filter(name => name !== names[1]) }
  await writeFile(manifestPath, json(partial))
  await assert.rejects(listCadPreferredSourcePaths(source), /both npm files/)

  // Historical manifests did not declare these entries and contained neither.
  const historical = { ...manifest, files: manifest.files.filter(name => !names.includes(name)) }
  await writeFile(manifestPath, json(historical))
  await assert.rejects(listCadPreferredSourcePaths(source), /both npm files/)
  for (const path of paths) await rm(join(source, path))
  assert.deepEqual(await listCadPreferredSourcePaths(source), current.filter(path => !paths.includes(path)))

  await put(source, paths[0], jsBytes)
  await put(source, paths[1], typesBytes)
  await writeFile(manifestPath, json(manifest))
  assert.deepEqual(await listCadPreferredSourcePaths(source), current)
})

test('shared input digests preserve JSON formatting tolerance and reject semantic changes', () => {
  const path = 'packages/core/package.json'
  assert.equal(cadPreferredSourceDigest(path, Buffer.from('{"b":2,"a":1}')),
    cadPreferredSourceDigest(path, Buffer.from('{\n "a": 1, "b": 2\n}')))
  assert.notEqual(cadPreferredSourceDigest(path, Buffer.from('{"a":1}')),
    cadPreferredSourceDigest(path, Buffer.from('{"a":2}')))
  assert.notEqual(cadPreferredSourceDigest('packages/core/src/a.ts', Buffer.from('x')),
    cadPreferredSourceDigest('packages/core/src/a.ts', Buffer.from('x\n')))
})

test('new source membership replaces dropped files and includes newly added language modules', async t => {
  const source = await fixture(t), prior = await priorPromise
  const removed = 'packages/core/src/assets.ts'
  await rm(join(source, removed))
  await put(source, 'packages/core/src/i18n/new-language.ts', 'export const language = "synthetic"\n')
  const payload = await prepareCadSourcePayload(source, '9.8.7', prior)
  assert.ok(!payload.files.has(removed))
  assert.ok(payload.files.has('packages/core/src/i18n/new-language.ts'))
  assert.deepEqual(payload.preferred.map(input => input.path), await listCadPreferredSourcePaths(source))
  const manifest = { preferredSourceInputs: payload.preferred }
  await verifyCadPreferredSourceInputs(source, manifest)
  await put(source, 'packages/core/src/i18n/late.ts', 'export {}\n')
  await assert.rejects(verifyCadPreferredSourceInputs(source, manifest), /omits or adds/)
})

test('the standalone build runs the exact Core locale generator once and retains its input digest', async t => {
  const source = await fixture(t), prior = await priorPromise
  const generator = 'packages/core/scripts/build-locale-exports.mjs'
  const first = await prepareCadSourcePayload(source, '9.8.7', prior)
  const original = await readFile(join(root, generator))
  assert.deepEqual(first.files.get(generator), original)
  assert.equal(first.preferred.find(input => input.path === generator).sha256, hash(original))
  const script = first.files.get('build.mjs')
  assert.equal(hash(script), '6eb545485cbc3c92e97e7d775cc4862fc558506941a63b04291a3efe639498b9')
  assert.equal(script.toString().match(/await buildLocaleExports\(/g)?.length, 1)
  assert.ok(script.toString().indexOf('program.emit()') < script.toString().indexOf('await buildLocaleExports('))
  assert.ok(script.toString().indexOf('await buildLocaleExports(') < script.toString().indexOf('await build({'))
  const updated = new Map(prior.files)
  updated.set('build.mjs', script)
  const again = await prepareCadSourcePayload(source, '9.8.7', { ...prior, files: updated })
  assert.deepEqual(again.files.get('build.mjs'), script)
  updated.set('build.mjs', Buffer.concat([script, Buffer.from('// unexpected drift')]))
  await assert.rejects(prepareCadSourcePayload(source, '9.8.7', { ...prior, files: updated }), /unreviewed CAD build recipe/i)
  await put(source, generator, 'throw new Error("changed")\n')
  await assert.rejects(verifyCadPreferredSourceInputs(source, { preferredSourceInputs: first.preferred }), /source is stale/)
  await rm(join(source, generator))
  await assert.rejects(verifyCadPreferredSourceInputs(source, { preferredSourceInputs: first.preferred }), /omits or adds/)
  const { plan } = await planCadSourceSnapshot({ sourceRoot: source, version: '9.8.7' })
  assert.ok(plan.blockers.some(reason => reason.includes(generator)))
})

test('standalone adaptations retain grants and only update local metadata and reviewed native packages', async t => {
  const source = await fixture(t), prior = await priorPromise
  const payload = await prepareCadSourcePayload(source, '9.8.7', prior)
  for (const [path, bytes] of prior.files)
    if (path.startsWith('LICENSES/') || /LICENSE|NOTICE|^PRIOR_/.test(path)) assert.deepEqual(payload.files.get(path), bytes)
  const core = JSON.parse(payload.files.get('packages/core/package.json'))
  const cad = JSON.parse(payload.files.get('packages/renderers/cad/package.json'))
  assert.equal(core.scripts, undefined)
  assert.equal(core.devDependencies, undefined)
  assert.equal(cad.dependencies['@file-viewer/core'], '9.8.7')
  assert.equal(payload.preferred.find(input => input.path === 'packages/renderers/cad/package.json').sha256,
    cadPreferredSourceDigest('packages/renderers/cad/package.json', await readFile(join(source, 'packages/renderers/cad/package.json'))))
  const oldLock = JSON.parse(prior.files.get('package-lock.json')), lock = JSON.parse(payload.files.get('package-lock.json'))
  assert.equal(lock.packages['packages/core'].version, '9.8.7')
  assert.equal(lock.packages['packages/renderers/cad'].dependencies['@file-viewer/core'], '9.8.7')
  const nativeRefresh = oldLock.packages['node_modules/@flyfish-dev/cad-viewer'].version !==
    cad.dependencies['@flyfish-dev/cad-viewer']
  for (const [path, entry] of Object.entries(oldLock.packages)) {
    if (!path || ['packages/core', 'packages/renderers/cad'].includes(path)) continue
    if (path === 'node_modules/dompurify' && entry.version !== core.dependencies.dompurify) {
      const review = sanitizerReviews.find(({ transition }) =>
        transition.from === entry.version && transition.to === core.dependencies.dompurify)
      assert.ok(review, 'The standalone sanitizer transition must have an exact review')
      assert.deepEqual(entry, reviewedSanitizerLock(review.transition.from))
      assert.deepEqual(lock.packages[path], reviewedSanitizerLock(review.transition.to))
      continue
    }
    const refreshed = nativeRefresh && CAD_NATIVE_CORRESPONDING_SOURCES.find(source =>
      source.npm && path === 'node_modules/' + source.npm.name)
    if (!refreshed) assert.deepEqual(lock.packages[path], entry)
    else {
      const { name, version, integrity } = refreshed.npm
      const expected = { ...entry, version, integrity,
        resolved: `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz` }
      if (name === '@flyfish-dev/cad-viewer') expected.dependencies = {
        ...entry.dependencies, 'dwf-viewer': '^' + lock.packages['node_modules/dwf-viewer'].version
      }
      assert.deepEqual(lock.packages[path], expected)
    }
  }
  const change = payload.transformations.find(entry => entry.path === 'build.mjs')
  if (change) {
    assert.equal(change.kind, 'core-locale-exports')
    assert.equal(change.previous, hash(prior.files.get('build.mjs')))
    assert.equal(change.sha256, hash(payload.files.get('build.mjs')))
    const hook = `const { buildLocaleExports } = await import('./packages/core/scripts/build-locale-exports.mjs')
await buildLocaleExports(join(root, 'packages/core/dist'))
`
    assert.equal(payload.files.get('build.mjs').toString().replace(hook, ''), prior.files.get('build.mjs').toString())
  } else {
    assert.deepEqual(payload.files.get('build.mjs'), prior.files.get('build.mjs'))
  }
  const revised = await prepareCadSourcePayload(source, '9.8.7', {
    ...prior, manifest: { ...prior.manifest, sourceRevision: 'r1' }
  })
  assert.equal(revised.priorReadme, `PRIOR_QUALIFICATION_${prior.manifest.releaseVersion}-r1_README.md`)
  assert.deepEqual(revised.files.get(revised.priorReadme), prior.files.get('README.md'))
})

test('the reviewed DOMPurify refresh updates exactly the standalone pins and retains every original grant', async t => {
  const source = await fixture(t), currentPrior = await priorPromise
  const rootManifestPath = 'package.json', coreManifestPath = 'packages/core/package.json'
  const lockPath = 'package-lock.json', sanitizerPath = 'node_modules/dompurify'
  const files = new Map(currentPrior.files)
  for (const path of [rootManifestPath, coreManifestPath]) {
    const manifest = JSON.parse(files.get(path))
    manifest.dependencies.dompurify = '3.4.17'
    files.set(path, Buffer.from(json(manifest)))
  }
  const oldLock = JSON.parse(files.get(lockPath))
  oldLock.packages[''].dependencies.dompurify = '3.4.17'
  oldLock.packages['packages/core'].dependencies.dompurify = '3.4.17'
  oldLock.packages[sanitizerPath] = {
    version: '3.4.17',
    resolved: 'https://registry.npmjs.org/dompurify/-/dompurify-3.4.17.tgz',
    integrity: 'sha512-B/pSlYVHQ58kqISD/yDjuJ1yfzI34m1gF4lAod2bwSRhiN4K5Cl3H8Af7hqB2PmTL911tdEudnnXn5FnhRoz0w==',
    license: '(MPL-2.0 OR Apache-2.0)',
    optionalDependencies: { '@types/trusted-types': '^2.0.7' }
  }
  const lockBytes = Buffer.from(json(oldLock))
  files.set(lockPath, lockBytes)
  const prior = { ...currentPrior, files }
  const worktreeManifest = JSON.parse(await readFile(join(source, coreManifestPath)))
  worktreeManifest.dependencies.dompurify = '3.4.18'
  await put(source, coreManifestPath, json(worktreeManifest))

  const result = await prepareCadSourcePayload(source, '9.8.7', prior)
  const updated = {
    version: '3.4.18',
    resolved: 'https://registry.npmjs.org/dompurify/-/dompurify-3.4.18.tgz',
    integrity: 'sha512-ofe3wI/uNm68HInABYFJYqQxRw1EaKAjNdrFVKqjUY+UZurvNd2L/HuQe097s/4RivWiZyP6tT7aoT8atjfhwg=='
  }
  for (const path of [rootManifestPath, coreManifestPath])
    assert.equal(JSON.parse(result.files.get(path)).dependencies.dompurify, updated.version)
  const lock = JSON.parse(result.files.get(lockPath))
  assert.equal(lock.packages[''].dependencies.dompurify, updated.version)
  assert.equal(lock.packages['packages/core'].dependencies.dompurify, updated.version)
  assert.deepEqual(lock.packages[sanitizerPath], { ...oldLock.packages[sanitizerPath], ...updated })
  for (const [path, entry] of Object.entries(oldLock.packages))
    if (path.startsWith('node_modules/') && path !== sanitizerPath) assert.deepEqual(lock.packages[path], entry)
  for (const [path, bytes] of files)
    if (/LICENSE|NOTICE|^PRIOR_/.test(path)) assert.deepEqual(result.files.get(path), bytes)
  assert.deepEqual(files.get(lockPath), lockBytes)
  assert.deepEqual(result.transformations.find(entry => entry.kind === 'reviewed-core-dependency'), {
    path: lockPath, kind: 'reviewed-core-dependency', package: { name: 'dompurify', ...updated }
  })

  const unreviewedLock = structuredClone(oldLock)
  unreviewedLock.packages[sanitizerPath].optionalDependencies['@types/trusted-types'] = '^3.0.0'
  const alteredFiles = new Map(files)
  alteredFiles.set(lockPath, Buffer.from(json(unreviewedLock)))
  await assert.rejects(prepareCadSourcePayload(source, '9.8.7', { ...prior, files: alteredFiles }),
    /Unreviewed standalone DOMPurify lock entry/)
  worktreeManifest.dependencies['unreviewed-dependency'] = '1.0.0'
  await put(source, coreManifestPath, json(worktreeManifest))
  await assert.rejects(prepareCadSourcePayload(source, '9.8.7', prior), /external dependencies changed/)
  delete worktreeManifest.dependencies['unreviewed-dependency']
  for (const version of ['3.4.19', '3.5.0']) {
    worktreeManifest.dependencies.dompurify = version
    await put(source, coreManifestPath, json(worktreeManifest))
    await assert.rejects(prepareCadSourcePayload(source, '9.8.7', prior), /review a new standalone lock/)
  }
})

// Historical transitions must keep testing their own input pins after the retained
// production archive moves forward. Only these test fixtures are reconstructed.
async function sanitizerFixture(t, before, after) {
  const source = await fixture(t)
  const prior = await priorPromise
  const files = new Map(prior.files)
  for (const path of ['package.json', 'packages/core/package.json']) {
    const pkg = JSON.parse(files.get(path))
    pkg.dependencies.dompurify = before
    files.set(path, Buffer.from(json(pkg)))
  }
  const corePath = 'packages/core/package.json'
  const manifest = JSON.parse(await readFile(join(source, corePath)))
  manifest.dependencies.dompurify = after
  await put(source, corePath, json(manifest))
  const lock = JSON.parse(files.get('package-lock.json'))
  for (const path of ['', 'packages/core']) lock.packages[path].dependencies.dompurify = before
  lock.packages['node_modules/dompurify'] = reviewedSanitizerLock(before)
  files.set('package-lock.json', Buffer.from(json(lock)))
  return { source, prior: { ...prior, files } }
}

for (const { transition: { from, to } } of sanitizerReviews) {
  test(`the reviewed DOMPurify ${from} to ${to} transition changes only exact pins and retains original grants`, async t => {
    const { source, prior } = await sanitizerFixture(t, from, to)
    const lockPath = 'package-lock.json', sanitizerPath = 'node_modules/dompurify'
    const oldBytes = prior.files.get(lockPath)
    const oldLock = JSON.parse(oldBytes)
    assert.deepEqual(oldLock.packages[sanitizerPath], reviewedSanitizerLock(from))
    const result = await prepareCadSourcePayload(source, '9.8.7', prior)
    const lock = JSON.parse(result.files.get(lockPath))
    for (const path of ['package.json', 'packages/core/package.json'])
      assert.equal(JSON.parse(result.files.get(path)).dependencies.dompurify, to)
    for (const path of ['', 'packages/core']) assert.equal(lock.packages[path].dependencies.dompurify, to)
    assert.deepEqual(lock.packages[sanitizerPath], reviewedSanitizerLock(to))
    for (const [path, entry] of Object.entries(oldLock.packages))
      if (path.startsWith('node_modules/') && path !== sanitizerPath) assert.deepEqual(lock.packages[path], entry)
    for (const [path, bytes] of prior.files)
      if (/LICENSE|COPYING|NOTICE|^PRIOR_/.test(path)) assert.deepEqual(result.files.get(path), bytes)
    assert.deepEqual(prior.files.get(lockPath), oldBytes)
    assert.deepEqual(result.transformations.find(entry => entry.kind === 'reviewed-core-dependency'), {
      path: lockPath, kind: 'reviewed-core-dependency', package: {
        name: 'dompurify', version: to, resolved: reviewedSanitizerLock(to).resolved,
        integrity: reviewedSanitizerLock(to).integrity
      }
    })

    for (const changed of [
      { version: '3.4.17' },
      { resolved: `https://example.invalid/dompurify-${from}.tgz` },
      { integrity: 'sha512-' + 'A'.repeat(86) + '==' },
      { license: 'MIT' },
      { optionalDependencies: { '@types/trusted-types': '^3.0.0' } },
      { dependencies: { 'unreviewed-package': '1.0.0' } }
    ]) {
      const altered = structuredClone(oldLock)
      Object.assign(altered.packages[sanitizerPath], changed)
      const files = new Map(prior.files)
      files.set(lockPath, Buffer.from(json(altered)))
      await assert.rejects(prepareCadSourcePayload(source, '9.8.7', { ...prior, files }),
        /Unreviewed standalone DOMPurify lock entry/)
    }
    for (const path of ['', 'packages/core']) {
      const altered = structuredClone(oldLock)
      altered.packages[path].dependencies.dompurify = '3.4.17'
      const files = new Map(prior.files)
      files.set(lockPath, Buffer.from(json(altered)))
      await assert.rejects(prepareCadSourcePayload(source, '9.8.7', { ...prior, files }),
        /Unreviewed standalone DOMPurify .* lock pin/)
    }
    const alteredRoot = JSON.parse(prior.files.get('package.json'))
    alteredRoot.dependencies.dompurify = '3.4.17'
    const alteredFiles = new Map(prior.files)
    alteredFiles.set('package.json', Buffer.from(json(alteredRoot)))
    await assert.rejects(prepareCadSourcePayload(source, '9.8.7', { ...prior, files: alteredFiles }),
      /Unreviewed standalone DOMPurify root pin/)
    const manifestPath = 'packages/core/package.json'
    const manifest = JSON.parse(await readFile(join(source, manifestPath)))
    for (const version of ['3.4.17', '3.4.19', to === '3.5.2' ? '3.5.3' : to === '3.5.1' ? '3.5.2' : '3.5.1', '^3.5.0', '^' + to]) {
      manifest.dependencies.dompurify = version
      await put(source, manifestPath, json(manifest))
      await assert.rejects(prepareCadSourcePayload(source, '9.8.7', prior), /review a new standalone lock/)
    }
  })
}

test('published DOMPurify review retains byte-exact Apache and MPL grants and installed dependency metadata', async () => {
  assert.deepEqual(previousSanitizerReview.transition, { from: '3.4.18', to: '3.5.0' })
  assert.deepEqual(sanitizerReview.transition, { from: '3.5.0', to: '3.5.1' })
  assert.deepEqual(currentSanitizerReview.transition, { from: '3.5.1', to: '3.5.2' })
  const metadataKeys = ['license', 'dependencies', 'optionalDependencies', 'peerDependencies', 'engines']
  for (const [index, review] of sanitizerReviews.entries()) {
    const [before, after] = review.packages
    assert.equal(before.version, review.transition.from)
    assert.equal(after.version, review.transition.to)
    if (index > 0) assert.deepEqual(sanitizerReviews[index - 1].packages.at(-1), before)
    for (const key of metadataKeys)
      assert.deepEqual(after[key], before[key], 'Reviewed DOMPurify metadata changed: ' + key)
    assert.deepEqual(after.grants, before.grants)
    assert.deepEqual(after.grants.map(entry => entry.path), ['LICENSE', 'LICENSE-MPL'])
    for (const grant of after.grants) {
      const retained = await readFile(new URL('./reviews/dompurify-' + grant.path, import.meta.url))
      assert.equal(retained.length, grant.bytes)
      assert.equal(hash(retained), grant.sha256)
    }
  }
  assert.deepEqual(sanitizerReview.spreadsheetWorkerNotice.previous, previousSanitizerReview.spreadsheetWorkerNotice.current)
  const after = currentSanitizerReview.packages.at(-1)
  const installedRoot = join(root, 'packages/core/node_modules/dompurify')
  const installed = JSON.parse(await readFile(join(installedRoot, 'package.json')))
  assert.equal(installed.version, after.version)
  for (const key of metadataKeys) {
    const fallback = ['dependencies', 'optionalDependencies', 'peerDependencies'].includes(key) ? {} : null
    assert.deepEqual(installed[key] ?? fallback, after[key], 'Installed DOMPurify metadata changed: ' + key)
  }
  for (const grant of after.grants) {
    const retained = await readFile(new URL('./reviews/dompurify-' + grant.path, import.meta.url))
    assert.equal(retained.length, grant.bytes)
    assert.equal(hash(retained), grant.sha256)
    assert.deepEqual(await readFile(join(installedRoot, grant.path)), retained,
      'Installed original DOMPurify grant bytes changed: ' + grant.path)
  }
})

test('an external dependency, optional dependency or original grant change requires review', async t => {
  const source = await fixture(t), prior = await priorPromise
  const path = 'packages/core/package.json', original = await readFile(join(source, path))
  for (const group of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    const manifest = JSON.parse(original)
    manifest[group] = { ...manifest[group], 'unreviewed-dependency': '1.0.0' }
    await put(source, path, json(manifest))
    await assert.rejects(prepareCadSourcePayload(source, '9.8.7', prior), /external dependencies changed/)
  }
  await put(source, path, original)
  await put(source, 'LICENSE', 'changed grant')
  await assert.rejects(prepareCadSourcePayload(source, '9.8.7', prior), /grant\/notice requires separate review/)
})

test('symlinked preferred inputs and output trees are rejected without following them', async t => {
  const source = await fixture(t), target = await temporary(t)
  await put(target, 'secret.ts', 'not a source input')
  await symlink(join(target, 'secret.ts'), join(source, 'packages/core/src/linked.ts'))
  await assert.rejects(captureCadPreferredSource(source), /symlink/)
  const link = join(target, 'output-link')
  await symlink(source, link)
  await assert.rejects(assertCadOutputTree(link, new Map()), /Unsafe existing CAD output/)
})

test('default plan leaves the entire fixture unchanged and cannot qualify dirty/uncommitted source', async t => {
  const source = await fixture(t), before = await inventory(source)
  const { plan } = await planCadSourceSnapshot({ sourceRoot: source, version: '9.8.7' })
  assert.ok(plan.blockers.some(message => message.includes('clean committed')))
  assert.ok(plan.blockers.some(message => message.includes('committed Git tree')))
  assert.equal(plan.toolchain.node, process.versions.node)
  assert.equal(plan.toolchain.nodeExecutable, process.execPath)
  assert.equal(plan.runtime, null)
  assert.equal(plan.releaseReady, false)
  assert.deepEqual(await inventory(source), before)
  await assert.rejects(generateCadSourceSnapshot({ sourceRoot: source, version: '9.8.7' }), /generation blocked/)
  assert.deepEqual(await inventory(source), before)
  const old = await planCadSourceSnapshot({ sourceRoot: source, version: CAD_INTEGRATION_SOURCE.releaseVersion })
  assert.ok(old.plan.blockers.some(message => message.includes('new version')))
})

test('explicit same-release revisions use new destinations and retain every source/worktree guard', async t => {
  const version = CAD_INTEGRATION_SOURCE.releaseVersion
  const source = await fixture(t, version), prior = await priorPromise
  const revision = 'ci-recovery-20261114'
  const { plan } = await planCadSourceSnapshot({ sourceRoot: source, version, sourceRevision: revision })
  assert.equal(plan.snapshotId, `${version}-${revision}`)
  assert.equal(plan.sourceRevision, revision)
  assert.ok(plan.snapshot.endsWith(`/cad-source-snapshots/${version}-${revision}`))
  assert.ok(plan.output.endsWith(`/cad-source/${version}-${revision}`))
  assert.ok(!plan.blockers.some(message => message.includes('new version')))
  assert.ok(plan.blockers.some(message => message.includes('clean committed')))
  assert.equal(plan.releaseReady, false)
  assert.equal(plan.publicSourceVerified, false)
  assert.equal(plan.actualFullVerified, false)
  const original = await readFile(join(source, 'packages/renderers/cad/CORRESPONDING_SOURCE.zip'))
  await assert.rejects(generateCadSourceSnapshot({ sourceRoot: source, version, sourceRevision: revision }), /generation blocked/)
  assert.deepEqual(await readFile(join(source, 'packages/renderers/cad/CORRESPONDING_SOURCE.zip')), original)
  // Restore the complete old membership and external dependency metadata.
  // Added sources and a reviewed sanitizer bump are real changed inputs.
  const previousPaths = new Set(prior.manifest.preferredSourceInputs.map(input => input.path))
  for (const path of await listCadPreferredSourcePaths(source))
    if (!previousPaths.has(path)) await rm(join(source, path))
  for (const input of prior.manifest.preferredSourceInputs)
    if (input.hashMode === 'bytes') await put(source, input.path, prior.files.get(input.path))
  for (const path of ['packages/core/package.json', 'packages/renderers/cad/package.json']) {
    const manifest = JSON.parse(await readFile(join(source, path)))
    const archived = JSON.parse(prior.files.get(path))
    if (manifest.name === '@file-viewer/core') {
      if (archived.files === undefined) delete manifest.files
      else manifest.files = structuredClone(archived.files)
    }
    for (const group of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
      if (!archived[group]) delete manifest[group]
      else manifest[group] = Object.fromEntries(Object.entries(archived[group]).map(([name, value]) =>
        [name, name === '@file-viewer/core' ? manifest[group][name] : value]))
    }
    // The standalone archive omits scripts. The preceding Core release used
    // build mode for type checking, before the separate no-emit cache.
    const input = prior.manifest.preferredSourceInputs.find(entry => entry.path === path)
    const digest = () => cadPreferredSourceDigest(path, Buffer.from(json(manifest)))
    if (manifest.name === '@file-viewer/core' && digest() !== input.sha256) {
      manifest.scripts['type-check'] = 'tsc -b tsconfig.json'
    }
    assert.equal(digest(), input.sha256, `Cannot reproduce the archived manifest for ${path}`)
    await put(source, path, json(manifest))
  }
  const unchanged = await planCadSourceSnapshot({ sourceRoot: source, version, sourceRevision: revision })
  assert.deepEqual(unchanged.plan.preferredSourceInputs.map(input => input.sha256),
    prior.manifest.preferredSourceInputs.map(input => input.sha256))
  assert.ok(unchanged.plan.blockers.some(message => message.includes('requires changed preferred-source inputs')))
  const older = await planCadSourceSnapshot({ sourceRoot: source, version: '0.0.1', sourceRevision: revision })
  assert.ok(older.plan.blockers.some(message => message.includes('new version')))
})

test('revision identifiers cannot escape, collide with the base directory or change release versions', () => {
  assert.equal(cadSourceSnapshotIdentifier('3.3.4'), '3.3.4')
  assert.equal(cadSourceSnapshotIdentifier('3.3.4', ''), '3.3.4')
  assert.equal(cadSourceSnapshotIdentifier('3.3.4', 'r1'), '3.3.4-r1')
  for (const revision of ['../outside', 'a/b', 'a\\b', '.', 'R1', 'r1-', 'r--1', 'x'.repeat(49)])
    assert.throws(() => cadSourceSnapshotIdentifier('3.3.4', revision), /safe CAD source revision/)
  assert.throws(() => cadSourceSnapshotIdentifier('3.3.4-r1', 'r2'), /explicit source version/)
})

test('a revised ZIP binds the exact revision without altering the retained archive', async t => {
  const prior = await priorPromise, directory = await temporary(t)
  const files = new Map(prior.files)
  const manifest = { ...prior.manifest, sourceRevision: 'control-r1' }
  files.set('SOURCE_MANIFEST.json', Buffer.from(json(manifest)))
  const bytes = await createDeterministicCadArchive(files, manifest.releaseVersion)
  await put(directory, 'packages/renderers/cad/CORRESPONDING_SOURCE.zip', bytes)
  const proof = { ...CAD_INTEGRATION_SOURCE, sourceRevision: 'control-r1', sha256: hash(bytes), bytes: bytes.length }
  assert.equal((await readCadCorrespondingSource(directory, proof)).manifest.sourceRevision, 'control-r1')
  await assert.rejects(readCadCorrespondingSource(directory, { ...proof, sourceRevision: 'control-r2' }), /source revision changed/)
  await assert.rejects(readCadCorrespondingSource(directory, { ...proof, sourceRevision: '' }), /requires a source revision/)
  assert.deepEqual(await readFile(join(root, 'packages/renderers/cad/CORRESPONDING_SOURCE.zip')), prior.bytes)
})

test('archive bytes are order- and timezone-independent, with no implicit directories or private members', async () => {
  const files = new Map([['z.ts', Buffer.from('last')], ['LICENSE', Buffer.from('original grant')], ['a.ts', Buffer.from('first')]])
  const bytes = await createDeterministicCadArchive(files, '9.8.7')
  assert.deepEqual(bytes, await createDeterministicCadArchive(new Map([...files].reverse()), '9.8.7'))
  const zip = await JSZip.loadAsync(bytes)
  for (const entry of Object.values(zip.files)) {
    assert.equal(entry.dir, false)
    assert.equal(entry.unixPermissions & 0o177777, 0o100644)
  }
  const producerUrl = pathToFileURL(join(import.meta.dirname, 'cad-source-producer.mjs')).href
  const script = `import {createDeterministicCadArchive} from ${JSON.stringify(producerUrl)};import {createHash} from 'node:crypto';console.log(createHash('sha256').update(await createDeterministicCadArchive(new Map([['a',Buffer.from('same')]]),'9.8.7')).digest('hex'))`
  const hashes = ['UTC', 'Asia/Shanghai', 'America/Los_Angeles'].map(TZ => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env: { ...process.env, TZ } })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  })
  assert.equal(new Set(hashes).size, 1)
  for (const path of ['../escape', '/absolute', '.git/config', 'node_modules/pkg/index.js', 'a\\b'])
    await assert.rejects(createDeterministicCadArchive(new Map([[path, Buffer.from('bad')]]), '9.8.7'), /Unsafe/)
})

test('existing different bytes, missing/extra files or modes fail without modifying the destination', async t => {
  const target = await temporary(t), files = new Map([['a', Buffer.from('same')]])
  await put(target, 'a', files.get('a'))
  await assertCadOutputTree(target, files)
  await assert.rejects(assertCadOutputTree(target, new Map([['a', Buffer.from('different')]])), /different bytes/)
  assert.equal((await readFile(join(target, 'a'))).toString(), 'same')
  await assert.rejects(assertCadOutputTree(target, new Map([...files, ['missing', Buffer.from('x')]])), /membership differs/)
  await put(target, 'extra', 'x')
  await assert.rejects(assertCadOutputTree(target, files), /different bytes/)
  await rm(join(target, 'extra'))
  await chmod(join(target, 'a'), 0o600)
  await assert.rejects(assertCadOutputTree(target, files), /mode differs/)
})

test('a real failed standalone build records logs but never returns a measured runtime', async t => {
  const work = await temporary(t)
  const pkg = { name: 'cad-producer-failure-fixture', version: '9.8.7', private: true, type: 'module' }
  const files = new Map([
    ['package.json', Buffer.from(json(pkg))],
    ['package-lock.json', Buffer.from(json({ ...pkg, lockfileVersion: 3, requires: true, packages: { '': pkg } }))],
    ['build.mjs', Buffer.from('process.exit(37)\n')]
  ])
  const npmCli = resolve(dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')
  await assert.rejects(buildCadStandaloneSource(work, files, { npmCli }), /cold build failed/)
  assert.ok((await lstat(join(work, 'build.log'))).isFile())
  assert.equal(await lstat(join(work, 'SOURCE_MANIFEST.json')).then(() => true, () => false), false)
  assert.equal(await lstat(join(work, 'generation-receipt.json')).then(() => true, () => false), false)
})

test('cold builds refuse a retained compiled output before invoking installation', async t => {
  const work = await temporary(t)
  await assert.rejects(buildCadStandaloneSource(work,
    new Map([['dist/cad.iife.js', Buffer.from('stale compiled output')]]), {}), /pre-existing output/)
  assert.equal(await lstat(join(work, 'install.log')).then(() => true, () => false), false)
})

test('HEAD byte and mode binding detects both hidden-index flags and staged changes in isolated Git fixtures', async t => {
  const directory = await temporary(t)
  const git = (...args) => {
    const run = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=' + join(directory, '.git/empty-hooks'),
      ...args], { cwd: directory, encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    return run.stdout.trim()
  }
  git('init', '--quiet')
  await mkdir(join(directory, '.git/empty-hooks'))
  git('config', 'user.name', 'CAD source test fixture')
  git('config', 'user.email', 'cad-source-test@example.invalid')
  git('config', 'core.filemode', 'true')
  await put(directory, 'input.ts', 'export const committed = true\n')
  await put(directory, 'package.json', '{"version":"9.8.7"}\n')
  git('add', '--', 'input.ts', 'package.json')
  git('commit', '--quiet', '-m', 'Isolated test fixture')
  const paths = ['input.ts', 'package.json']
  assert.deepEqual((await captureCadCommittedInputs(directory, paths)).blockers, [])
  const blob = git('hash-object', 'input.ts')
  assert.equal(cadGitBlobDigest(await readFile(join(directory, 'input.ts')), git('rev-parse', '--show-object-format')), blob)
  for (const [flag, clear, path] of [
    ['--assume-unchanged', '--no-assume-unchanged', 'input.ts'],
    ['--skip-worktree', '--no-skip-worktree', 'package.json']
  ]) {
    const bytes = await readFile(join(directory, path))
    git('update-index', flag, '--', path)
    await writeFile(join(directory, path), Buffer.concat([bytes, Buffer.from('\n ')]))
    assert.equal(git('status', '--porcelain'), '', 'Fixture must demonstrate a hidden clean status')
    assert.ok((await captureCadCommittedInputs(directory, paths)).blockers.some(message => message.includes('HEAD bytes: ' + path)))
    await writeFile(join(directory, path), bytes)
    git('update-index', clear, '--', path)
  }
  await put(directory, 'input.ts', 'export const staged = true\n')
  git('add', '--', 'input.ts')
  assert.ok((await captureCadCommittedInputs(directory, paths)).blockers.some(message => message.includes('HEAD bytes: input.ts')))
  git('reset', '--quiet', 'HEAD', '--', 'input.ts')
  await put(directory, 'input.ts', 'export const committed = true\n')
  git('config', 'core.filemode', 'false')
  await chmod(join(directory, 'input.ts'), 0o755)
  assert.equal(git('status', '--porcelain'), '')
  assert.ok((await captureCadCommittedInputs(directory, paths)).blockers.some(message => message.includes('HEAD mode: input.ts')))
})

test('the retained qualified 3.3.3 snapshot still satisfies the legacy archive and input contracts', async t => {
  const directory = await temporary(t)
  const { name } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  // The public repository retains this original under testdata; the private
  // producer retains the same bytes at their historical path.
  const oldRoot = join(root, name === '@flyfish-group/file-viewer-open-source'
    ? 'packages/build-support/testdata/cad-source-legacy-3.3.3'
    : 'packages/build-support/cad-source-snapshots/3.3.3')
  const oldManifest = JSON.parse(await readFile(join(oldRoot, 'SOURCE_MANIFEST.json')))
  const files = new Map()
  for (const path of [...oldManifest.files.map(entry => entry.path), 'SOURCE_MANIFEST.json'])
    files.set(path, await readFile(join(oldRoot, path)))
  const bytes = await createDeterministicCadArchive(files, '3.3.3')
  await put(directory, 'packages/renderers/cad/CORRESPONDING_SOURCE.zip', bytes)
  const decoded = await readCadCorrespondingSource(directory, {
    releaseVersion: '3.3.3', sha256: hash(bytes), bytes: bytes.length, files: files.size,
    runtimeBytes: oldManifest.runtime.bytes, runtimeSha256: oldManifest.runtime.sha256
  })
  assert.deepEqual(decoded.manifest, oldManifest)
  assert.deepEqual([...decoded.files.keys()].sort(), [...files.keys()].sort())
  for (const [path, original] of files) assert.deepEqual(decoded.files.get(path), original)
  const manifest = { preferredSourceInputs: await captureCadPreferredSource(root) }
  await verifyCadPreferredSourceInputs(root, manifest)
  const changed = structuredClone(manifest)
  changed.preferredSourceInputs[0].sha256 = '0'.repeat(64)
  await assert.rejects(verifyCadPreferredSourceInputs(root, changed), /source is stale/)
})
