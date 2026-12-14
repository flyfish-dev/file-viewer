import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// All paths intentionally resolve from the repository root.
const coreEntry = resolve('packages/core/dist/index.js')
const coreMessagesEntry = resolve('packages/core/dist/i18n/messages.js')
const coreBuiltinMessagesEntry = resolve('packages/core/dist/i18n/builtin-messages.js')
const vueEntry = resolve('packages/components/vue3/dist/index.mjs')
const vueFullTypesEntry = resolve('packages/components/vue3-full/dist/index.d.ts')

assert.ok(existsSync(coreEntry), `Missing built core entry: ${coreEntry}`)
assert.ok(existsSync(coreMessagesEntry), `Missing built core messages entry: ${coreMessagesEntry}`)
assert.ok(existsSync(coreBuiltinMessagesEntry), `Missing built core dictionary entry: ${coreBuiltinMessagesEntry}`)
assert.ok(existsSync(vueEntry), `Missing built Vue 3 entry: ${vueEntry}`)
assert.ok(existsSync(vueFullTypesEntry), `Missing built Vue 3 full types: ${vueFullTypesEntry}`)

// The locale generator replaces the compiler's dotted imports with independent
// dictionaries. Check the original ESM step in isolation, keeping dist intact.
async function readCompiledMessages() {
  const output = mkdtempSync(resolve(tmpdir(), 'file-viewer-core-locales-'))
  try {
    writeFileSync(resolve(output, 'package.json'), '{"type":"module"}')
    execFileSync(process.execPath, [
      createRequire(import.meta.url).resolve('typescript/bin/tsc'),
      '--project', 'packages/core/tsconfig.json',
      '--outDir', output,
      '--tsBuildInfoFile', resolve(output, 'core.tsbuildinfo')
    ], { stdio: 'inherit' })
    execFileSync(process.execPath, [
      'packages/core/scripts/fix-core-esm-extensions.mjs', '--dist-dir', output
    ], { stdio: 'inherit' })
    const entry = resolve(output, 'i18n/builtin-messages.js')
    const compiled = readFileSync(entry, 'utf8')
    assert.match(
      compiled,
      /from\s+['"]\.\/messages\.ja\.js['"]/,
      'The Core ESM build must resolve the dotted messages.ja source basename to messages.ja.js.'
    )
    assert.doesNotMatch(
      compiled,
      /from\s+['"]\.\/messages\.ja['"]/,
      'The Core ESM build must not retain an unresolved ./messages.ja import.'
    )
    return (await import(pathToFileURL(entry).href)).FILE_VIEWER_BUILTIN_MESSAGES
  } finally {
    rmSync(output, { recursive: true, force: true })
  }
}

const compiledMessages = await readCompiledMessages()
const builtMessages = readFileSync(coreBuiltinMessagesEntry, 'utf8')
const vueFullTypes = readFileSync(vueFullTypesEntry, 'utf8')
assert.match(
  builtMessages,
  /from\s+['"]\.\.\/locales\/ja-JP\.js['"]/,
  'The built Core must load the Japanese dictionary from its independent ESM entry.'
)
assert.doesNotMatch(
  builtMessages,
  /from\s+['"]\.\/messages\./,
  'The built Core must not import intermediate language modules.'
)
assert.match(
  vueFullTypes,
  /FileViewerToolbarSlotProps/,
  'The Vue 3 full component declarations must preserve typed toolbar slot props.'
)
assert.match(
  vueFullTypes,
  /['"]toolbar-start['"]/,
  'The Vue 3 full component declarations must expose toolbar-start.'
)
assert.match(
  vueFullTypes,
  /['"]toolbar-end['"]/,
  'The Vue 3 full component declarations must expose toolbar-end.'
)

const core = await import(pathToFileURL(coreEntry).href)
assert.deepEqual(Object.keys(compiledMessages).sort(), [...core.FILE_VIEWER_SUPPORTED_LOCALES].sort())
for (const locale of core.FILE_VIEWER_SUPPORTED_LOCALES) {
  const dictionary = await import(`@file-viewer/core/locales/${locale}`)
  assert.equal(dictionary.locale, locale)
  assert.equal(dictionary.default, core.FILE_VIEWER_BUILTIN_MESSAGES[locale])
  assert.deepEqual(dictionary.default, compiledMessages[locale], `Built messages differ for ${locale}`)
}
const unavailable = {
  download: false,
  print: false,
  exportHtml: false,
  zoom: false,
  zoomIn: false,
  zoomOut: false,
  zoomReset: false
}
const searchOnlyToolbar = {
  download: false,
  print: false,
  exportHtml: false,
  zoom: false,
  search: true,
  theme: false
}
const visibleSearchOnly = core.resolveVisibleFileViewerToolbar(searchOnlyToolbar, unavailable)

assert.equal(visibleSearchOnly.search, true, 'Search visibility must survive toolbar resolution.')
assert.equal(
  core.hasVisibleFileViewerToolbarActions(visibleSearchOnly),
  true,
  'A search-only toolbar must remain visible.'
)
assert.equal(
  core.resolveVisibleFileViewerToolbar(searchOnlyToolbar, unavailable, false).search,
  false,
  'Top-level search: false must hide the native search control.'
)

const toolbarStateInput = {
  extension: 'png',
  renderedReady: true,
  zoomState: core.createFileViewerZoomState(),
  toolbar: searchOnlyToolbar,
  options: { search: true }
}
assert.equal(
  core.resolveFileViewerToolbarState({ ...toolbarStateInput, searchAvailable: false }).showToolbar,
  false,
  'A search-only toolbar must stay hidden when the active renderer cannot search.'
)
assert.equal(
  core.resolveFileViewerToolbarState({ ...toolbarStateInput, extension: 'md', searchAvailable: true })
    .visibleToolbar.search,
  true,
  'A search-capable renderer must keep the native search control visible.'
)

const toolbarActions = core.createFileViewerToolbarControllerActionHandlers({
  getExtension: () => 'png',
  getSearchAvailable: () => false,
  getToolbar: () => searchOnlyToolbar,
  getRenderedReady: () => true,
  getZoomState: () => core.createFileViewerZoomState()
})
assert.equal(
  toolbarActions.resolveToolbarState().showToolbar,
  false,
  'Toolbar controllers must forward active renderer search availability.'
)

const packageRequire = createRequire(resolve('packages/components/vue3/package.json'))
const vuePackageJson = packageRequire.resolve('vue/package.json')
const vueRequire = createRequire(vuePackageJson)
const vueModule = await import(pathToFileURL(packageRequire.resolve('vue')).href)
const serverRendererModule = await import(
  pathToFileURL(vueRequire.resolve('@vue/server-renderer')).href
)
const { FileViewer } = await import(pathToFileURL(vueEntry).href)
const { createSSRApp, h } = vueModule
const { renderToString } = serverRendererModule

const renderViewer = async (options, slots = {}) => {
  const app = createSSRApp({
    render: () => h(FileViewer, { options }, slots)
  })
  return renderToString(app)
}

const searchHtml = await renderViewer({
  styleIsolation: 'none',
  search: true,
  toolbar: searchOnlyToolbar
})
assert.doesNotMatch(
  searchHtml,
  /viewer-search-input/,
  'The native search input must wait until a search-capable renderer is resolved.'
)

let startProps
let endProps
const slotHtml = await renderViewer(
  {
    styleIsolation: 'none',
    toolbar: false
  },
  {
    'toolbar-start': props => {
      startProps = props
      return h('span', { 'data-toolbar-start': 'true' }, 'start')
    },
    'toolbar-end': props => {
      endProps = props
      return h('span', { 'data-toolbar-end': 'true' }, 'end')
    }
  }
)

assert.match(slotHtml, /data-toolbar-start="true"/, 'toolbar-start must render without built-in actions.')
assert.match(slotHtml, /data-toolbar-end="true"/, 'toolbar-end must render without built-in actions.')
for (const [name, props] of [['toolbar-start', startProps], ['toolbar-end', endProps]]) {
  assert.ok(props, `${name} did not receive slot props.`)
  assert.equal(typeof props.api.searchDocument, 'function', `${name} api is incomplete.`)
  assert.equal(typeof props.availability.download, 'boolean', `${name} availability is incomplete.`)
  assert.equal(typeof props.zoomState.scale, 'number', `${name} zoomState is incomplete.`)
  assert.equal(typeof props.searchState.total, 'number', `${name} searchState is incomplete.`)
}

console.log('[verify-vue3-toolbar] Core ESM imports, renderer-bounded search visibility/rendering and start/end slot contracts verified.')
