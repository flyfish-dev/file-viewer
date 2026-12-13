# Select a renderer for one document

Install the renderer plugins normally, then select an installed renderer by its **definition ID**. Selection belongs to a viewer and a document; it does not change the extension registry or another open viewer.

## Register a compatible alternative

The default renderer owns its `extensions` and optional `filenamePatterns`. An alternative uses `selectionOnly: true` with the formats it supports. The alternative remains available for explicit selection and never replaces default routing, regardless of installation order.

When a specialist definition already declares `enhancesExtensions`, installing it with `selectionOnly: true` makes those formats available for explicit selection without transferring the default owner's extensions.

This small example registers two local text engines:

```ts
import { createViewer, type FileViewerRendererPlugin, type RendererLoader } from '@file-viewer/core'

const textLoader =
  (heading: string): RendererLoader =>
  async ({ source, surface }) => {
    const title = surface.container.ownerDocument.createElement('h2')
    title.textContent = heading
    const content = surface.container.ownerDocument.createElement('pre')
    content.textContent = new TextDecoder().decode(source.buffer)
    surface.container.replaceChildren(title, content)
    return { destroy: () => surface.container.replaceChildren() }
  }

const textEngines: FileViewerRendererPlugin = {
  id: 'application-text-engines',
  definitions: [
    {
      id: 'plain-text',
      label: 'Plain text',
      category: 'document',
      extensions: ['txt'],
      load: textLoader('Preview')
    },
    {
      id: 'inspection-text',
      label: 'Inspection text',
      category: 'document',
      extensions: ['txt'],
      selectionOnly: true,
      load: textLoader('Inspection')
    }
  ]
}

const viewer = createViewer(document.querySelector('#preview')!, {
  options: { rendererMode: 'replace', renderers: [textEngines] }
})
const source = { filename: 'report.txt', buffer: new TextEncoder().encode('Hello').buffer }
await viewer.load(source, { rendererId: 'inspection-text' })
console.log(viewer.getRenderer()?.id) // inspection-text
await viewer.load(source) // plain-text; the one-load choice is not retained
```

For a real optional engine, keep the heavy import inside its loader or handler. Selection reads installed definitions only. It does not import engines, run loaders, or probe `selectionOnly` definitions. Plugins must already be registered in the viewer; selection does not install packages or fetch services.

The ID to select is the definition's `id` (for example, `inspection-text`), not the enclosing plugin's `id` (`application-text-engines`) or its package name.

## Choose from framework options

`options.selectRenderer` can return a renderer ID or a promise for one. It receives the normalized document source, the default renderer ID, compatible installed renderer IDs, and immediate parent information for embedded documents.

```ts
import type { FileViewerOptions } from '@file-viewer/core'

const options: FileViewerOptions = {
  rendererMode: 'replace' as const,
  renderers: [textEngines],
  selectRenderer({ source, availableRendererIds }) {
    if (source.filename === 'report.txt' && availableRendererIds.includes('inspection-text')) {
      return 'inspection-text'
    }
    return undefined
  },
  onRendererSelected(selection) {
    console.log(selection.source.filename, selection.rendererId, selection.parent?.rendererId)
  }
}
```

Pass this options object to the framework component as usual. A per-load `rendererId` on the imperative API takes precedence over the callback. Return `undefined` to keep the default renderer. If the callback rejects, the load fails.

| API                                     | Meaning                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `load(source, { rendererId })`          | Select for this load only, without inheriting the override into attachments.                        |
| `options.selectRenderer(context)`       | Select independently for each root or embedded source.                                              |
| `options.onRendererSelected(selection)` | Observe the chosen engine before it loads. This is a selection notification, not a readiness event. |
| `viewer.getRenderer()`                  | Read the engine selected for the current root document.                                             |
| `viewer.getRenderer('txt')`             | Query the default route for an extension; this does not change or query a per-document override.    |

`selection.requestedRendererId` is present when the host made an explicit choice. `availableRendererIds` includes only compatible definitions that have an installed loader. Compatibility uses the detected source extension or a matching `filenamePatterns` claim.

## Choose a renderer by ZIP contents

Register the archive renderer and your own `pcb-stack` definition with `extensions: ['zip']` and `selectionOnly: true`. The example picks your renderer only for a top-level ZIP containing a Gerber layer. Other ZIPs still open as archives.

```ts
import { listFileViewerZipEntries, type FileViewerOptions } from '@file-viewer/core'

const options: FileViewerOptions = {
  async selectRenderer({ source, signal, parent, availableRendererIds }) {
    if (parent || source.extension !== 'zip' || !availableRendererIds.includes('pcb-stack')) return
    const names = await listFileViewerZipEntries(source, { signal })
    return names?.some(name => /\.(gtl|gbl|gbr)$/i.test(name)) ? 'pcb-stack' : undefined
  }
}
```

`listFileViewerZipEntries` reads UTF-8 names from a local file, Blob or ArrayBuffer without extracting entries. It returns `undefined` for URL-only sources, encrypted or unsupported layouts, and directories over 8 MiB by default. Use `maxPackageMetadataBytes` to change that limit. Treat names as untrusted hints. A replacement or teardown cancels the probe through `signal`.

If you call the selection helper directly, use `selectFileViewerRendererAsync` for asynchronous callbacks. The existing `selectFileViewerRenderer` helper stays synchronous.

## Embedded documents

Keep the container renderer installed alongside both document engines. In the selector, choose the alternative only for the extracted document's format or filename:

```ts
import { archiveRenderer } from '@file-viewer/renderer-archive'

const options: FileViewerOptions = {
  rendererMode: 'replace' as const,
  renderers: [archiveRenderer, textEngines],
  selectRenderer({ source, parent }) {
    if (parent?.rendererId === 'archive' && source.extension === 'txt') {
      return 'inspection-text'
    }
    return undefined
  },
  onRendererSelected({ source, rendererId, parent }) {
    console.log({ filename: source.filename, rendererId, outerFilename: parent?.source.filename })
  }
}
```

Opening a ZIP keeps `archive` as the outer renderer. Clicking a text entry selects `inspection-text` for that entry and emits its own notification with the ZIP as its parent. Choosing another entry is a new selection. The root viewer's `getRenderer()` continues to return `archive`.

Container renderers pass their current `FileRenderContext` when invoking `renderNestedBuffer`; the shared bridge preserves `rendererSelection` as parent metadata. The bundled archive path also applies the selector when used through its standalone nested-preview fallback.

## Selection failures

An explicit unavailable or incompatible choice never invokes the default renderer. The imperative `load` call rejects with `FileViewerRendererSelectionError`; component and embedded-preview paths retain their existing error presentation. `onDiagnostic` also receives an error diagnostic with the same code and requested ID.

| Error code                        | Cause                                                                        |
| --------------------------------- | ---------------------------------------------------------------------------- |
| `renderer-selection-unavailable`  | The ID is absent or its definition has no installed loader.                  |
| `renderer-selection-incompatible` | The selected definition does not support the detected extension or filename. |

There is no automatic fallback for explicit selection or for an error thrown by the selected engine. A host that wants fallback can handle the failure and make a new, visible load decision. Omitting selection preserves existing routing and content-signature diagnostics.

The synthetic two-engine and real ZIP-entry regression cases run with `pnpm exec vitest run test/renderer-selection.spec.ts`.
