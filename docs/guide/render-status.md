# Asynchronous renderer status

A renderer can mount its interface before its first page, frame, or other useful content appears. Use the public render-status contract to report that difference, including failures that occur after mounting or after the user has already seen content.

`ready` means **first usable content**. It does not certify that every page has rendered, that background work has finished, or that a document has complete visual fidelity.

The PDF renderer waits for the first page paint. A mounted toolbar, a worker starting up or a CSS zoom change does not signal readiness. If opening the file fails, the renderer reports `error`.

## Observe the current document

`options.onRenderStatus` works with the framework components and the framework-neutral viewer:

```ts
import type { FileViewerOptions } from '@file-viewer/core'

const options: FileViewerOptions = {
  onRenderStatus(status) {
    if (status.scope === 'embedded') {
      updateAttachmentStatus(status.loadId, status)
      return
    }

    updateDocumentStatus({
      loading: status.state === 'loading',
      ready: status.state === 'ready',
      error: status.state === 'error' ? status.error : null,
      rendererId: status.rendererId,
    })
  },
}
```

`createViewer` and `mountViewer` also emit `{ type: 'render-status', payload: status }` through `onEvent`. Vue 3 exposes the same payload through `@render-status`, including its shadow-DOM wrapper. Register either observation channel as appropriate for the application; registering both intentionally observes each notification twice.

`createViewer(...).getRenderStatus()` returns the current outer-document snapshot, or `null` after it is retired. `mountViewer(...).getState().renderStatus` carries that same outer-document status. The browser controller updates its existing `loading`, `ready`, and `error` fields for explicit readiness and later failures. Embedded events remain separate and do not replace the outer document's state.

## Read Word document properties

Word previews can report document properties without reopening the file. Set `options.onDocumentProperties` for DOCX, DOCM, DOTX or DOTM. It works with files, URLs, buffers and documents inside archives. Each call receives a fresh object with string values. Missing fields are omitted. If neither properties part is readable, the object is empty.

```ts
import type { FileViewerOptions } from '@file-viewer/core'

const options: FileViewerOptions = {
  onDocumentProperties(properties, source) {
    const { title, creator, Pages, Words } = properties
    console.log(source.parentFilename, source.filename, title, creator, Pages, Words)
  }
}
```

The core fields are `title`, `subject`, `creator`, `lastModifiedBy`, `created` and `modified`. The app fields are `Application`, `Company`, `Pages` and `Words`. Counts come from the last save and can differ from the preview. The hook observes metadata only.

## Status fields

| Field | Meaning |
| --- | --- |
| `loadId` | Opaque identity for this document load. A reload, replacement, another viewer, or embedded document receives a different identity. |
| `rendererId` | The installed renderer that owns this notification. |
| `filename` | The document's resolved display name. |
| `scope` | `document` for an outer preview; `embedded` for a nested preview. |
| `rootLoadId` | Identity of the outermost owning load. |
| `parentLoadId` | Immediate parent load for an embedded preview; absent for an outer document. |
| `state` | `loading`, `ready`, or `error`. |
| `mounted` | Whether the renderer's initial load has returned its session. It can be `true` while `state` remains `loading`. |
| `readiness` | On readiness, `renderer` means an explicit renderer signal; `load-complete` means the compatibility fallback. |
| `error` | The original reported failure when `state` is `error`. |

Snapshots and identity fields are immutable. Do not infer progress or identity by parsing `loadId`.

## Report status from a renderer

Direct `RendererDefinition.load` functions receive `context.renderStatus`. A `FileRenderHandler` receives the same reporter through its fourth argument, `FileRenderContext.renderStatus`; no framework-specific engine inspection is needed.

An asynchronous renderer calls `deferReady()` **before its initial load returns**. It calls `ready()` when useful content appears, and `error(error)` for a terminal failure, including a later Worker or WASM failure. These properties are optional so handlers remain compatible with older hosts.

The following small renderer deliberately mounts before its content appears:

```ts
import type { RendererDefinition } from '@file-viewer/core'

export const delayedTextRenderer: RendererDefinition = {
  id: 'delayed-text',
  label: 'Delayed text',
  category: 'document',
  extensions: ['txt'],
  async load({ source, surface, renderStatus, signal }) {
    renderStatus?.deferReady()

    const timer = setTimeout(() => {
      if (signal?.aborted || (renderStatus && !renderStatus.isCurrent())) return
      try {
        surface.container.textContent = new TextDecoder().decode(source.buffer)
        renderStatus?.ready()
      } catch (error) {
        renderStatus?.error(error)
      }
    }, 0)

    return {
      destroy() { clearTimeout(timer) },
    }
  },
}
```

For a Worker-backed engine, use the same reporter from its message and error callbacks. Keep a reference to the reporter belonging to that load. Continue disposing the engine and respecting its abort signal; the status contract guards notifications, not arbitrary renderer DOM writes.

An explicit `ready()` before the initial load returns is also valid. The later mount notification preserves that readiness rather than resetting it. Errors are terminal for the load: later `ready()` or repeated failure calls do not clear or replace the failure. A retry creates a new load.

## Replacement, closing, and embedded documents

Once a document is replaced, closed, aborted, or its session is destroyed, its reporter becomes inactive. Delayed `ready()` and `error()` calls have no effect. `isCurrent()` lets renderers check the same ownership rule before applying their own updates.

The standard `renderNestedBuffer` path creates a separate identity for each embedded preview and preserves the immediate-parent and root identities through further nesting. Retiring the outer document also invalidates descendant reporters. Closing one embedded preview does not alter the outer document's status or another embedded preview's identity.

## Existing renderers and lifecycle compatibility

Existing `load-start` and `load-complete` events retain their mount-lifecycle meaning and timing. `load()` continues to resolve after the existing mount work; it does not wait for an explicit readiness callback or an indefinite background operation.

When a renderer does not call `deferReady()`, returning its initial session produces a ready status with `readiness: 'load-complete'`. That preserves the behavior expected by existing integrations without claiming that the renderer explicitly verified usable content. Renderers that parse asynchronously after returning should adopt `deferReady()` and the explicit callbacks.

Calling `deferReady()` after mounting cannot retract the compatibility readiness. Make the decision before the initial load returns. `ready()` and `error()` may be called later, and an error after first usable content still reaches the host through the same public contract.
