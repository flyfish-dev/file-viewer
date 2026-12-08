---
description: "Preview docx, xlsx, pptx, pdf and ofd in the browser without plugins or a conversion backend. Renderer routes per format, integration code, offline deployment and known limits."
---

# Preview docx, xlsx, pptx and pdf in the browser (no plugins, no backend)

**Short answer:** install a framework component and `@file-viewer/preset-office`, then pass a file `url` or `File`. Word, Excel, PowerPoint, PDF and OFD render in the browser. Files are not sent to a conversion service and users install nothing.

| File | Extensions | Rendering route |
| --- | --- | --- |
| Word | `docx`, `docm`, `dotx`, `dotm` | `@file-viewer/renderer-word` with the `@file-viewer/docx` engine and Worker parsing |
| Word 97-2003 | `doc`, `dot` | `@file-viewer/renderer-word` with `@file-viewer/doc` |
| Excel | `xlsx`, `xltx`, plus `xls`, `xlsm`, `xlsb`, `csv`, `tsv`, `ods` | `@file-viewer/renderer-spreadsheet`, virtual scrolling |
| PowerPoint | `pptx` and other OpenXML formats | `@file-viewer/renderer-presentation` with `@file-viewer/pptx` |
| PowerPoint 97-2003 | `ppt` | Separate `@file-viewer/ppt` engine |
| PDF | `pdf` | Browser PDF rendering with zoom, navigation and print |
| OFD | `ofd` | `@file-viewer/renderer-ofd` |

## Minimal code (Vue 3)

```bash
pnpm add @file-viewer/vue3 @file-viewer/preset-office
```

```vue
<script setup lang="ts">
import officePreset from '@file-viewer/preset-office'

const options = { preset: officePreset, rendererMode: 'replace', theme: 'light' }
</script>

<template>
  <div style="height: 100vh">
    <file-viewer url="/files/report.docx" :options="options" />
  </div>
</template>
```

## DOCX engine only

```ts
import { renderAsync } from '@file-viewer/docx'

await renderAsync(fileOrArrayBuffer, container, null, {
  useWorker: true,
  workerUrl: new URL('@file-viewer/docx/worker', import.meta.url).toString(),
  awaitLayout: true
})
```

## Offline

Runtime assets are self-hostable. In Vite enable `copyAssets: true` in `@file-viewer/vite-plugin`; elsewhere run `npx --no-install file-viewer-copy-assets ./public/file-viewer`. See [Distribution](/guide/distribution).

## Limits

- Read-only preview.
- Pixel-identical rendering of complex Office files is not promised; see [Comparison](/guide/compare) and [Format Fidelity](/guide/format-fidelity).
- The file URL must be reachable by the browser with proper CORS headers. For authenticated files, fetch a `Blob` and pass it with a file name.
