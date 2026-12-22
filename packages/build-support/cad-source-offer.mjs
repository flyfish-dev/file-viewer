import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { CAD_SOURCE_ARCHIVE_NAME, readCadCorrespondingSource, verifyCadPreferredSourceInputs } from './cad-corresponding-source.mjs'

// The immutable public snapshot was downloaded and cold-built on Linux x86_64.
// The normal release verifier separately compares its canonical and actual Full runtimes.
export const CAD_PUBLIC_CORRESPONDING_SOURCE = Object.freeze({
  sourceCommit: '1f0f7cf2aca424efadea12ab5a60e11776ff6369',
  url: 'https://codeload.github.com/flyfish-dev/file-viewer/tar.gz/1f0f7cf2aca424efadea12ab5a60e11776ff6369',
  sha256: '34eb721c0cfdc515c6e84fbdb796885171ce973357aca146433dcc794ec0c1df',
  bytes: 209457571,
  buildDirectory: 'packages/build-support/cad-source-snapshots/3.4.2-dec22-compatibility',
  runtimeSha256: '1a1a401b8987b1c6d7b1573f177213cf26bc836f34d6274939f3373e621e1f73'
})

// Native preferred sources are distinct from the File Viewer integration source.
// Keep them in the common notice as well as the optional native asset layer:
// the Full bundle includes owner JavaScript even when assets are separate deps.
export const CAD_NATIVE_CORRESPONDING_SOURCES = Object.freeze([
  Object.freeze({ name: '@flyfish-dev/cad-viewer 0.8.5',
    url: 'https://codeload.github.com/flyfish-dev/cad-viewer/tar.gz/af311b5597651fa408694836bb256cff970d401c',
    sha256: '6cc0a7d236c1a0458066bb48077d1fe2721b7265536c1d6dc91d175a417e5204',
    npm: Object.freeze({ name: '@flyfish-dev/cad-viewer', version: '0.8.5', integrity: 'sha512-NmO+EEq2399z2uaHK2d6H9wZ/p0uzBkXo2inwf9wdCU9dPqD0xCOAmtNAWBgE69mJ5JJPXFngx0EU8XyheLR0Q==' }) }),
  Object.freeze({ name: 'dwf-viewer 0.6.8',
    url: 'https://codeload.github.com/flyfish-dev/dwf-viewer/tar.gz/274e7c86af0c97c569176c43ff317e92b0e30584',
    sha256: 'e98577a7f4b5434d975d2e00c8560e3ba53e3890c89bb6f85c357709d630df7c',
    npm: Object.freeze({ name: 'dwf-viewer', version: '0.6.8', integrity: 'sha512-0t7uEq1U08bhJr79elRzX4UU0EuMHeHb+Q+P/O/6Q6qNL+97mN5DICopPYW7b7hbV+K2XAC29tWWR9/MRosqCA==' }) }),
  Object.freeze({ name: '@mlightcad/libredwg-web 0.7.9',
    url: 'https://codeload.github.com/mlightcad/libredwg-web/tar.gz/b70b5573a6bf2345e5fb10f2adff7fb74a8123c5',
    sha256: 'af350d628535a2842262af5b49d50568b6dae62854667e13bb9f161b26c00431' })
])

export function reviewedCadNativeSource(owner) {
  const matches = CAD_NATIVE_CORRESPONDING_SOURCES.filter(source => source.name === owner)
  assert.equal(matches.length, 1, `Expected one reviewed native source for ${owner}`)
  const [{ url, sha256, npm }] = matches
  if (npm) assert.equal(`${npm.name} ${npm.version}`, owner)
  assert.match(url, /^https:\/\/codeload\.github\.com\/[\w.-]+\/[\w.-]+\/tar\.gz\/[a-f0-9]{40}$/)
  assert.match(sha256, /^[a-f0-9]{64}$/)
  return matches[0]
}

export const CAD_INTEGRATION_SOURCE = Object.freeze({
  releaseVersion: '3.4.2',
  sourceRevision: 'dec22-compatibility',
  sha256: 'b09ab714de11996dcde162d32a012ef1589e5ccf60fcc627c057193cb4848cd1',
  bytes: 496718,
  files: 132,
  runtimeBytes: 858453,
  runtimeSha256: '1a1a401b8987b1c6d7b1573f177213cf26bc836f34d6274939f3373e621e1f73',
  cadVersion: '0.8.5',
  dwfVersion: '0.6.8',
  url: 'https://codeload.github.com/flyfish-dev/file-viewer/tar.gz/1f0f7cf2aca424efadea12ab5a60e11776ff6369'
})

