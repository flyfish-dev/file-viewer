---
description: "How to embed file preview in your own web system without a conversion backend: Vue 3, React and vanilla JS in three steps. Preview Word, Excel, PowerPoint and PDF in the browser, offline-ready."
---

# Embed file preview in your own system (browser-only, no backend)

**Short answer:** install one component package and one preset, give the container a fixed height, and pass a file `url` or a `File`. Parsing and rendering happen in the browser. No conversion service and no browser plugin are required.

## Three steps

1. **Pick the component package** for your framework: `@file-viewer/vue3`, `@file-viewer/react`, or `@file-viewer/web` (Web Component).
2. **Pick the format capability:** `@file-viewer/preset-office` for Word, Excel, PowerPoint, PDF and OFD; `@file-viewer/preset-lite` for text, images and media; `@file-viewer/preset-engineering` for drawings and archives.
3. **Pass the file:** a `url`, or a `File` / `Blob` together with its file name, inside a container with an explicit height.

## Vue 3

```bash
pnpm add @file-viewer/vue3 @file-viewer/preset-office
```

```ts
import { createApp } from 'vue'
import App from './App.vue'
import FileViewer from '@file-viewer/vue3'

createApp(App).use(FileViewer).mount('#app')
```

```vue
<script setup lang="ts">
import officePreset from '@file-viewer/preset-office'

const options = { preset: officePreset, rendererMode: 'replace', theme: 'light' }
</script>

<template>
  <div style="height: 100vh">
    <file-viewer url="/files/demo.docx" :options="options" />
  </div>
</template>
```

## React

```bash
npm install @file-viewer/react @file-viewer/preset-office
```

```tsx
import FileViewer from '@file-viewer/react'
import officePreset from '@file-viewer/preset-office'

export function Preview() {
  return (
    <div style={{ height: '100vh' }}>
      <FileViewer
        url="/files/demo.docx"
        options={{ preset: officePreset, rendererMode: 'replace', theme: 'light' }}
      />
    </div>
  )
}
```

## Vanilla JS / Web Component

```html
<flyfish-file-viewer
  id="viewer"
  src="/files/demo.pdf"
  filename="demo.pdf"
  style="display:block;height:720px"
></flyfish-file-viewer>
```

```ts
import { defineFileViewerElement } from '@file-viewer/web'
import officePreset from '@file-viewer/preset-office'

defineFileViewerElement()
const viewer = document.getElementById('viewer') as HTMLElement & { options: unknown }
viewer.options = { preset: officePreset, rendererMode: 'replace' }
```

## Files that need authentication

Fetch the file in your own code with the user's session, then pass the `Blob` together with a file name, because the extension selects the renderer:

```ts
const blob = await fetch('/api/files/contract', { credentials: 'include' }).then(res => res.blob())
const viewer = document.querySelector('flyfish-file-viewer')
viewer.file = blob
viewer.name = 'contract.pdf'
```

## Limits

File Viewer is a read-only viewer, not an editor. Complex Office documents are not promised to match the native application pixel for pixel. See [Format Fidelity](/guide/format-fidelity) and [Comparison](/guide/compare), and test with your own sanitized files in the [live demo](https://demo.file-viewer.app).

## Related

- [Preview docx, xlsx, pptx and pdf in the browser](/guide/browser-office-preview)
- [kkFileView alternative and how to choose](/guide/kkfileview-alternative)
- [OA / ERP attachment preview](/guide/oa-erp-attachment-preview)
