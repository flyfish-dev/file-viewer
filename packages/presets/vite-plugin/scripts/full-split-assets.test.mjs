import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

test('Full asset copy merges only exact declared split owners without relaxing required files', async () => {
  const temporary = await mkdtemp(join(tmpdir(), 'full-split-asset-contract-'))
  const originalCwd = process.cwd()
  const log = console.log,
    warn = console.warn
  try {
    for (const mode of [
      'valid',
      'version',
      'range',
      'identity',
      'missing',
      'conflict',
      'undeclared-asset',
      'escape'
    ]) {
      const root = join(temporary, mode)
      const write = async (path, bytes) => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, bytes)
      }
      const full = join(root, 'node_modules/@file-viewer/web-full')
      const definitions = [
        {
          rendererId: 'cad',
          name: '@file-viewer/assets-cad',
          id: 'cad-runtime',
          path: 'wasm/cad/runtime.wasm',
          kind: 'wasm'
        },
        {
          rendererId: 'drawing',
          name: '@file-viewer/assets-drawing',
          id: 'drawio-runtime',
          path: 'vendor/drawio/viewer.js',
          kind: 'script'
        }
      ]
      const groups = definitions.map((item) => ({
        rendererId: item.rendererId,
        assets: [
          {
            id: item.id,
            rendererId: item.rendererId,
            defaultPath: item.path,
            kind: item.kind,
            target: 'public',
            required: true
          }
        ]
      }))
      if (mode === 'escape') groups[0].assets[0].defaultPath = '../outside.wasm'
      await write(
        join(root, 'package.json'),
        JSON.stringify({ type: 'module', dependencies: { '@file-viewer/web-full': '3.2.0' } })
      )
      await write(
        join(full, 'package.json'),
        JSON.stringify({
          name: '@file-viewer/web-full',
          version: '3.2.0',
          main: 'index.js',
          dependencies: Object.fromEntries(
            definitions.map((item) => [item.name, mode === 'range' ? '^3.2.0' : '3.2.0'])
          )
        })
      )
      await write(join(full, 'index.js'), 'export {}')
      await write(
        join(full, 'dist/flyfish-viewer-assets.json'),
        JSON.stringify({ schemaVersion: 1, rendererAssetManifests: groups })
      )
      await write(
        join(full, 'dist/flyfish-viewer-manifest.json'),
        JSON.stringify({ schemaVersion: 1, version: '3.2.0' })
      )
      await write(join(full, 'dist/original.txt'), 'unchanged base payload')
      for (const [index, item] of definitions.entries()) {
        if (mode === 'missing' && index === 0) continue
        const packageRoot = join(full, 'node_modules', item.name)
        const version = mode === 'version' && index === 0 ? '3.1.0' : '3.2.0'
        await write(
          join(packageRoot, 'package.json'),
          JSON.stringify({
            name: mode === 'identity' && index === 0 ? 'wrong-owner' : item.name,
            version
          })
        )
        const group = structuredClone(groups[index])
        if (mode === 'undeclared-asset' && index === 0) group.assets[0].id = 'not-in-full'
        await write(
          join(packageRoot, 'viewer/file-viewer-asset-pack.json'),
          JSON.stringify({
            schemaVersion: 1,
            packageName: item.name,
            packageVersion: version,
            rendererAssetManifests: [group]
          })
        )
        await write(join(packageRoot, 'viewer', item.path), `synthetic ${item.rendererId} bytes`)
      }
      if (mode === 'conflict')
        await write(join(full, 'dist', definitions[1].path), 'different base bytes')
      const isolated = join(root, 'plugin.mjs')
      await copyFile(new URL('../dist/index.js', import.meta.url), isolated)
      process.chdir(root)
      const { fileViewerRenderers } = await import(pathToFileURL(isolated).href)
      const plugin = fileViewerRenderers({
        preset: false,
        formats: ['pptx'],
        scan: false,
        autoPresets: false,
        copyAssets: { mode: 'build', baseDir: 'assets/viewer' }
      })
      plugin.configResolved({
        root,
        publicDir: join(root, 'public'),
        base: '/tenant/app/',
        build: { outDir: 'dist' }
      })
      console.log = () => {}
      console.warn = () => {}
      if (mode === 'valid') {
        await plugin.closeBundle()
        const target = join(root, 'dist/assets/viewer')
        for (const item of definitions)
          assert.equal(
            await readFile(join(target, item.path), 'utf8'),
            `synthetic ${item.rendererId} bytes`
          )
        assert.equal(await readFile(join(target, 'original.txt'), 'utf8'), 'unchanged base payload')
        assert.equal(
          JSON.parse(await readFile(join(target, 'flyfish-viewer-manifest.json'))).version,
          '3.2.0'
        )
        const manifest = JSON.parse(await readFile(join(target, 'flyfish-viewer-assets.json')))
        assert.deepEqual(manifest.rendererAssetManifests, groups)
        assert.ok(
          manifest.assets.every(
            (asset) => asset.copied && asset.required && asset.sourceVersion === '3.2.0'
          )
        )
        assert.deepEqual(
          manifest.assets.map((asset) => asset.sourcePackage),
          definitions.map((item) => item.name)
        )
      } else {
        const patterns = {
          version: /expected 3\.2\.0/,
          range: /must pin/,
          identity: /identity differs/,
          missing: /Could not resolve installed asset owner/,
          conflict: /Asset owners conflict/,
          'undeclared-asset': /differs from the declared Full manifest/,
          escape: /escapes/
        }
        await assert.rejects(plugin.closeBundle(), patterns[mode])
        if (mode === 'conflict')
          assert.equal(
            await readFile(join(root, 'dist/assets/viewer', definitions[1].path), 'utf8'),
            'different base bytes'
          )
      }
      console.log = log
      console.warn = warn
    }
  } finally {
    console.log = log
    console.warn = warn
    process.chdir(originalCwd)
    await rm(temporary, { recursive: true, force: true })
  }
})