export function cadIntegrationSourceNotice(releaseVersion) {
  assert.equal(releaseVersion, CAD_INTEGRATION_SOURCE.releaseVersion,
    'The CAD integration source offer must be reviewed for a different release')
  return [
    'File Viewer CAD integration corresponding source',
    '',
    'Package release: ' + releaseVersion,
    'Corresponding source (immutable HTTPS): ' + CAD_PUBLIC_CORRESPONDING_SOURCE.url,
    'HTTPS archive SHA-256: ' + CAD_PUBLIC_CORRESPONDING_SOURCE.sha256,
    '',
    'The public archive contains the exact standalone preferred-source snapshot at ' + CAD_PUBLIC_CORRESPONDING_SOURCE.buildDirectory + '.',
    'Use Node.js 24.20.0 and npm 11.19.0. From that directory run: npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/; npm run build.',
    'The standalone lock pins its canonical build tools; the normal workspace-toolchain reconstruction also verifies the actual Full runtime bytes.',
    'A standalone current preferred-source archive is also retained in the complete public source checkout and CAD asset directories as ' + CAD_SOURCE_ARCHIVE_NAME + '.',
    'Standalone archive SHA-256: ' + CAD_INTEGRATION_SOURCE.sha256,
    'Runtime-only npm archives do not include source ZIPs; retain this notice and its immutable HTTPS source reference.',
    'It retains complete original license texts and identifies the exact public CAD, DWF and LibreDWG bindings sources in upstream-sources.json.',
    'The integration output is ' + CAD_INTEGRATION_SOURCE.runtimeBytes + ' bytes with SHA-256 ' + CAD_INTEGRATION_SOURCE.runtimeSha256 + '.',
    'Native owner preferred sources and their build inputs (in addition to the integration source):',
    ...CAD_NATIVE_CORRESPONDING_SOURCES.flatMap(source => [source.name, source.url, 'SHA-256: ' + source.sha256, '']),
    'The original component grants, attribution and native source notices remain applicable.',
    ''
  ].join('\n')
}

export async function writeCadIntegrationSourceNotice(packageDir) {
  const manifest = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'))
  assert.equal(manifest.name, '@file-viewer/renderer-cad',
    'This generator writes only the CAD renderer source notice')
  assert.equal(manifest.dependencies['@flyfish-dev/cad-viewer'], CAD_INTEGRATION_SOURCE.cadVersion,
    'The CAD source offer must be reviewed for a different runtime')
  const notice = cadIntegrationSourceNotice(manifest.version)
  const sourceRoot = resolve(packageDir, '../../..')
  const archive = await readCadCorrespondingSource(sourceRoot, CAD_INTEGRATION_SOURCE)
  await verifyCadPreferredSourceInputs(sourceRoot, archive.manifest)
  await writeFile(join(packageDir, 'CORRESPONDING_SOURCE_NOTICE.txt'), notice)
}

export async function appendCadIntegrationSourceNotice(noticePath, releaseVersion) {
  const originalBytes = await readFile(noticePath)
  const original = originalBytes.toString('utf8')
  assert.ok(original.includes('@flyfish-dev/cad-viewer@' + CAD_INTEGRATION_SOURCE.cadVersion) &&
    original.includes('dwf-viewer@' + CAD_INTEGRATION_SOURCE.dwfVersion),
  'The combined CAD source offer requires both exact normal bundled owner notices')
  const offer = cadIntegrationSourceNotice(releaseVersion)
  const headings = original.split('File Viewer CAD integration corresponding source').length - 1
  if (headings) {
    assert.equal(headings, 1, 'The integration source offer must occur exactly once')
    assert.equal(original.split(offer).length - 1, 1,
      'The retained integration source offer differs from the exact reviewed release')
    return
  }
  await writeFile(noticePath, Buffer.concat([originalBytes, Buffer.from('\n\n' + offer)]))
}
