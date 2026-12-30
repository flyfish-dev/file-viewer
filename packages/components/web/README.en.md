# @file-viewer/web

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web/README.zh-CN.md)

Browser-side file preview for Vanilla JS / Pure Web. Use one component API for loading, search, zoom, page navigation, print and export where supported by the selected format. This is the lightweight package: add renderer presets for PDF, Office and other document formats.

<!-- FILE_VIEWER_PACKAGE_HEADER -->
<p>
  <a href="https://www.npmjs.com/package/@file-viewer/web"><img src="https://img.shields.io/npm/v/@file-viewer%2Fweb?logo=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@file-viewer/web"><img src="https://img.shields.io/npm/dm/@file-viewer%2Fweb?logo=npm" alt="npm downloads"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/stargazers"><img src="https://img.shields.io/github/stars/flyfish-dev/file-viewer?style=flat&logo=github" alt="GitHub stars"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
</p>

<p>
  <a href="https://github.com/flyfish-dev/file-viewer">GitHub</a> · <a href="https://doc.file-viewer.app/">Docs</a> · <a href="https://demo.file-viewer.app/">Live demo</a> · <a href="https://doc.file-viewer.app/guide/formats">Format matrix</a> · <a href="https://github.com/flyfish-dev/file-viewer/issues">Issues</a> · <a href="https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web/README.zh-CN.md">简体中文</a>
</p>

<p>
  <a href="https://demo.file-viewer.app/"><img src="https://raw.githubusercontent.com/flyfish-dev/file-viewer/main/docs/public/_media/file-viewer-demo-v3-en.webp" width="760" alt="File Viewer live demo: Word, Excel, PowerPoint, 3D model, CAD drawing and binary inspector"></a>
</p>