test('compact and physical CLI payloads validate CAD aliases before merging into existing outputs', async t => {
  const root = await mkdtemp(join(tmpdir(), 'compact-full-'))
  const cwd = process.cwd()
  t.after(async () => {
    process.chdir(cwd)
    await rm(root, { recursive: true, force: true })
  })
  const write = async (path, body) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, typeof body === 'string' ? body : JSON.stringify(body))
  }
  const version = '3.4.0'
  const owner = '@file-viewer/vue3-full'
  const name = 'file-viewer-copy-assets'
  const carrier = join(root, 'node_modules', name)
  const viewer = join(carrier, 'viewer')
  const asset = {
    id: 'cad-compat-directory',
    rendererId: 'cad',
    defaultPath: 'wasm/cad/0.8.1/',
    target: 'public',
    kind: 'directory',
    required: true,
    compatibilityFiles: {}
  }
  const writeManifest = () => write(join(viewer, 'flyfish-viewer-assets.json'), {
    schemaVersion: 1,
    rendererAssetManifests: [{ rendererId: 'cad', assets: [asset] }]
  })
  await write(join(root, 'package.json'), { type: 'module', dependencies: { [owner]: version } })
  await write(join(root, 'node_modules', owner, 'package.json'), {
    name: owner, version, dependencies: { [name]: version }
  })
  await write(join(carrier, 'package.json'), { name, version })
  await write(join(viewer, 'flyfish-viewer-manifest.json'), { version })
  await write(join(viewer, asset.defaultPath, 'NOTICE'), 'original notice')
  for (const file of ['dwfv-render.wasm', 'dwg-worker.js', 'libredwg-web.js', 'libredwg-web.wasm']) {
    await write(join(viewer, 'wasm/cad', file), file)
    asset.compatibilityFiles[file] = createHash('sha256').update(file).digest('hex')
  }
  await writeManifest()
  const entry = join(root, 'plugin.mjs')
  await copyFile(new URL('../dist/index.js', import.meta.url), entry)
  process.chdir(root)
  const { fileViewerRenderers } = await import(pathToFileURL(entry).href)
  const plugin = fileViewerRenderers({
    preset: false, formats: ['cad'], scan: false, autoPresets: false,
    copyAssets: { mode: 'build', baseDir: 'viewer' }
  })
  plugin.configResolved({ root, publicDir: join(root, 'public'), base: '/', build: { outDir: 'dist' } })
  const target = join(root, 'dist/viewer', asset.defaultPath)
  await plugin.closeBundle()
  await plugin.closeBundle()
  assert.equal(await readFile(join(target, 'NOTICE'), 'utf8'), 'original notice')
  for (const file of Object.keys(asset.compatibilityFiles))
    assert.equal(await readFile(join(target, file), 'utf8'), file)
  await write(join(target, 'dwfv-render.wasm'), 'local change')
  await assert.rejects(plugin.closeBundle(), /Conflicting CAD/)
  assert.equal(await readFile(join(target, 'dwfv-render.wasm'), 'utf8'), 'local change')

  // Older plugins copy the physical files without interpreting the descriptor.
  // Their presence must not let the directory merge overwrite a local edit.
  const alias = join(viewer, asset.defaultPath)
  for (const name of Object.keys(asset.compatibilityFiles))
    await write(join(alias, name), name)
  await write(join(alias, 'NOTICE'), 'new notice')
  await assert.rejects(plugin.closeBundle(), /Conflicting CAD/)
  assert.equal(await readFile(join(target, 'dwfv-render.wasm'), 'utf8'), 'local change')
  assert.equal(await readFile(join(target, 'NOTICE'), 'utf8'), 'original notice')
  await rm(join(target, 'dwfv-render.wasm'))
  const binary = join(target, 'libredwg-web.wasm')
  const unchanged = (await stat(binary)).mtimeMs
  await plugin.closeBundle()
  assert.equal(await readFile(join(target, 'dwfv-render.wasm'), 'utf8'), 'dwfv-render.wasm')
  assert.equal(await readFile(join(target, 'NOTICE'), 'utf8'), 'new notice')
  assert.equal((await stat(binary)).mtimeMs, unchanged)

  await write(join(alias, 'libredwg-web.wasm'), 'damaged alias')
  await assert.rejects(plugin.closeBundle(), /digest mismatch/)
  assert.equal(await readFile(binary, 'utf8'), 'libredwg-web.wasm')
  await write(join(alias, 'libredwg-web.wasm'), 'libredwg-web.wasm')
  if (process.platform !== 'win32') {
    await rm(binary)
    await symlink(join(alias, 'libredwg-web.wasm'), binary)
    await assert.rejects(plugin.closeBundle(), /Conflicting CAD|symbolic link/)
    await rm(binary)
    await rm(join(alias, 'dwg-worker.js'))
    await symlink(join(viewer, 'wasm/cad/dwg-worker.js'), join(alias, 'dwg-worker.js'))
    await assert.rejects(plugin.closeBundle(), /symbolic link/)
    await rm(join(alias, 'dwg-worker.js'))
  }
  await write(join(viewer, 'wasm/cad/dwfv-render.wasm'), 'wrong source')
  await assert.rejects(plugin.closeBundle(), /digest mismatch/)
  asset.defaultPath = '../outside/'
  await writeManifest()
  await assert.rejects(plugin.closeBundle(), /Invalid CAD/)
})
