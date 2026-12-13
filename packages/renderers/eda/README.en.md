# @file-viewer/renderer-eda

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/eda/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/eda/README.zh-CN.md)

Preview PCB layers, drill files and toolpaths, or inspect OrCAD, Allegro, GDSII and OASIS files. Parsers load on demand.

## Open a file or a zipped board

Pass the user's selected `File` as `file`. For ZIP files install the archive renderer and host its Worker and WASM alongside your app. The engineering preset includes both renderers.

```ts
import { createViewer } from '@file-viewer/core'
import { archiveRenderer } from '@file-viewer/renderer-archive'
import { edaRenderer } from '@file-viewer/renderer-eda'

const viewer = createViewer(document.querySelector('#viewer')!, {
  options: {
    rendererMode: 'replace',
    renderers: [archiveRenderer, edaRenderer],
  },
})
await viewer.load({ file })
```

- Open Gerber or Excellon/XNC files individually. In a ZIP, choose a layer and select **Top** or **Bottom** to read the other layers in that directory. Keep different boards in separate directories. For loose files, pass `relatedFiles: otherFiles` beside `options` to supply the other `File` objects. Layers share millimetre coordinates. The bottom view is mirrored.
- Register any custom renderer on the parent viewer before loading the ZIP. For an extension already owned by a built-in renderer, set `selectionOnly: true` on your definition and use `options.selectRenderer` to choose it by `source.extension` and `parent?.rendererId`.
- To route an entire board ZIP to your own plugin, call `listFileViewerZipEntries(source, { signal })` from `@file-viewer/core` in an async `selectRenderer`. Return your installed definition ID or `undefined` to keep the archive preview.
- The viewer limits each layer to 16 MiB and a board to 64 layers and 32 MiB combined. Archive limits also apply. Very complex drawings stop at the preview budget. Empty layers are labelled.
- Inspect linear and circular G-code moves, inch and metric units, relative and absolute positions, and tool changes. Switch between plan and isometric views and toggle travel moves. For visual review only. Homing uses an estimated origin. Controller macros, compensation and machining cycles are outside the preview.

## Scope

- `gds` reads standard GDSII records and extracts libraries, structures, boundaries, paths, text, references, and coordinate bounds. Small layouts render as SVG; larger element sets automatically use WebGL typed-array batches from `@file-viewer/eda-layout` and a canvas renderer.
- `oas` / `oasis` readable text layout fixtures render as SVG; real SEMI binary OASIS files provide safe binary indexing, readable strings, structure candidates, and diagnostics rather than claiming full geometry rendering.
- `olb` / `dra` use `cfb` to inspect common compound document containers and expose stream trees, entity candidates, properties, strings, and diagnostics.
- Use `parseEdaFile()` for structure inspection of IC layouts and libraries. Use `edaRenderer` for PCB layers and toolpaths.

## Migration Notes

`@file-viewer/core` no longer bundles the EDA renderer and no longer installs `cfb` by default. Install this package explicitly, or use `@file-viewer/preset-all`, when you need OLB, DRA, GDSII, or OASIS previews. The low-level `parseEdaFile()` API is exported from this package for business-side structure indexing, diagnostics, or future custom WASM engine integration.

## Offline Deployment

The current EDA renderer does not require extra Worker or WASM assets. Larger GDSII layouts use the browser's native WebGL canvas without public CDN dependencies. It only loads `cfb`, `@file-viewer/eda-layout`, `@file-viewer/eda-orcad`, and this UI package when OLB, DRA, GDSII, or OASIS formats are selected.
