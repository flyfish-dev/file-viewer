import assert from 'node:assert/strict'
import { readFileSync, realpathSync } from 'node:fs'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { assertAngularViteToolchain } from '../../apps/component-demo/scripts/lib/angular-toolchain.mjs'
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
function angularCohort(manifest) {
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies }
  const toolingNames = new Set(['@angular/build', '@angular/cli'])
  for (const name of [
    'common',
    'compiler',
    'core',
    'platform-browser',
    'compiler-cli',
    'build',
    'cli'
  ]) {
    assert.ok(dependencies[`@angular/${name}`], `Missing Angular cohort member: ${name}`)
  }
  const entries = Object.entries(dependencies).filter(([name]) => name.startsWith('@angular/'))
  for (const [name, version] of entries) {
    assert.match(version, /^\d+\.\d+\.\d+$/, `${name} must pin a stable exact version`)
  }
  const framework = entries
    .filter(([name]) => !toolingNames.has(name))
    .map(([, version]) => version)
  const tooling = [...toolingNames].map((name) => dependencies[name])
  // Framework packages have exact compiler/core peers; CLI/build publish patches separately.
  assert.equal(
    new Set(framework).size,
    1,
    'Angular framework and compiler must use one exact cohort'
  )
  assert.equal(new Set(tooling).size, 1, 'Angular build and CLI must use one exact tooling cohort')
  // Keep this fixture on a reviewed release line. npm install/ls verifies actual peer ranges.
  assert.equal(
    framework[0].split('.').slice(0, 2).join('.'),
    tooling[0].split('.').slice(0, 2).join('.'),
    'Angular framework/tooling release lines must match'
  )
}
const fixture = JSON.parse(read('apps/component-demo/test/angular-pptx/package.json'))
test('cold Angular consumer pins coherent framework and tooling groups', () =>
  angularCohort(fixture))
test('cold Angular consumer uses the patched Vite pinned by its builder', () => {
  assertAngularViteToolchain(fixture, '8.3.8', '8.3.8')
  assert.throws(() => assertAngularViteToolchain(fixture, '8.3.6', '8.3.6'), /patched Vite/)
  assert.throws(() => assertAngularViteToolchain(fixture, '8.3.8', '8.3.7'), /Physical Vite/)
  assert.throws(() => assertAngularViteToolchain(fixture, '^8.3.8', '8.3.8'), /exact Vite/)
  const stale = structuredClone(fixture)
  stale.overrides['@angular/build'].vite = '8.3.4'
  assert.throws(() => assertAngularViteToolchain(stale, '8.3.8', '8.3.4'), /must not downgrade/)
})

