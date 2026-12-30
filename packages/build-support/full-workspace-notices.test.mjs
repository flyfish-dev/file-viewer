import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fullWorkspaceLicensePackages, verifyFullWorkspaceNotices } from './full-workspace-notices.mjs'
import { writeBundleNotices } from './bundle-notices.mjs'

// A normal npm pack must not depend on the release pipeline stripping build inputs.
// Keep the actual notices, provenance and dependency records in both distributions.
for (const [renderer, directory] of [
  ['wordperfect', 'vendor/libwpd-src'],
  ['chm', 'rust'],
  ['design', 'source/postscript']
]) {
  test(`${renderer} packs its native notices without compiler inputs or tests`, async () => {
    const cwd = join(import.meta.dirname, '../renderers', renderer)
    const [pack] = JSON.parse(execFileSync('npm', [
      'pack', '--dry-run', '--offline', '--ignore-scripts', '--json', '--loglevel=error'
    ], { cwd, encoding: 'utf8', shell: process.platform === 'win32' }))
    assert.equal(pack.name, '@file-viewer/renderer-' + renderer)
    const files = pack.files.map(file => file.path)
    assert.ok(files.includes('THIRD_PARTY_NOTICES.md'))
    const prefix = directory + '/'
    const retained = files.filter(path => path.startsWith(prefix))
    assert.ok(retained.length)
    assert.deepEqual(retained.filter(path => /\.(?:cpp|rs|tar\.gz)$|\/tests?\//.test(path)), [])
    const roots = renderer === 'design' ? ['', 'license-overrides/', 'rust-licenses/'] : ['']
    for (const root of roots) {
      for (const name of await readdir(join(cwd, directory, root))) {
        if (root || /^(?:LICENSE|NOTICE|THIRD_PARTY|(?:NATIVE_)?PROVENANCE|upstream\.json|Cargo\.)/.test(name)) {
          assert.ok(files.includes(prefix + root + name), prefix + root + name)
        }
      }
    }
  })
}

test('Historical HEIC image notice retains every fixed original byte and complete source/recombination references', async () => {
  const notice = await readFile(new URL('../renderers/image/history/heic2any-0.0.4-THIRD_PARTY_NOTICES.md', import.meta.url))
  assert.equal(createHash('sha256').update(notice).digest('hex'), '5a8254c6a0368a1920734f07828153c33f4fd522acadd1e25c42c908a95f9b5b')
  for (const [filename, source, bytes, sha256] of [
    ['LICENSE.heic2any-0.0.4-MIT.txt', 'https://github.com/alexcorvi/heic2any/blob/3428539e643e112323a5b8a2c77c6402cb1372f6/LICENSE.md', 1088, '17e4c847dac6cf3ba1f6846464160a749e020accf7dd9f412c6c55bc96285009'],
    ['NOTICE.gifshot-Yahoo-original-header.txt', 'https://github.com/alexcorvi/heic2any/blob/3428539e643e112323a5b8a2c77c6402cb1372f6/src/gifshot.js', 1152, '6eb1bc439a13bbcceabbda6475855bd49e08cb489d66413b6b99658f8c021e4a'],
    ['NOTICE.libheif-1.10.0-pre-js-original-header.txt', 'https://github.com/strukturag/libheif/blob/667eeabb553ce73094eb29faea3f31fb8610fec2/pre.js', 846, '5f20e2bbf3d196d73033ac312ea0171af482509b14338bba91fc30fc88853601'],
    ['LICENSE.libheif-1.10.0-COPYING.txt', 'https://github.com/strukturag/libheif/blob/667eeabb553ce73094eb29faea3f31fb8610fec2/COPYING', 44338, 'b2eb4f6588b005bebac44cfb2dfd23f6a16c5ca9b8a619a315158b0215a917a3'],
    ['NOTICE.libde265-1.0.2-original-header.txt', 'https://github.com/strukturag/libde265/blob/299f27103d501693ee0b517f7ec6badeb377ab4b/libde265/de265.h', 793, '268805a715ec84e5fbaa1030a1a5c6780f422a76fb29e550973d95402c8e096c'],
    ['LICENSE.libde265-1.0.2-COPYING.txt', 'https://github.com/strukturag/libde265/blob/299f27103d501693ee0b517f7ec6badeb377ab4b/COPYING', 43284, 'f286b0832b81e06777c2a6bb4b895dc87608df4870d0fb14abe142ebbccf02e3']
  ]) {
    const marker = Buffer.from(`===== ${filename} =====\nSource: ${source}\n\n`)
    const start = notice.indexOf(marker)
    assert.notEqual(start, -1, `Missing immutable original material: ${filename}`)
    const original = notice.subarray(start + marker.length, start + marker.length + bytes)
    assert.equal(original.length, bytes, filename)
    assert.equal(createHash('sha256').update(original).digest('hex'), sha256, filename)
  }
  const text = notice.toString()
  for (const [url, sha256] of [
    ['https://api.github.com/repos/strukturag/libheif/tarball/667eeabb553ce73094eb29faea3f31fb8610fec2', '6e088fb41eb014255b73a46a1bcc7d8c9ccc2ddb08ca947a5dd928771163e2bd'],
    ['https://api.github.com/repos/strukturag/libde265/tarball/299f27103d501693ee0b517f7ec6badeb377ab4b', '40d36ee1d2d8f71fdf1bd33beaeaf5532319d9829c42625965622c9043f70a0c']
  ]) {
    assert.ok(text.includes(url), 'Complete fixed native source must remain available by reference')
    assert.ok(text.includes(sha256), 'The actual source archive checksum must accompany its reference')
  }
  assert.match(text, /ordinary provenance assessment with a disclosed inference/)
  assert.match(text, /exact historical native compiler invocation and flags have not been recovered/)
  assert.match(text, /build-emscripten\.sh/)
  assert.match(text, /window\.__heic2any__worker/)
  assert.match(text, /replacement failure recovery is not qualified/)
})

test('Active HEIF codec preserves every exact upstream grant, separate project license, and replacement inputs', async () => {
  const codec = new URL('../capabilities/heif-codec/', import.meta.url)
  const notice = await readFile(new URL('THIRD_PARTY_NOTICES.md', codec))
  const digest = bytes => createHash('sha256').update(bytes).digest('hex')
  for (const [name, url, bytes, sha256] of [
    ['libheif-js wrapper', 'https://github.com/catdad-experiments/libheif-js/blob/58e826020e6d52021d9351427a4c037cbc554212/LICENSE', 7652, 'e3a994d82e644b03a792a930f574002658412f62407f5fee083f2555c5f23118'],
    ['libheif', 'https://github.com/strukturag/libheif/blob/12a259a5882dd99d45ec5fc77e296a3b620d1e2e/COPYING', 44366, 'fa81ce652315b013359d6e8e4744335f31a50c7c192907176d3632f78a3b4596'],
    ['libheif public header', 'https://github.com/strukturag/libheif/blob/12a259a5882dd99d45ec5fc77e296a3b620d1e2e/libheif/api/libheif/heif.h', 773, 'e6fe739a055b29f87ef3bd50d3b40cf0fa16619e9a6cdc9f05f36e91a4b3a44a'],
    ['libde265', 'https://github.com/strukturag/libde265/blob/17bb8d9fcea62db8cdeb0fc7ef8d15dbd19a22e4/COPYING', 44339, '02cc1585a20677992e0ba578fa692635dc193735f2691dc81de924b51c4e8020'],
    ['libde265 public header', 'https://github.com/strukturag/libde265/blob/17bb8d9fcea62db8cdeb0fc7ef8d15dbd19a22e4/libde265/de265.h', 793, '268805a715ec84e5fbaa1030a1a5c6780f422a76fb29e550973d95402c8e096c'],
    ['Emscripten runtime LICENSE', 'https://github.com/emscripten-core/emscripten/blob/3.1.61/LICENSE', 5093, '620a78084fc7ca97c0b5dea9abf891f3ffcadfdbf305276f099c9c4e12fc1d86'],
    ['Emscripten runtime system/lib/libc/musl/COPYRIGHT', 'https://github.com/emscripten-core/emscripten/blob/3.1.61/system/lib/libc/musl/COPYRIGHT', 6204, 'f9bc4423732350eb0b3f7ed7e91d530298476f8fec0c6c427a1c04ade22655af'],
    ['Emscripten runtime system/lib/libcxx/LICENSE.TXT', 'https://github.com/emscripten-core/emscripten/blob/3.1.61/system/lib/libcxx/LICENSE.TXT', 16703, '539dd7aed86e8a4f12cbdd0e6c50c189c7d74847e4fecc64ce2c6ee3a01da38b'],
    ['Emscripten runtime system/lib/libcxxabi/LICENSE.TXT', 'https://github.com/emscripten-core/emscripten/blob/3.1.61/system/lib/libcxxabi/LICENSE.TXT', 16706, 'e2b35be49f7284a45b7baca8fc7b3ab7440e7902392b2528a457816b5bb2a15c'],
    ['Emscripten runtime system/lib/compiler-rt/LICENSE.TXT', 'https://github.com/emscripten-core/emscripten/blob/3.1.61/system/lib/compiler-rt/LICENSE.TXT', 16708, '1a8f1058753f1ba890de984e48f0242a3a5c29a6a8f2ed9fd813f36985387e8d'],
  ]) {
    const marker = Buffer.from('===== ' + name + ' =====\nSource: ' + url + '\nSHA256: ' + sha256 + '\n\n')
    const start = notice.indexOf(marker)
    assert.notEqual(start, -1, 'Missing original HEIF grant: ' + name)
    assert.equal(notice.indexOf(marker, start + marker.length), -1, 'Duplicate original HEIF grant: ' + name)
    const original = notice.subarray(start + marker.length, start + marker.length + bytes)
    assert.equal(original.length, bytes, name)
    assert.equal(digest(original), sha256, name)
  }
  assert.equal(digest(await readFile(new URL('LICENSE', codec))), 'fa81ce652315b013359d6e8e4744335f31a50c7c192907176d3632f78a3b4596')
  assert.equal(digest(await readFile(new URL('LICENSE.file-viewer.txt', codec))), '55ce5d9fb8138a058b60c431cb9e68e13dd3f90691f73a757e38f06fed81e69b')
  assert.equal(digest(await readFile(new URL('libheif.wasm', codec))), '9bf5bc3831018db9c8a44772afe4bdd4580d958564284178de141985606e3ede')
  assert.equal(digest(await readFile(new URL('libheif.factory.js', codec))), '1ff32764c7afdff7bea7cfc5176d6f3c4215d8d890b2d963123f31e62e4645f4')
  const text = notice.toString()
  for (const expected of ['861c50b222f0adc1bd7beb396a02a4fbfdd340100870d9a97050dc5619d3a347', 'e08529036ec998e6f27ab5c88a487f2ba3fb6a8eb9bb3b51b1d69563e0f9450c', '00251986c29d34d3af7117ed05874950c875dd9292d016be29d3b3762666511d', '17b64845b6a1e93630881b56a5ab8518a5a185e6d15b91c4f262ca42ecf56089', 'build-emscripten.sh', 'prepare-browser-factory.mjs', 'Use the Worker-projected libheif.factory.js', 'rebuild the consuming Vue or other bundler project']) assert.ok(text.includes(expected), expected)
})

test('WordPerfect retains both independently pinned POLE source grants verbatim in its root notice', async () => {
  const notice = await readFile(new URL('../renderers/wordperfect/THIRD_PARTY_NOTICES.md', import.meta.url))
  const registry = JSON.parse(await readFile(new URL('./licenses/asset-family-materials.json', import.meta.url)))
  for (const [filename, bytes, sha256] of [
    ['LICENSE.POLE-RVNGOLEStream.h.txt', 1633, 'b64785f0016b464ab95671932f2b000cab1d792d822afbd3a4975b720c3becd4'],
    ['LICENSE.POLE-RVNGOLEStream.cpp.txt', 1869, '1a04bf9e2eeb4b0fa2ac5e21fb414417b1afc0d444881b893e0c6a4a3e3fde41']
  ]) {
    const sourcePath = 'packages/renderers/wordperfect/vendor/libwpd-src/' + filename
    const original = await readFile(new URL('../../' + sourcePath, import.meta.url))
    assert.equal(original.length, bytes)
    assert.equal(createHash('sha256').update(original).digest('hex'), sha256)
    assert.ok(notice.includes(original), filename)
    const material = registry.materials.find(entry => entry.sourcePath === sourcePath)
    assert.ok(material, filename)
    assert.equal(material.kind, 'original-license-grant')
    assert.equal(material.declaredLicense, 'BSD-3-Clause')
    assert.equal(material.bytes, bytes)
    assert.equal(material.sha256, sha256)
  }
})

test('the associated workspace grant and every required contributor notice remain byte-exact', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fv-full-notices-'))
  try {
    const full = join(root, 'packages/components/web-full')
    const owner = join(root, 'packages/renderers/3d')
    await mkdir(join(full, '.build'), { recursive: true })
    await mkdir(join(full, 'dist'))
    await mkdir(owner, { recursive: true })
    await writeFile(join(owner, 'package.json'), JSON.stringify({ name: '@file-viewer/renderer-3d', version: '1.0.0' }))
    await writeFile(join(owner, 'LICENSE'), 'Original host grant\r\n')
    await writeFile(join(owner, 'GEO3D_THIRD_PARTY_NOTICES.md'), 'Original contributor notice\r\n')
    await writeFile(join(full, '.build/iife-inputs.json'), JSON.stringify({
      purpose: 'private-actual-bundle-input-evidence', packages: [{ name: '@file-viewer/renderer-3d' }]
    }))
    const notice = join(full, 'dist/THIRD_PARTY_LICENSES.txt')
    const section = '@file-viewer/renderer-3d@1.0.0\n\nOriginal host grant\r\n'
    await writeFile(notice, section)
    await assert.rejects(verifyFullWorkspaceNotices(root), /GEO3D_THIRD_PARTY_NOTICES/)
    await writeFile(notice, section + '\nOriginal contributor notice\r\n')
    assert.equal((await verifyFullWorkspaceNotices(root)).checked.length, 1)
    await writeFile(notice, section + '\nOriginal contributor notice\n')
    await assert.rejects(verifyFullWorkspaceNotices(root), /GEO3D_THIRD_PARTY_NOTICES/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('normal Full collector preserves prior workspace grants and PDF attribution and rejects notice loss', async t => {
  const root = await mkdtemp(join(tmpdir(), 'fv-full-pdf-notices-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const pdf = { packageName: '@file-viewer/renderer-pdf', directory: 'packages/renderers/pdf',
    noticeFiles: ['THIRD_PARTY_NOTICES.md'] }
  const owners = [...fullWorkspaceLicensePackages.filter(owner => owner.packageName !== pdf.packageName), pdf]
  const pdfNotice = 'Original PDF upstream declaration\r\n'
  const expected = []
  const inputs = {}
  for (const owner of owners) {
    const directory = join(root, owner.directory)
    await mkdir(directory, { recursive: true })
    const original = await readFile(new URL('../../' + owner.directory + '/LICENSE', import.meta.url))
    const metadata = { name: owner.packageName, version: '1.0.0',
      license: owner.packageName === '@file-viewer/doc' ? 'MIT' : 'Apache-2.0' }
    await writeFile(join(directory, 'package.json'), JSON.stringify(metadata))
    await writeFile(join(directory, 'LICENSE'), original)
    const notices = []
    for (const filename of owner.noticeFiles || []) {
      const bytes = owner.packageName === pdf.packageName ? Buffer.from(pdfNotice) :
        await readFile(new URL('../../' + owner.directory + '/' + filename, import.meta.url))
      await writeFile(join(directory, filename), bytes)
      notices.push(bytes)
    }
    const entry = join(directory, 'index.js')
    await writeFile(entry, 'export const used = true\n')
    inputs[entry] = {}
    expected.push({ name: owner.packageName, version: metadata.version, original, notices })
  }
  const full = join(root, 'packages/components/web-full')
  await mkdir(join(full, '.build'), { recursive: true })
  await mkdir(join(full, 'dist'))
  await writeFile(join(full, '.build/iife-inputs.json'), JSON.stringify({
    purpose: 'private-actual-bundle-input-evidence', packages: expected.map(({ name, version }) => ({ name, version }))
  }))
  const output = join(full, 'dist/THIRD_PARTY_LICENSES.txt')
  await writeBundleNotices({ inputs }, output, {
    includeWorkspacePackages: fullWorkspaceLicensePackages.map(owner => owner.packageName)
  })
  const complete = await readFile(output)
  const sections = complete.toString().split('\n\n========================================\n\n')
  for (const owner of expected) {
    const matches = sections.filter(section => section.startsWith(owner.name + '@1.0.0\n\n'))
    assert.equal(matches.length, 1, 'Each physically bundled workspace owner needs its own section: ' + owner.name)
    const section = Buffer.from(matches[0])
    for (const original of [owner.original, ...owner.notices]) assert.ok(section.includes(original))
  }
  assert.equal((await verifyFullWorkspaceNotices(root)).checked.length, owners.length)
  for (const replacement of ['', 'Changed PDF upstream declaration\r\n', pdfNotice.replaceAll('\r\n', '\n')]) {
    await writeFile(output, complete.toString().replace(pdfNotice, replacement))
    await assert.rejects(verifyFullWorkspaceNotices(root), /THIRD_PARTY_NOTICES/)
  }
})

test('normal Full collector includes WordPerfect upstream bytes and rejects notice removal, replacement or truncation', async t => {
  const root = await mkdtemp(join(tmpdir(), 'fv-full-wordperfect-notices-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const owner = fullWorkspaceLicensePackages.find(entry => entry.packageName === '@file-viewer/renderer-wordperfect')
  const directory = join(root, owner.directory)
  const full = join(root, 'packages/components/web-full')
  await mkdir(directory, { recursive: true })
  await mkdir(join(full, '.build'), { recursive: true })
  await mkdir(join(full, 'dist'))
  const notice = await readFile(new URL('../renderers/wordperfect/THIRD_PARTY_NOTICES.md', import.meta.url))
  await writeFile(join(directory, 'package.json'), JSON.stringify({ name: owner.packageName, version: '1.0.0', license: 'Apache-2.0' }))
  await writeFile(join(directory, 'LICENSE'), await readFile(new URL('../renderers/wordperfect/LICENSE', import.meta.url)))
  await writeFile(join(directory, 'THIRD_PARTY_NOTICES.md'), notice)
  const entry = join(directory, 'index.js')
  await writeFile(entry, 'export const used = true\n')
  await writeFile(join(full, '.build/iife-inputs.json'), JSON.stringify({ purpose: 'private-actual-bundle-input-evidence',
    packages: [{ name: owner.packageName, version: '1.0.0' }] }))
  const output = join(full, 'dist/THIRD_PARTY_LICENSES.txt')
  await writeBundleNotices({ inputs: { [entry]: {} } }, output, { includeWorkspacePackages: [owner.packageName] })
  const complete = await readFile(output)
  assert.ok(complete.includes(notice))
  assert.equal((await verifyFullWorkspaceNotices(root)).checked.length, 1)
  for (const replacement of ['', 'Replaced upstream attribution\n', notice.subarray(0, Math.floor(notice.length / 2)).toString()]) {
    await writeFile(output, complete.toString().replace(notice.toString(), replacement))
    await assert.rejects(verifyFullWorkspaceNotices(root), /THIRD_PARTY_NOTICES/)
  }
})
