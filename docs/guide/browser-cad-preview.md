---
description: "Preview DWG, DXF and DWF drawings in the browser without CAD software or plugins. Integration code, self-hosting WASM assets, the AGPL licence note and the limits of drawing preview."
---

# Preview DWG and DXF drawings in the browser

**Short answer:** install `@file-viewer/preset-engineering`, or `@file-viewer/renderer-cad` on its own, and pass a `.dwg` or `.dxf` file to the viewer. DWG is parsed in a Worker with WebAssembly in the browser.

Supported: `dwg`, `dxf`, `dwf`, `dwfx`, `xps`. DWG uses Worker plus LibreDWG WASM, DXF a JavaScript parser, and DWF / DWFx / XPS the native `dwf-viewer` renderer.

```ts
import { cadRenderer } from '@file-viewer/renderer-cad'

export const viewerOptions = {
  rendererMode: 'replace',
  renderers: cadRenderer,
  theme: 'light'
}
```

```vue
<file-viewer url="/files/floor-plan.dwg" :options="viewerOptions" />
```

## Offline deployment

Serve `wasm/cad/libredwg-web.js`, `libredwg-web.wasm`, `dwfv-render.wasm` and `dwg-worker.js` from your own static directory, make sure `.wasm` is not rewritten to HTML, and override paths with `options.cad.wasmPath`, `options.cad.workerUrl` and `options.cad.dwfWasmUrl` if needed.

## Licence note

File Viewer's own source is Apache-2.0, but the DWG / DWF / DWFx runtimes (`@flyfish-dev/cad-viewer`, `dwf-viewer`) are AGPL-3.0-only. Review the licence before using or distributing CAD capability in a commercial product.

## Limits

This is a read-only preview for quick review, not CAD software. Fonts, linetypes and external references can differ from desktop CAD. See [Format Fidelity](/guide/format-fidelity).
