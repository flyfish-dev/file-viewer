import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { CAD_SOURCE_ARCHIVE_NAME, readCadCorrespondingSource, verifyCadPreferredSourceInputs } from './cad-corresponding-source.mjs'

// This immutable public snapshot was read back and cold-built on Linux arm64.
// The normal release verifier separately compares its canonical and actual Full runtimes.
export const CAD_PUBLIC_CORRESPONDING_SOURCE = Object.freeze({
  sourceCommit: '7213308e5fef84bbc48e8e6a195393bcf91bc3c1',
  url: 'https://codeload.github.com/flyfish-dev/file-viewer/tar.gz/7213308e5fef84bbc48e8e6a195393bcf91bc3c1',
  sha256: '5972b2769956d84e2e7a4b25d045ce78fd7a7f50ee943acdaf6ea108ab303079',
  bytes: 203300871,
  buildDirectory: 'packages/build-support/cad-source-snapshots/3.4.5-page-navigation-raf',
  runtimeSha256: 'b31097ec1eb77738c32bd2936f8eb3db2052a43edcd536b6f149ecf039d4496f'
})

// Native preferred sources are distinct from the File Viewer integration source.
// Keep them in the common notice as well as the optional native asset layer:
// the Full bundle includes owner JavaScript even when assets are separate deps.
export const CAD_NATIVE_CORRESPONDING_SOURCES = Object.freeze([
  Object.freeze({ name: '@flyfish-dev/cad-viewer 0.8.6',
    url: 'https://codeload.github.com/flyfish-dev/cad-viewer/tar.gz/9691a716f93a68f1115c8863f2fe5cffb83b7a06',
    sha256: '5044d4972588398e18074fb56203fca96e5738ac4879f512305616bf86a931ca',
    npm: Object.freeze({ name: '@flyfish-dev/cad-viewer', version: '0.8.6', integrity: 'sha512-/Rq2P8Q8h/wb8Jcuchm7DUx6ej9VNnAQ17Oeav7raAwY/h0xu/nByL8jv0sThpzYUG1aFivOvtgdRUMpoPuhEA==' }) }),
  Object.freeze({ name: 'dwf-viewer 0.6.9',
    url: 'https://codeload.github.com/flyfish-dev/dwf-viewer/tar.gz/8fc4a91ac5cc888bab041fd3ec028cad30d7b765',
    sha256: '68462ffe8c46b87a757c3160341599a6c830501a6c3452977e1f240cd4e033a3',
    npm: Object.freeze({ name: 'dwf-viewer', version: '0.6.9', integrity: 'sha512-HqZTMpkm9kwcdZFPJ9nFK7KQODmRVf88YihIqleVYU9rN2Q51rN0NCytROHOeITXkYvZR2tMP6AMnIP/UNad7g==' }) }),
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
  releaseVersion: '3.4.5',
  sourceRevision: 'page-navigation-raf',
  sha256: '6d5a58903a363d7d1207b52c3a5b123db94a8ff9c5ebec1bf685511f00899c34',
  bytes: 505088,
  files: 142,
  runtimeBytes: 863478,
  runtimeSha256: 'b31097ec1eb77738c32bd2936f8eb3db2052a43edcd536b6f149ecf039d4496f',
  cadVersion: '0.8.6',
  dwfVersion: '0.6.9',
  url: 'https://codeload.github.com/flyfish-dev/file-viewer/tar.gz/7213308e5fef84bbc48e8e6a195393bcf91bc3c1'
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