> ⭐ If File Viewer helps you, please [star the repo on GitHub](https://github.com/flyfish-dev/file-viewer).

## Quick start

Create an application with renderers and local assets configured:

```bash
npx file-viewer-cli@latest create my-viewer --framework web --profile standard
```

For an existing project, use `npx file-viewer-cli@latest add .`, or follow the [manual integration guide](https://doc.file-viewer.app/guide/on-demand-renderers). The component alone does not install document engines or deploy their Worker/WASM files.

## Manual integration

The examples below require the matching renderer preset and self-hosted assets. The CLI configures these for you; a bare component install is not a PDF or Office viewer.

```bash
npm install @file-viewer/web @file-viewer/preset-standard file-viewer-copy-assets
npx --no-install file-viewer-copy-assets ./public/file-viewer
```

```html
<div id="viewer" style="height:720px"></div>
```

```ts
import { mountViewer } from '@file-viewer/web'
import standardRenderers from '@file-viewer/preset-standard'

const viewer = mountViewer(document.getElementById('viewer')!, {
  url: '/example/demo.pdf',
  options: { preset: standardRenderers, theme: 'light' },
  onEvent: event => console.log(event.type)
})
```

`mountViewer(container, options)` returns the controller API. For declarative markup, the same package also provides `<flyfish-file-viewer>`; see the [Web Component guide](https://doc.file-viewer.app/guide/quickstart-web).

## Style Isolation And Customization

`<flyfish-file-viewer>` and Web/IIFE mounts use Shadow DOM by default to protect the viewer shell and rendered content from host-page CSS. This is the recommended path for admin systems, low-code shells, micro-frontends, and pages where global CSS is hard to control. For the historical light-DOM behavior, pass `options: { styleIsolation: 'none' }` or `<flyfish-file-viewer style-isolation="none">`.

Use CSS variables and Shadow Parts for controlled customization:

```css
flyfish-file-viewer {
  --file-viewer-button-color: #123b63;
  --file-viewer-toolbar-bg: rgba(255, 255, 255, 0.96);
}

flyfish-file-viewer::part(toolbar) {
  border-radius: 999px;
}
```

Stable parts include `host`, `shell`, `toolbar`, `toolbar-group`, `toolbar-status`, `button`, `input`, and `content`. Every standard component defaults to Shadow DOM. Customize with tokens and `::part()`; use `options.styleIsolation: 'none'` only for legacy deep overrides. See the official documentation for modes and hostile CSS verification: https://doc.file-viewer.app/

Use the asset copy command when you need to self-host workers, WASM files, and static examples:

```bash
npx --yes file-viewer-copy-assets ./public/file-viewer
```

No-build or legacy admin pages can copy `dist/flyfish-file-viewer-web.iife.js` and load it through a plain script tag:

```html
<script src="/vendor/file-viewer-web/flyfish-file-viewer-web.iife.js"></script>
<flyfish-file-viewer
  src="/files/demo.pdf"
  theme="light"
  style="display:block;height:720px"
></flyfish-file-viewer>
```

The historical package `@flyfish-group/file-viewer-web` remains supported for compatibility. New integrations should prefer the standard package `@file-viewer/web`.

## Capabilities

`@file-viewer/web` shares the same core contract and renderer/preset assembly model with the other standard component packages; full capability can be assembled with on-demand renderers or `@file-viewer/preset-all`, including PDF, Word, Excel, PowerPoint, OFD, CAD/DWG/DXF/DWF, EPUB/UMD, archives, email, Markdown, highlighted code, images, audio, video, 3D models, geospatial files, and structured data assets. See the complete format matrix and option reference at https://doc.file-viewer.app/guide/formats

## RequireJS

From 3.0.3, `dist/flyfish-file-viewer-web.amd.js` exports the light shell API as AMD,
without format renderers. For document preview without a bundler, use the
`@file-viewer/web-full` AMD entry and deploy its complete `dist/`.
[Integration example](https://doc.file-viewer.app/guide/quickstart-web#requirejs-amd).

<!-- FILE_VIEWER_GENERATED:START -->

## Engineering-Grade On-Demand Renderer Assembly

The component loads the renderers you select. For the DOCX example, install the Office preset and copy its assets into your public directory. Replace the example URL with a file you serve.

```bash
npm install @file-viewer/preset-office file-viewer-copy-assets
npx --no-install file-viewer-copy-assets ./public/file-viewer --renderers office-word-openxml
```

Use `<div id="viewer" style="height:70vh"></div>`. Listen with `onEvent` and `onStateChange`. Call `viewer.destroy()` before removing the host. The `<flyfish-file-viewer>` element also emits `viewer-ready`, `viewer-event`, `viewer-state-change` and `viewer-error`.

```ts
import { mountViewer } from '@file-viewer/web'
import office from '@file-viewer/preset-office'

const docx = {
  workerUrl: '/file-viewer/vendor/docx/docx.worker.js',
  workerJsZipUrl: '/file-viewer/vendor/docx/jszip.min.js'
}

const host = document.getElementById('viewer')!
const viewer = mountViewer(host, {
  url: '/files/report.docx',
  options: { preset: office, docx, search: true }
})
```

The command above copies Word resources only. Omit `--renderers office-word-openxml` to copy the full asset set. Choose `@file-viewer/preset-lite` for text and media or `@file-viewer/preset-engineering` for drawings. Combine installed presets with `preset: [office, engineering]`. For a single format use `renderers: [pdfRenderer]` with `rendererMode: "replace"`. Use `builtinRenderers` only to change the built-in defaults.

## Workers, WASM, And Private Deployment

For Vite, install `@file-viewer/vite-plugin` and add this plugin to your config to copy installed assets during the build. Other bundlers can use the copy command above.

```ts
import { fileViewerRenderers } from '@file-viewer/vite-plugin'

export default { plugins: [fileViewerRenderers({ copyAssets: true })] }
```

The plugin detects installed presets. With `scan: true` it also reads `fileViewerFormats`, `data-file-viewer-formats` and `accept`. For manual registration, import `configuredFileViewerRenderers` from `virtual:file-viewer-renderers` in projects using the plugin.

Serve workers, WASM and fonts from your own host. Keep their URLs and versions aligned with the viewer. Check the HTTP status, script MIME types and `application/wasm` on the deployed site. An HTML fallback page will break a worker.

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

308 file extensions across 47 preview pipelines. 258 stable extensions and 50 experimental. The table lists available formats. The presets or renderers you enable determine which files your application can open.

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
| BPMN 2.0 | drawing | `.bpmn` | structured / experimental | download, zoom(provider) | lazy async |
| Mind Map | mindmap | `.xmind` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| EPUB | ebook | `.epub` | high-fidelity / stable | download, HTML export, search(provider) | lazy async |
| FictionBook | ebook | `.fb2` | structured / stable | download, print, HTML export, search | lazy async |
| UMD | ebook | `.umd` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Image | image | `.gif`, `.jpg`, `.jpeg`, `.bmp`, `.tiff`, `.tif`, `.png`, `.svg`, `.webp`, `.avif`, `.ico`, `.heic`, `.heif`, `.jxl` | high-fidelity / stable | download, print, HTML export, zoom(provider) | lazy async |
| DICOM | medical-image | `.dcm`, `.dicom` | basic / experimental | download, zoom(provider) | lazy async |
| Digital signatures and evidence containers | cryptographic-container | `.p7m`, `.p7s`, `.p7c`, `.p7b`, `.pkcs7`, `.cms`, `.cmsc`, `.tsd`, `.tst`, `.tsq`, `.tsr`, `.asics`, `.scs`, `.asice`, `.sce`, `.ers`, `.asc`, `.sig`, `.pgp`, `.gpg`, `.jws` | structured / experimental | download | lazy async |
| Markdown | markdown | `.md`, `.markdown` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Code and Text | code | `.txt`, `.lrc`, `.json`, `.js`, `.mjs`, `.cjs`, `.css`, `.java`, `.py`, `.html`, `.htm`, `.jsx`, `.ts`, `.tsx`, `.xml`, `.log`, `.vue`, `.yaml`, `.yml`, `.ini`, `.cfg`, `.config`, `.sh`, `.bash`, `.sql`, `.go`, `.rs`, `.php`, `.c`, `.cpp`, `.cc`, `.h`, `.hpp`, `.cs`, `.diff`, `.patch`, `.bundle`, `.bdl`, `.jsonc`, `.json5`, `.ipynb`, `.toml`, `.proto`, `.hcl`, `.tex`, `.gv`, `.http`, `.react`, `.rb`, `.swift`, `.kt` | structured / stable | download, print, HTML export, zoom(provider), search | lazy async |
| Video | media | `.mp4`, `.webm`, `.m3u8` | high-fidelity / stable | download | lazy async |
| Audio | media | `.mp3`, `.mpeg`, `.wav`, `.ogg`, `.oga`, `.opus`, `.m4a`, `.aac`, `.flac`, `.weba`, `.midi`, `.mid` | high-fidelity / stable | download | lazy async |
| Adobe Photoshop | asset | `.psb`, `.pdd`, `.psdt`, `.psd` (enhances `data-asset`) | experimental / experimental | download, print, zoom | lazy async |
| Adobe Illustrator AI/AIT | asset | `.ait`, `.ai` (enhances `data-asset`) | experimental / experimental | download, print, zoom, search | lazy async |
| Adobe InDesign IDML | asset | `.idml` | experimental / experimental | download, print, zoom | lazy async |
| Adobe InCopy and InDesign Exchange | asset | `.icml`, `.idms`, `.inx` | structured / experimental | download, print, HTML export, search | lazy async |
| Adobe Animate XFL | asset | `.fla`, `.xfl` | structured / experimental | download | lazy async |
| Adobe XD Package | asset | `.xd` | structured / experimental | download | lazy async |
| Adobe InDesign Native | asset | `.indd`, `.indt` | structured / experimental | download | lazy async |
| Adobe EPS and PostScript | asset | `.ps`, `.eps` (enhances `data-asset`) | experimental / experimental | download, print, zoom | lazy async |
| Adobe Color Palettes | asset | `.ase`, `.aco` | structured / stable | download, print, HTML export, search | lazy async |
| Adobe Photoshop Resources and Presets | asset | `.abr`, `.csh`, `.pat`, `.grd`, `.asl` | structured / experimental | download, print, search | lazy async |
| Data Asset | asset | `.ttf`, `.otf`, `.woff`, `.woff2`, `.psd`, `.ai`, `.eps`, `.sqlite`, `.wasm`, `.parquet`, `.avro`, `.webarchive` | structured / stable | download, HTML export, search | lazy async |
| Binary Inspector | asset | `.bin`, `.hex`, `.elf`, `.exe`, `.dll`, `.class`, `.macho` | structured / experimental | download | lazy async |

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

This package is Apache-2.0. See [LICENSE](https://github.com/flyfish-dev/file-viewer/blob/main/LICENSE).
