# Vue 3 Integration

<div class="doc-kicker">Native Vue Component</div>

<p class="doc-lead">
  <code>@file-viewer/vue3</code> provides a Vue-native component and plugin while keeping renderer engines lazy and framework-neutral underneath.
</p>

## Install

```bash
npm install @file-viewer/vue3 @file-viewer/preset-office
```

Switch `@file-viewer/preset-office` to `@file-viewer/preset-all` when you want the complete official demo capability in one install.

```bash
npm install @file-viewer/vue3 @file-viewer/preset-all
```

Use the full package when you want one package to enable the complete matrix by default:

```bash
npm install @file-viewer/vue3-full
```

```ts
import { createApp } from 'vue'
import App from './App.vue'
import FileViewer from '@file-viewer/vue3-full'

createApp(App).use(FileViewer).mount('#app')
```

```vue
<file-viewer
  url="/files/demo.pdf"
  :options="{ theme: 'light', toolbar: { position: 'bottom-right' } }"
/>
```

## Dialogs And Component Teardown

The Vue 3 component can be mounted inside Element Plus dialogs, drawers, route tabs, and `v-if` blocks. When a dialog should release the active document after closing, let the host actually unmount the component. For Element Plus, use `destroy-on-close`:

```vue
<script setup lang="ts">
import { ref } from 'vue'
import officePreset from '@file-viewer/preset-office'

const visible = ref(false)
const url = ref('/files/contract.pdf')
const options = {
  preset: officePreset,
  rendererMode: 'replace',
  theme: 'light',
  toolbar: { position: 'bottom-right' }
}
</script>

<template>
  <el-dialog v-model="visible" destroy-on-close width="80vw">
    <div class="dialog-viewer-shell">
      <file-viewer
        :url="url"
        :options="options"
        @unload-complete="event => console.log(event.reason)"
      />
    </div>
  </el-dialog>
</template>

<style scoped>
.dialog-viewer-shell {
  height: 70vh;
  min-height: 0;
}
</style>
```

On Vue unmount, the component automatically cancels active loading, destroys the current renderer session, clears the rendered DOM, stops zoom and view-state observers, and emits `unload-complete` with `reason: "component-unmount"`. Host code does not need to clear the inner container manually.

If the dialog only hides the component, for example with `v-show` or without `destroy-on-close`, the viewer instance stays alive and keeps the current document. That is useful when the product wants to preserve reading position. For explicit teardown while keeping the surrounding component alive, call `viewerRef.value?.destroy()` and recreate the viewer component when previewing again.

## Universal Renderer Assembly

The Vue package stays lightweight. Concrete PDF, Office, CAD, Typst, archive, and engineering capabilities are injected through presets or renderer packages. This path works in Vite, Webpack, Rspack, Rollup, Umi, and internal component libraries:

```ts
import officePreset from '@file-viewer/preset-office'

const viewerOptions = {
  preset: officePreset,
  rendererMode: 'replace',
  theme: 'light',
  styleIsolation: 'shadow',
  toolbar: { position: 'bottom-right' }
}
```

Vue 3 uses Shadow DOM by default so uncontrolled global CSS, low-code resets, and micro-frontend styles cannot break the viewer. Use `styleIsolation:'none'` only for legacy deep class overrides. See [Style Isolation And Customization](/guide/style-isolation) for CSS tokens and `::part()` customization.

## Register Globally

```ts
import { createApp } from 'vue'
import App from './App.vue'
import FileViewer from '@file-viewer/vue3'

createApp(App).use(FileViewer).mount('#app')
```

```vue
<template>
  <div class="preview-shell">
    <file-viewer
      url="/files/report.docx"
      :options="viewerOptions"
      @viewer-event="onViewerEvent"
    />
  </div>
</template>

<script setup lang="ts">
import officePreset from '@file-viewer/preset-office'

const viewerOptions = {
  preset: officePreset,
  rendererMode: 'replace',
  theme: 'light',
  toolbar: { position: 'bottom-right' },
  search: { enabled: true },
  archive: { cache: true }
}

function onViewerEvent(event) {
  console.log(event.type)
}
</script>

<style scoped>
.preview-shell {
  height: 100vh;
}
</style>
```

## Local Registration

```vue
<script setup lang="ts">
import { FileViewer } from '@file-viewer/vue3'
</script>
```

## Vite Zero-Config Setup

Vite projects can add the plugin to assemble renderer imports and copy Worker/WASM assets automatically. Installing the npm package alone does not make Vite run it; register the plugin once in `vite.config.ts`. The plugin discovers installed preset packages, so application code can omit the manual preset import:

```bash
npm install -D @file-viewer/vite-plugin
```

```ts
import { defineConfig } from 'vite'
import { fileViewerRenderers } from '@file-viewer/vite-plugin'

export default defineConfig({
  plugins: [
    fileViewerRenderers({
      copyAssets: true
      // Installed @file-viewer/preset-* packages are discovered automatically.
    })
  ]
})
```

When `@file-viewer/vue3-full` is installed, this same configuration recognizes it and publishes the complete matching asset payload in dev and build. The Full package already includes `preset-all`; application code must not install or pass another preset. Vue CLI, Webpack, Rspack, Rollup, and other non-Vite projects run the included same-version CLI instead:

```bash
npx --no-install file-viewer-copy-assets ./public/file-viewer
```

Use `preset:'auto'` or `autoPresets:true` when `scan:true` is also enabled, so installed presets stay auto-activated while source hints add extra formats.

## PDF and DOCX in a uni-app Android app

Open an HTTPS preview page in the app’s [`<web-view>`](https://uniapp.dcloud.net.cn/component/web-view.html). Mount the Vue component in this H5 page. The app logic layer lacks the DOM it needs, and `uni.openDocument` gives the host no access to the external reader’s scroll events.

```vue
<template>
  <!-- #ifdef APP-PLUS -->
  <web-view src="https://example.org/preview/" />
  <!-- #endif -->
</template>
```

Replace the URL with your preview page. If both targets share a project, guard the component, CSS and `virtual:file-viewer-renderers` imports with `#ifdef H5` too. Enabling the plugin only on H5 leaves the virtual module unresolved in App builds. Version 3.1.2 lacks `render-status`. Upgrade the packages together before using the example below.

For just these two formats, install `@file-viewer/vue3`, `@file-viewer/renderer-pdf` and `@file-viewer/renderer-word` in the H5 project. Register `fileViewerRenderers({ formats: ['pdf', 'docx'], copyAssets: true })` in Vite, deploy the Worker and WASM assets with the page, and serve files from the same origin or enable CORS.

This example uses the [render status](/guide/render-status) API in 3.4.0 or later. Mount this component with `:key="resourceId"` so each resource has its own state. It listens to the viewer’s scroll container and emits `reached-end` once after the reader scrolls to the bottom.

```vue
<script setup>
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { FileViewer } from '@file-viewer/vue3'
import '@file-viewer/vue3/dist/file-viewer3.css'

const props = defineProps(['url', 'filename'])
const emit = defineEmits(['reached-end'])
const viewer = ref()
let owner, el, timer, armed = false, sent = false

function arm() { armed = true }
function atEnd() {
  return el?.isConnected && el.scrollTop > 0 &&
    el.scrollHeight - el.clientHeight - el.scrollTop <= 2
}
function check() {
  clearTimeout(timer)
  if (!armed || sent || !atEnd()) return
  timer = setTimeout(() => {
    if (sent || !atEnd()) return
    sent = true
    emit('reached-end')
  }, 180)
}
function detach() {
  clearTimeout(timer)
  el?.removeEventListener('scroll', check)
  el = owner = undefined
  armed = false
}
async function status(s) {
  if (s.scope !== 'document') return
  detach()
  if (s.state !== 'ready' || sent) return
  owner = s.loadId
  await nextTick()
  if (owner !== s.loadId) return
  el = viewer.value?.getScrollContainer()
  el?.addEventListener('scroll', check, { passive: true })
}
onBeforeUnmount(detach)
</script>

<template>
  <main style="height:100vh;overflow:hidden"
    @touchstart.passive="arm" @wheel.passive="arm" @keydown="arm">
    <FileViewer ref="viewer" :url="props.url" :filename="props.filename"
      @render-status="status" />
  </main>
</template>
```

Reaching the bottom only records a scroll position. Offer a confirmation button for short documents. For immediate progress updates, submit the resource ID from H5 to your backend and deduplicate by user and resource. If you use DCloud’s locally hosted SDK, wait for `UniAppJSBridgeReady` before calling `uni.postMessage({ data: { type: 'reached-end', resourceId } })`. The [`@message`](https://uniapp.dcloud.net.cn/component/web-view.html) event in a regular app page can be delayed until navigation or teardown. Read the batch from `event.detail.data`.

## Compatibility Names

Historical packages remain synchronized:

- `@flyfish-group/file-viewer3`
- `file-viewer3`

New Vue 3 projects should use `@file-viewer/vue3`.

## Next steps

- Need higher Office fidelity? Explore the [Commercial Edition and its self-developed Office engine](https://office.flyfish.dev/en-US/?from=docs-quickstart)
