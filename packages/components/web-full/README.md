# @file-viewer/web-full

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web-full/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web-full/README.zh-CN.md)

Browser-side file preview for Vanilla JS / Pure Web, with the Full renderer preset already included. Process files locally and self-host the runtime assets; no server-side conversion is required. New specialist formats are opt-in: see the [format matrix](https://doc.file-viewer.app/guide/formats) before choosing a package.

<!-- FILE_VIEWER_PACKAGE_HEADER -->
<p>
  <a href="https://www.npmjs.com/package/@file-viewer/web-full"><img src="https://img.shields.io/npm/v/@file-viewer%2Fweb-full?logo=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@file-viewer/web-full"><img src="https://img.shields.io/npm/dm/@file-viewer%2Fweb-full?logo=npm" alt="npm downloads"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/stargazers"><img src="https://img.shields.io/github/stars/flyfish-dev/file-viewer?style=flat&logo=github" alt="GitHub stars"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
</p>

<p>
  <a href="https://github.com/flyfish-dev/file-viewer">GitHub</a> · <a href="https://doc.file-viewer.app/">Docs</a> · <a href="https://demo.file-viewer.app/">Live demo</a> · <a href="https://doc.file-viewer.app/guide/formats">Format matrix</a> · <a href="https://github.com/flyfish-dev/file-viewer/issues">Issues</a> · <a href="https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web-full/README.zh-CN.md">简体中文</a>
</p>

<p>
  <a href="https://demo.file-viewer.app/"><img src="https://raw.githubusercontent.com/flyfish-dev/file-viewer/main/docs/public/_media/file-viewer-demo-v3-en.webp" width="760" alt="File Viewer live demo: Word, Excel, PowerPoint, 3D model, CAD drawing and binary inspector"></a>
</p>

> ⭐ If File Viewer helps you, please [star the repo on GitHub](https://github.com/flyfish-dev/file-viewer).

```bash
npm install @file-viewer/web-full
```

For a bundled application, copy the runtime assets to the static public directory:

```bash
npx --no-install file-viewer-copy-assets ./public/file-viewer
```

```ts
import { mountViewer } from '@file-viewer/web-full'

const viewer = mountViewer(document.getElementById('viewer')!, { url: '/files/report.pdf' })
```

Give the host element a height, for example `<div id="viewer" style="height:720px"></div>`. When deploying the complete `dist/` as a no-build distribution, keep its renderer chunks and assets together instead of copying only the entry script. See the [deployment guide](https://doc.file-viewer.app/guide/quickstart-web).

## RequireJS

From 3.0.3, load `dist/flyfish-file-viewer-web-full.amd.js` as an AMD module.
No shim or host `define` override is needed. After installing from npm, run
`npx --no-install file-viewer-copy-assets ./public/file-viewer`, then copy the
`dist/` entries and `renderers/` into the same directory. The copier includes
CAD, Draw.io and design resources from the exact-version `@file-viewer/assets-cad`,
`@file-viewer/assets-drawing` and `@file-viewer/assets-design` dependencies, keeping
the main npm archive below the CDN size limit. The complete GitHub offline
distribution retains all assets.

Keep the entire `renderers/` folder next to the entry script and deploy both from the same version. PPTX previews skip the player. A slide show with effects loads `pptx-show.js`, and animated models or model Morph transitions load `pptx-model.js` on demand.

The first `.mmd` file, `.mermaid` file or Mermaid code block in Markdown loads `renderers/mermaid.js`. Other diagrams on the same page reuse that engine.

Plain text skips the highlighter. Source previews load just the grammar groups they use. Side-by-side comparison loads when you open a `.patch` file. The Git inflater loads only for `.bundle` or `.bdl` files.

When loading the IIFE/AMD through jsDelivr or unpkg, CAD and Draw.io use
asset packs at the built package version on the selected CDN. Self-hosted
deployments use local resources; explicit URLs and `setDefaultFullAssetBaseUrl()`
can override the default location.

```js
require.config({ paths: { viewer: '/file-viewer/flyfish-file-viewer-web-full.amd' } })
require(['viewer'], viewer => {
  viewer.mountViewer(document.getElementById('viewer'), { url: '/files/report.pdf' })
})
```

[Full integration example](https://doc.file-viewer.app/guide/quickstart-web#requirejs-amd).

<!-- FILE_VIEWER_GENERATED:START -->

## Full Package Quick Start

This package includes `@file-viewer/preset-all`. Copy the version-matched assets from the installed package and serve them at `<deployment-base>/file-viewer/`. The root deployment uses `/file-viewer/`.

```bash
npx --no-install file-viewer-copy-assets ./public/file-viewer
```

Use `<div id="viewer" style="height:70vh"></div>`. Listen with `onEvent` and `onStateChange`. Call `viewer.destroy()` before removing the host. The `<flyfish-file-viewer>` element also emits `viewer-ready`, `viewer-event`, `viewer-state-change` and `viewer-error`.

```ts
import { mountViewer } from '@file-viewer/web-full'

const host = document.getElementById('viewer')!
const viewer = mountViewer(host, {
  url: '/files/report.docx',
  options: { search: true }
})
```

If assets live elsewhere, import `setDefaultFullAssetBaseUrl` from this package and call `setDefaultFullAssetBaseUrl("/static/file-viewer/")` before mounting. Use `resetDefaultFullAssetBaseUrl()` to restore the default.

## Workers, WASM, And Private Deployment

For Vite, install `@file-viewer/vite-plugin` and add this plugin to your config to copy installed assets during the build. Other bundlers can use the copy command above.

```ts
import { fileViewerRenderers } from '@file-viewer/vite-plugin'

export default { plugins: [fileViewerRenderers({ copyAssets: true })] }
```

The Full profile stays compatible with earlier releases. Add formats such as DICOM explicitly with `npx file-viewer-cli add dcm --write` followed by `npx file-viewer-cli install --yes`. Deploy the new assets with the generated configuration.

Serve workers, WASM and fonts from your own host. Keep their URLs and versions aligned with the viewer. Check the HTTP status, script MIME types and `application/wasm` on the deployed site. An HTML fallback page will break a worker.

The IIFE resolves explicit relative paths such as `./file-viewer/` against `document.baseURI`. A `<base href>` changes the result. Verify the final URL of each renderer script when serving from a subdirectory.

## Shared Options And Events

Use `url` for a remote file or `file` for a named local `File`. For an imperative mount with `ViewerMountOptions`, pair `buffer` with `name` or `filename`. Supply `type` and `size` if known. Set preview options inside `options` (`FileViewerOptions`).

- `theme` accepts `light`, `dark` or `system`. Set `locale` to one of `zh-CN`, `en-US`, `ja-JP`, `zh-TW`, `zh-HK`, `de-DE`, `ru-RU`. Customize translations with `i18n` or `messages`.
- Use `watermark` for text or images. Set `search` for matching, highlighting and result limits. The `ai` options limit how much text to collect.
- Keep format-specific options under `pdf`, `docx`, `spreadsheet`, `presentation`, `iwork`, `hangul`, `wordPerfect`, `archive`, `cad`, `typst` or `data`.
- Choose a renderer per file with [`rendererId` or `selectRenderer`](https://doc.file-viewer.app/guide/renderer-selection). Use [`onRenderStatus`](https://doc.file-viewer.app/guide/render-status) to observe asynchronous readiness and errors.

## Style Isolation And Theme Customization

[`styleIsolation`](https://doc.file-viewer.app/guide/style-isolation) defaults to `auto`. With Shadow DOM, put CSS variables on the shadow host and target exposed parts with `::part`. Use `shadow` to request isolation, `scoped` for scoped styles, or `none` to inherit page styles.

For the custom element, use the tag as the selector.

```css
flyfish-file-viewer { --file-viewer-button-color: #154b83; --file-viewer-button-radius: 6px; }
flyfish-file-viewer::part(toolbar) { gap: 6px; }
```

## Toolbar Customization

Use `toolbar: false` to supply your own controls. For the built-in toolbar, configure `position`, `order`, `search`, `zoom`, `download`, `print`, `exportHtml` and `theme`. Enable actions according to `getOperationAvailability()`. A renderer may still be loading or may lack that operation.

## Lifecycle And Operation Events

Track `load-start`, `load-complete`, `unload-start` and `unload-complete` through component events or `hooks` (`onLoadStart`, `onLoadComplete`, `onUnloadStart`, `onUnloadComplete`). Check actions with `beforeOperation`, `beforeDownload`, `beforePrint` and `beforeExportHtml`. Listen for `operation-before`, `operation-cancel` and `operation-availability-change`.

Update your controls on `search-change`, `location-change`, `zoom-change`, `theme-change` and `view-state-change`. Use `getViewState()` and `applyViewState(state)` to save and restore a reading position for the same document.

## Public Operation API

Call methods through the component ref or the controller returned by the mount API.

| Task | Methods |
| --- | --- |
| Controller | `load`, `update`, `reload`, `destroy` |
| File | `downloadOriginalFile()`, `printRenderedHtml(options?)`, `printWithMask(options?)`, `exportRenderedHtml()` |
| Scale | `fitToView()`, `zoomIn()`, `zoomOut()`, `resetZoom()`, `getZoomState()` |
| Search | `searchDocument(query)`, `nextSearchResult()`, `previousSearchResult()`, `clearDocumentSearch()`, `getSearchState()` |
| Navigate | `collectDocumentAnchors()`, `scrollToAnchor(anchor)`, `scrollToLine(line)`, `getDocumentTextChunks()` |

## Quality Gates

Test a real file on your deployment. Check that lazy-loaded renderers and workers work offline, then switch files and verify search, zoom and print for the supported formats.

[API guide](https://doc.file-viewer.app/guide/usage) · [Renderer setup](https://doc.file-viewer.app/guide/on-demand-renderers) · [Deployment](https://doc.file-viewer.app/guide/distribution) · [Demo](https://demo.file-viewer.app/)

File Viewer code is licensed under Apache-2.0. Retain the third-party licenses and notices for the assets you deploy.

## Format Support Matrix

256 file extensions across 33 preview pipelines. 256 stable extensions and 0 experimental. This table covers the Full defaults. The full catalog lists 308 file extensions and 47 preview pipelines.

| Preview pipeline | Category | Extensions | Level / status | Capabilities | Loading |
| --- | --- | --- | --- | --- | --- |
| Word OpenXML | office | `.docx`, `.docm`, `.dotx`, `.dotm` | high-fidelity / stable | download, print(adapter), HTML export(adapter), zoom(provider), search | lazy async |
| Word Binary | office | `.doc`, `.dot` | structured / stable | download, print(adapter), HTML export(adapter), zoom(provider), search | lazy async |
| PowerPoint 97–2003 | office | `.ppt`, `.pot` | structured / stable | download, print(adapter), HTML export(adapter), zoom(provider) | lazy async |
| PowerPoint OpenXML | office | `.pptx`, `.pptm`, `.potx`, `.potm`, `.ppsx`, `.ppsm` | high-fidelity / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Open Document | office | `.rtf`, `.odt`, `.odp` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Spreadsheet | office | `.xlsx`, `.xltx`, `.xlsm`, `.xlsb`, `.xls`, `.xlt`, `.xla`, `.xlam`, `.xltm`, `.csv`, `.tsv`, `.ods`, `.fods` | structured / stable | download, zoom(provider), search | lazy async |
| Apple Pages | office | `.pages` | high-fidelity / stable | download, print(adapter), HTML export(adapter), zoom(provider), search | lazy async |
| Apple Numbers | office | `.numbers` | high-fidelity / stable | download, print(adapter), HTML export(adapter), zoom(provider), search | lazy async |
| Apple Keynote | office | `.key` | high-fidelity / stable | download, print(adapter), HTML export(adapter), zoom(provider), search | lazy async |
| WordPerfect | office | `.wpd`, `.wp`, `.wp5`, `.wp6` | structured / stable | download, print(adapter), HTML export(adapter), zoom(provider), search | lazy async |
| dBASE Table | office | `.dbf` | structured / stable | download, zoom(provider), search | lazy async |
| PDF | document | `.pdf` | high-fidelity / stable | download, print(adapter), HTML export(adapter), zoom(provider), search(provider) | lazy async |
| OFD | document | `.ofd` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Hancom Hangul | office | `.hwp`, `.hwpx` | structured / stable | download, print(adapter), HTML export(adapter), zoom(provider), search | lazy async |
| Typst | document | `.typ`, `.typst` | high-fidelity / stable | download, print(adapter), HTML export(adapter), zoom(provider), search | lazy async |
| Archive | archive | `.zip`, `.zipx`, `.7z`, `.rar`, `.tar`, `.gz`, `.gzip`, `.tgz`, `.bz2`, `.bzip2`, `.tbz`, `.tbz2`, `.xz`, `.txz`, `.lzma`, `.zst`, `.tzst`, `.cab`, `.ar`, `.cpio`, `.iso`, `.xar`, `.lha`, `.lzh`, `.jar`, `.war`, `.ear`, `.apk`, `.cbz`, `.cbr` | structured / stable | download, search | lazy async |
| Compiled HTML Help | ebook | `.chm` | structured / stable | download, print(adapter), HTML export(adapter), search | lazy async |
| Email | email | `.eml`, `.msg`, `.mbox` | structured / stable | download, HTML export, search | lazy async |
| EDA | eda | `.olb`, `.dra`, `.gds`, `.oas`, `.oasis`, `.gbr`, `.ger`, `.gerber`, `.gtl`, `.gbl`, `.gts`, `.gbs`, `.gto`, `.gbo`, `.gtp`, `.gbp`, `.gm1`, `.gml`, `.gko`, `.gta`, `.gba`, `.gdl`, `.gdd`, `.drl`, `.xln`, `.exc`, `.ncd`, `.xnc`, `.excellon`, `.gcode`, `.nc`, `.ngc`, `.tap`, `.cnc`, `.gco`, `.ncl` | structured / stable | download, print, HTML export, search | lazy async |
| CAD | cad | `.dxf`, `.dwg`, `.dwf`, `.dwfx`, `.xps` | high-fidelity / stable | download, print, HTML export, zoom(provider) | lazy async |
| 3D Model | model | `.glb`, `.gltf`, `.obj`, `.stl`, `.ply`, `.fbx`, `.dae`, `.3ds`, `.3mf`, `.amf`, `.usd`, `.usda`, `.usdc`, `.usdz`, `.kmz`, `.step`, `.stp`, `.iges`, `.igs`, `.ifc`, `.3dm`, `.brep`, `.pcd`, `.wrl`, `.vrml`, `.xyz`, `.vtk`, `.vtp` | structured / stable | download, zoom(provider) | lazy async |
| Geospatial | geo | `.geojson`, `.kml`, `.gpx`, `.shp` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Drawing | drawing | `.excalidraw`, `.drawio`, `.dio`, `.mermaid`, `.mmd`, `.plantuml`, `.puml` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Mind Map | mindmap | `.xmind` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| EPUB | ebook | `.epub` | high-fidelity / stable | download, HTML export, search(provider) | lazy async |
| FictionBook | ebook | `.fb2` | structured / stable | download, print, HTML export, search | lazy async |
| UMD | ebook | `.umd` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Image | image | `.gif`, `.jpg`, `.jpeg`, `.bmp`, `.tiff`, `.tif`, `.png`, `.svg`, `.webp`, `.avif`, `.ico`, `.heic`, `.heif`, `.jxl` | high-fidelity / stable | download, print, HTML export, zoom(provider) | lazy async |
| Markdown | markdown | `.md`, `.markdown` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Code and Text | code | `.txt`, `.lrc`, `.json`, `.js`, `.mjs`, `.cjs`, `.css`, `.java`, `.py`, `.html`, `.htm`, `.jsx`, `.ts`, `.tsx`, `.xml`, `.log`, `.vue`, `.yaml`, `.yml`, `.ini`, `.cfg`, `.config`, `.sh`, `.bash`, `.sql`, `.go`, `.rs`, `.php`, `.c`, `.cpp`, `.cc`, `.h`, `.hpp`, `.cs`, `.diff`, `.patch`, `.bundle`, `.bdl`, `.jsonc`, `.json5`, `.ipynb`, `.toml`, `.proto`, `.hcl`, `.tex`, `.gv`, `.http`, `.react`, `.rb`, `.swift`, `.kt` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Video | media | `.mp4`, `.webm`, `.m3u8` | high-fidelity / stable | download | lazy async |
| Audio | media | `.mp3`, `.mpeg`, `.wav`, `.ogg`, `.oga`, `.opus`, `.m4a`, `.aac`, `.flac`, `.weba`, `.midi`, `.mid` | high-fidelity / stable | download | lazy async |
| Data Asset | asset | `.ttf`, `.otf`, `.woff`, `.woff2`, `.psd`, `.ai`, `.eps`, `.sqlite`, `.wasm`, `.parquet`, `.avro`, `.webarchive` | structured / stable | download, HTML export, search | lazy async |

## Ecosystem Matrix

All components share `@file-viewer/core`. Choose the package for your framework and version.

| Framework | Standard npm package | Entrypoints | GitHub | Gitee | Historical aliases |
| --- | --- | --- | --- | --- | --- |
| Vanilla JS / Pure Web | `@file-viewer/web` | ESM, type declarations, script tag IIFE, RequireJS AMD | [file-viewer-web](https://github.com/flyfish-dev/file-viewer-web) | [file-viewer-web](https://gitee.com/flyfish-dev/file-viewer-web) | `@flyfish-group/file-viewer-web` |
| Vanilla JS / Pure Web Full | `@file-viewer/web-full` | ESM, type declarations, script tag IIFE, RequireJS AMD | [file-viewer-web-full](https://github.com/flyfish-dev/file-viewer-web-full) | [file-viewer-web-full](https://gitee.com/flyfish-dev/file-viewer-web-full) | none |
| Vue 3 | `@file-viewer/vue3` | ESM, type declarations | [file-viewer-vue3](https://github.com/flyfish-dev/file-viewer-vue3) | [file-viewer-vue3](https://gitee.com/flyfish-dev/file-viewer-vue3) | `@flyfish-group/file-viewer3`, `file-viewer3` |
| Vue 3 Full | `@file-viewer/vue3-full` | ESM, type declarations | [file-viewer-vue3-full](https://github.com/flyfish-dev/file-viewer-vue3-full) | [file-viewer-vue3-full](https://gitee.com/flyfish-dev/file-viewer-vue3-full) | none |
| Vue 2.7 | `@file-viewer/vue2.7` | ESM, type declarations | [file-viewer-vue2.7](https://github.com/flyfish-dev/file-viewer-vue2.7) | [file-viewer-vue2.7](https://gitee.com/flyfish-dev/file-viewer-vue2.7) | `@flyfish-group/file-viewer` |
| Vue 2.7 Full | `@file-viewer/vue2.7-full` | ESM, type declarations | [file-viewer-vue2.7-full](https://github.com/flyfish-dev/file-viewer-vue2.7-full) | [file-viewer-vue2.7-full](https://gitee.com/flyfish-dev/file-viewer-vue2.7-full) | none |
| Vue 2.6 | `@file-viewer/vue2.6` | ESM, type declarations | [file-viewer-vue2.6](https://github.com/flyfish-dev/file-viewer-vue2.6) | [file-viewer-vue2.6](https://gitee.com/flyfish-dev/file-viewer-vue2.6) | none |
| Vue 2.6 Full | `@file-viewer/vue2.6-full` | ESM, type declarations | [file-viewer-vue2.6-full](https://github.com/flyfish-dev/file-viewer-vue2.6-full) | [file-viewer-vue2.6-full](https://gitee.com/flyfish-dev/file-viewer-vue2.6-full) | none |
| React 18/19 | `@file-viewer/react` | ESM, type declarations | [file-viewer-react](https://github.com/flyfish-dev/file-viewer-react) | [file-viewer-react](https://gitee.com/flyfish-dev/file-viewer-react) | `@flyfish-group/file-viewer-react` |
| React 18/19 Full | `@file-viewer/react-full` | ESM, type declarations | [file-viewer-react-full](https://github.com/flyfish-dev/file-viewer-react-full) | [file-viewer-react-full](https://gitee.com/flyfish-dev/file-viewer-react-full) | none |
| React 16.8/17 | `@file-viewer/react-legacy` | ESM, type declarations | [file-viewer-react-legacy](https://github.com/flyfish-dev/file-viewer-react-legacy) | [file-viewer-react-legacy](https://gitee.com/flyfish-dev/file-viewer-react-legacy) | none |
| React 16.8/17 Full | `@file-viewer/react-legacy-full` | ESM, type declarations | [file-viewer-react-legacy-full](https://github.com/flyfish-dev/file-viewer-react-legacy-full) | [file-viewer-react-legacy-full](https://gitee.com/flyfish-dev/file-viewer-react-legacy-full) | none |
| jQuery | `@file-viewer/jquery` | ESM, type declarations | [file-viewer-jquery](https://github.com/flyfish-dev/file-viewer-jquery) | [file-viewer-jquery](https://gitee.com/flyfish-dev/file-viewer-jquery) | none |
| jQuery Full | `@file-viewer/jquery-full` | ESM, type declarations | [file-viewer-jquery-full](https://github.com/flyfish-dev/file-viewer-jquery-full) | [file-viewer-jquery-full](https://gitee.com/flyfish-dev/file-viewer-jquery-full) | none |
| Svelte | `@file-viewer/svelte` | Svelte component, ESM, type declarations | [file-viewer-svelte](https://github.com/flyfish-dev/file-viewer-svelte) | [file-viewer-svelte](https://gitee.com/flyfish-dev/file-viewer-svelte) | none |
| Svelte Full | `@file-viewer/svelte-full` | Svelte component, ESM, type declarations | [file-viewer-svelte-full](https://github.com/flyfish-dev/file-viewer-svelte-full) | [file-viewer-svelte-full](https://gitee.com/flyfish-dev/file-viewer-svelte-full) | none |

<!-- FILE_VIEWER_GENERATED:END -->

## Formats and related packages

File Viewer previews 306+ file extensions in the browser, covering Office, PDF/OFD, CAD, 3D, archives, email, images, media and code, without server-side conversion. See the [format matrix](https://doc.file-viewer.app/guide/formats) for the full list.

- Components: `@file-viewer/web`, `@file-viewer/vue3`, `@file-viewer/vue2.7`, `@file-viewer/vue2.6`, `@file-viewer/react`, `@file-viewer/react-legacy`, `@file-viewer/svelte`, `@file-viewer/jquery`, plus their `-full` packages
- Presets: `@file-viewer/preset-lite`, `@file-viewer/preset-office`, `@file-viewer/preset-engineering`, `@file-viewer/preset-all`
- Build: `@file-viewer/vite-plugin`, `file-viewer-copy-assets`

## License

This package is Apache-2.0. `*-full` packages include the DWG/DWF/DWFX runtime (`@flyfish-dev/cad-viewer`), which is **AGPL-3.0-only**; using CAD support requires complying with that license. See [LICENSE](https://github.com/flyfish-dev/file-viewer/blob/main/LICENSE).