test('only frozen CAD sources are excluded from npm updates', () => {
  const root = read('.github/dependabot.yml').split('  - package-ecosystem: npm')[1]
  const block = root.match(/^    exclude-paths:\n((?:      - .+\n)+)/m)?.[1]
  assert.deepEqual(block?.trimEnd().split('\n'), [
    "      - 'packages/build-support/cad-source-snapshots/**'",
    "      - 'packages/build-support/testdata/cad-source-legacy-3.3.3/**'"
  ])
  assert.match(root, /security-updates:\s+applies-to: security-updates\s+patterns:\s+- '\*'/)
  assert.doesNotMatch(root, /dependency-name: ['"]?dompurify/)
})
test('Dependabot leaves version-bound dependencies to coordinated upgrades', () => {
  const root = read('.github/dependabot.yml').split('  - package-ecosystem: npm')[1]
  const rules = root.split(/^      - dependency-name: /m).slice(1)
  const patched = [...read('pnpm-workspace.yaml').matchAll(/^  (\S+)@[\d.]+: patches\//gm)]
  const coordinated = new Set([
    ...patched.map(([, name]) => name),
    '@types/react',
    'playwright',
    'xslt-polyfill',
    '@giro3d/giro3d',
    'web-ifc',
    '@cornerstonejs/core',
    '@cornerstonejs/dicom-image-loader',
    '@cornerstonejs/metadata'
  ])
  const held = new Set()
  for (const rule of rules) {
    const name = rule.split('\n', 1)[0].replaceAll("'", '')
    if (!rule.includes('version-update:semver-patch')) continue
    assert.match(rule, /\n        update-types:/)
    assert.doesNotMatch(rule, /\n        versions:/)
    assert.match(rule, /version-update:semver-major/)
    assert.match(rule, /version-update:semver-minor/)
    held.add(name)
  }
  assert.deepEqual(held, coordinated)
})
test('independently released tooling patches are accepted', () => {
  const changed = structuredClone(fixture)
  for (const section of ['dependencies', 'devDependencies'])
    for (const key of Object.keys(changed[section] || {})) {
      if (key.startsWith('@angular/'))
        changed[section][key] = ['@angular/build', '@angular/cli'].includes(key)
          ? '22.1.7'
          : '22.1.6'
    }
  angularCohort(changed)
})
test('split framework peers still fail before installation', () => {
  const changed = structuredClone(fixture)
  changed.dependencies['@angular/core'] = '0.0.0'
  assert.throws(() => angularCohort(changed), /framework and compiler/)
})
test('split tooling releases and mixed release lines fail', () => {
  const changed = structuredClone(fixture)
  changed.devDependencies['@angular/cli'] = '0.0.0'
  assert.throws(() => angularCohort(changed), /tooling cohort/)
  changed.devDependencies['@angular/build'] = '0.0.0'
  assert.throws(() => angularCohort(changed), /release lines/)
})
test('missing members, ranges and prerelease versions are rejected', () => {
  for (const invalid of ['^22.1.7', 'latest', '22.1.7-rc.1']) {
    const changed = structuredClone(fixture)
    changed.devDependencies['@angular/cli'] = invalid
    assert.throws(() => angularCohort(changed), /stable exact version/)
  }
  const changed = structuredClone(fixture)
  delete changed.devDependencies['@angular/compiler-cli']
  assert.throws(() => angularCohort(changed), /Missing Angular/)
})
test('thumbnail declares and physically installs the reviewed happy-dom security runtime', () => {
  const manifest = JSON.parse(read('packages/thumbnail/package.json'))
  assert.equal(manifest.devDependencies['happy-dom'], '^21.0.4')
  const require = createRequire(new URL('../../packages/thumbnail/package.json', import.meta.url))
  assert.equal(require('happy-dom/package.json').version, '21.0.4')
})
test('root and thumbnail declarations agree with the reviewed workspace Vitest cohort', () => {
  const root = JSON.parse(read('package.json'))
  const thumbnail = JSON.parse(read('packages/thumbnail/package.json'))
  const override = read('pnpm-workspace.yaml').match(/^  vitest: (\S+)$/m)?.[1]
  assert.ok(override)
  assert.ok(
    [override, `^${override}`].includes(root.devDependencies.vitest),
    'Root Vitest declaration must use the reviewed exact version or its caret range'
  )
  assert.equal(thumbnail.devDependencies.vitest, override)
})
test('root and thumbnail physically installed Vitest runtimes agree with the workspace override', () => {
  const override = read('pnpm-workspace.yaml').match(/^  vitest: (\S+)$/m)?.[1]
  assert.ok(override)
  for (const path of ['package.json', 'packages/thumbnail/package.json']) {
    // Resolve from each package; root hoisting alone must not conceal a split runner installation.
    const require = createRequire(new URL(`../../${path}`, import.meta.url))
    const installed = require('vitest/package.json')
    assert.equal(installed.name, 'vitest')
    assert.equal(installed.version, override, `${path}: installed Vitest does not match override`)
  }
})
test('docs and Vite physically install the declared PostCSS workspace cohort', () => {
  const override = read('pnpm-workspace.yaml').match(/^  postcss: (\S+)$/m)?.[1]
  assert.ok(override)
  const manifest = JSON.parse(read('apps/docs-site/package.json'))
  assert.ok(
    [override, `^${override}`].includes(manifest.devDependencies.postcss),
    'The PostCSS override must not mask the docs-site declaration'
  )
  const require = createRequire(new URL('../../apps/docs-site/package.json', import.meta.url))
  assert.equal(require('postcss/package.json').version, override)
  const browserRequire = createRequire(
    new URL('../../packages/capabilities/mermaid/package.json', import.meta.url)
  )
  const viteRequire = createRequire(browserRequire.resolve('vite/package.json'))
  assert.equal(viteRequire('postcss/package.json').version, override)
  // Both consumers must parse the same printable stylesheet, not merely report
  // a matching version from an ancestor package.
  const css = '@media print { .slide { --page-color: #123; color: var(--page-color) } }'
  for (const load of [require, viteRequire]) {
    const parserRequire = createRequire(load.resolve('postcss/package.json'))
    const idVersion = read('pnpm-workspace.yaml').match(/^ {2}nanoid: (\S+)$/m)?.[1]
    assert.equal(parserRequire('nanoid/package.json').version, idVersion)
    assert.match(parserRequire('nanoid').nanoid(8), /^[A-Za-z0-9_-]{8}$/)
    const atRule = load('postcss').parse(css).first
    assert.equal(atRule.name, 'media')
    assert.equal(atRule.params, 'print')
    assert.deepEqual(
      atRule.first.nodes.map(({ prop }) => prop),
      ['--page-color', 'color']
    )
  }
})
test('browser runtime builds use the same physical Vite cohort as public consumers', () => {
  const runtime = JSON.parse(read('packages/renderers/dicom/package.json'))
  const version = runtime.devDependencies.vite
  assert.match(version, /^\d+\.\d+\.\d+$/)
  for (const path of [
    'packages/renderers/dicom/package.json',
    'packages/capabilities/mermaid/package.json',
    'packages/components/vue3/package.json',
    'packages/components/web/package.json',
    'packages/components/web-full/package.json',
    'packages/compat/web/package.json',
    'packages/presets/vite-plugin/package.json',
    'apps/component-demo/package.json',
    'apps/viewer-demo/package.json',
    'apps/web-demo/package.json',
    'apps/official-site/package.json',
    'examples/vanilla-vite/package.json',
    'examples/react-vite/package.json',
    'examples/vue3-vite/package.json'
  ]) {
    const manifest = JSON.parse(read(path))
    assert.ok([version, `^${version}`].includes(manifest.devDependencies.vite), path)
    const require = createRequire(new URL(`../../${path}`, import.meta.url))
    assert.equal(require('vite/package.json').version, version, `${path}: split Vite build`)
  }
})
test('root browser regression tools are declared without relying on an ancestor installation', () => {
  const root = JSON.parse(read('package.json'))
  assert.equal(root.devDependencies.esbuild, '0.28.2')
  const require = createRequire(new URL('../../package.json', import.meta.url))
  assert.equal(require('esbuild/package.json').version, root.devDependencies.esbuild)
})
test('Demo query parsing uses the reviewed qs security patch without losing nested options', () => {
  const manifest = JSON.parse(read('apps/viewer-demo/package.json'))
  assert.equal(manifest.dependencies.qs, '^6.17.2')
  const require = createRequire(new URL('../../apps/viewer-demo/package.json', import.meta.url))
  assert.equal(require('qs/package.json').version, '6.17.2')
  const qs = require('qs')
  assert.deepEqual(
    qs.parse(
      'url=https%3A%2F%2Fexample.test%2Ffile.xlsx%3Fsig%3Da%252Bb&options[pdf][streaming]=false&options[ui][locale]=zh-CN'
    ),
    {
      url: 'https://example.test/file.xlsx?sig=a%2Bb',
      options: { pdf: { streaming: 'false' }, ui: { locale: 'zh-CN' } }
    }
  )
  const urlOptions = {
    url: 'https://example.test/a+b.pptx?label=A%2BB',
    options: { ui: { locale: 'zh-CN' }, slides: ['1', '3'] }
  }
  assert.deepEqual(
    qs.parse(qs.stringify(urlOptions)),
    urlOptions,
    'Preserve signed URLs and nested viewer options'
  )
  for (const encodeValuesOnly of [false, true]) {
    assert.doesNotThrow(() =>
      qs.stringify({ a: [{ toString: 'untrusted' }] }, { arrayFormat: 'comma', encodeValuesOnly })
    )
  }
  qs.parse('a[__proto__][fileViewerPolluted]=yes')
  assert.equal({}.fileViewerPolluted, undefined)
})
test('DOMPurify manifests, override and installed runtimes use the reviewed security release', () => {
  const patchedVersion = '3.5.1'
  const override = read('pnpm-workspace.yaml').match(/^  dompurify: (\S+)$/m)?.[1]
  assert.equal(override, patchedVersion, 'Workspace override must not restore vulnerable DOMPurify')
  for (const path of [
    'packages/core/package.json',
    ...['doc', 'drawing', 'pptx', 'text'].map((name) => `packages/renderers/${name}/package.json`)
  ]) {
    const manifest = JSON.parse(read(path))
    // Consumers do not inherit this workspace's overrides: the published manifest must be safe too.
    assert.equal(manifest.dependencies.dompurify, patchedVersion, `${path}: unsafe consumer pin`)
    const require = createRequire(new URL(`../../${path}`, import.meta.url))
    assert.equal(require('dompurify').version, patchedVersion, `${path}: unsafe runtime`)
  }
})
test('docs-site Next uses the reviewed sharp security runtime', async () => {
  const docs = JSON.parse(read('apps/docs-site/package.json'))
  assert.equal(
    docs.dependencies.next,
    '16.5.3',
    'Docs must declare the reviewed Next security release'
  )
  const docsRequire = createRequire(new URL('../../apps/docs-site/package.json', import.meta.url))
  assert.equal(
    docs.dependencies['fumadocs-ui'],
    'npm:@fumadocs/base-ui@' + docs.dependencies['fumadocs-core'],
    'The docs UI has an exact peer on fumadocs-core'
  )
  assert.equal(
    docsRequire('next/package.json').version,
    '16.5.3',
    'Installed Next must match the security declaration'
  )
  const patchedVersion = '0.35.6'
  const require = createRequire(new URL('../../apps/docs-site/package.json', import.meta.url))
  // Resolve through Next: a root dependency must not conceal its image-processing runtime.
  const nextRequire = createRequire(require.resolve('next/package.json'))
  const sharp = nextRequire('sharp')
  assert.equal(sharp.versions.sharp, patchedVersion, 'Unsafe Next sharp runtime')
  const pixel = Buffer.from([7, 19, 23, 255])
  const png = await sharp(pixel, { raw: { width: 1, height: 1, channels: 4 } })
    .png()
    .toBuffer()
  const decoded = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([decoded.info.width, decoded.info.height, decoded.info.channels], [1, 1, 4])
  assert.deepEqual(decoded.data, pixel, 'The image codec loaded by Next must decode its own PNG')
  const override = read('pnpm-workspace.yaml').match(/^  'sharp@<0\.35\.6': (\S+)$/m)?.[1]
  assert.equal(override, patchedVersion, 'Workspace override must retain the reviewed sharp fix')
})
test('Dependabot groups version and security Angular updates in the nested fixture', () => {
  const entry = read('.github/dependabot.yml')
    .split('  - package-ecosystem: npm')
    .find((part) => part.includes('directory: /apps/component-demo/test/angular-pptx'))
  assert.ok(entry)
  assert.match(
    entry,
    /angular-version-cohort:\s+applies-to: version-updates\s+patterns:\s+- '@angular\/\*'/
  )
  assert.match(
    entry,
    /angular-security-cohort:\s+applies-to: security-updates\s+patterns:\s+- '@angular\/\*'/
  )
})

test('IFC importer and copied WASM use the same verified physical web-ifc package', () => {
  // 0.0.78's JS/WASM StreamMeshes ABI was incompatible. Verify the exact
  // 0.0.79 physical JS/WASM pair with the original IFC4/IFC4.3 browser cases.
  const version = '0.0.79'
  const manifest = JSON.parse(read('packages/renderers/3d/package.json'))
  const demo = JSON.parse(read('apps/viewer-demo/package.json'))
  assert.equal(manifest.devDependencies['web-ifc'], version)
  assert.equal(manifest.peerDependencies['web-ifc'], version)
  assert.equal(demo.dependencies['web-ifc'], version)
  const require = createRequire(
    new URL('../../packages/renderers/3d/package.json', import.meta.url)
  )
  const entry = require.resolve('web-ifc')
  const importerRequire = createRequire(require.resolve('@thatopen/fragments'))
  assert.equal(realpathSync(importerRequire.resolve('web-ifc')), realpathSync(entry))
  assert.equal(
    JSON.parse(readFileSync(join(dirname(entry), 'package.json'), 'utf8')).version,
    version
  )
})

test('modern React consumers keep React 19 types when the legacy wrappers update', () => {
  for (const directory of [
    'apps/component-demo',
    'apps/docs-site',
    'examples/react-vite',
    'packages/compat/react',
    'packages/components/react',
    'packages/components/react-full'
  ]) {
    const path = `${directory}/package.json`
    const manifest = JSON.parse(read(path))
    assert.match(manifest.devDependencies['@types/react'], /^[~^]?19\./, path)
    const require = createRequire(new URL(`../../${path}`, import.meta.url))
    assert.match(require('@types/react/package.json').version, /^19\./, path)
    assert.match(require('react/package.json').version, /^19\./, path)
  }
})
test('React legacy wrappers keep React 17 declarations when modern type packages update', () => {
  const rootUpdates = read('.github/dependabot.yml').split('  - package-ecosystem: npm')[1]
  assert.match(
    rootUpdates,
    /dependency-name: '@types\/react'\s+update-types:\s+- version-update:semver-major/
  )
  for (const id of ['react-legacy', 'react-legacy-full']) {
    const path = `packages/components/${id}/package.json`
    const manifest = JSON.parse(read(path))
    assert.equal(manifest.devDependencies['@types/react'], '^17.0.0')
    const require = createRequire(new URL(`../../${path}`, import.meta.url))
    assert.match(require('@types/react/package.json').version, /^17\./)
    assert.match(require('react/package.json').version, /^17\./)
  }
})
