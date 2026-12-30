# @file-viewer/web-full

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web-full/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web-full/README.zh-CN.md)

<!-- FILE_VIEWER_PACKAGE_HEADER -->
<p>
  <a href="https://www.npmjs.com/package/@file-viewer/web-full"><img src="https://img.shields.io/npm/v/@file-viewer%2Fweb-full?logo=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@file-viewer/web-full"><img src="https://img.shields.io/npm/dm/@file-viewer%2Fweb-full?logo=npm" alt="npm downloads"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/stargazers"><img src="https://img.shields.io/github/stars/flyfish-dev/file-viewer?style=flat&logo=github" alt="GitHub stars"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
</p>

<p>
  <a href="https://github.com/flyfish-dev/file-viewer">GitHub</a> · <a href="https://doc.file-viewer.app/zh/">文档</a> · <a href="https://demo.file-viewer.app/">在线 Demo</a> · <a href="https://doc.file-viewer.app/guide/formats">格式矩阵</a> · <a href="https://github.com/flyfish-dev/file-viewer/issues">问题反馈</a> · <a href="https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/web-full/README.md">English</a>
</p>

<p>
  <a href="https://demo.file-viewer.app/"><img src="https://raw.githubusercontent.com/flyfish-dev/file-viewer/main/docs/public/_media/file-viewer-demo-v3-zh.webp" width="760" alt="File Viewer 在线演示：Word、Excel、PPT、3D 模型、CAD 图纸与二进制检查器"></a>
</p>

> ⭐ 如果 File Viewer 对你有帮助，欢迎到 [GitHub](https://github.com/flyfish-dev/file-viewer) 点个 Star。

Vanilla JS / Pure Web Full 一站式集成包，保持 v2.4 已发布 Full 能力矩阵和默认资产复制行为，包括 iWork、CAD、3D、EDA、Geo、Typst、Drawing、Hangul、WordPerfect 与旧版 PPT。DICOM 及以后新增的重型格式不会自动进入历史 Full 闭包，需要通过 `@file-viewer/cli` 显式添加。

```bash
npm install @file-viewer/web-full
```

## RequireJS

从 3.0.3 起可直接加载 `dist/flyfish-file-viewer-web-full.amd.js`，不需要 shim 或覆盖宿主 `define`。
从 npm 安装后，先运行 `npx --no-install file-viewer-copy-assets ./public/file-viewer`，
再把 `dist/` 内的入口和 `renderers/` 复制到同一目录。复制命令会从同版本的
`@file-viewer/assets-cad`、`@file-viewer/assets-drawing` 和 `@file-viewer/assets-design`
依赖补齐 CAD、Draw.io 与设计格式资源，使主 npm 包保持在 CDN 体积上限内。
GitHub 完整离线发行物仍包含全部资产。

自托管时，请把同一版本的整个 `renderers/` 目录放在入口脚本旁。预览 PPTX 不加载放映引擎。播放带动画或转场的幻灯片时才请求 `pptx-show.js`，播放三维模型或模型平滑切换时再请求 `pptx-model.js`。

打开 `.mmd`、`.mermaid` 文件或含 Mermaid 代码块的 Markdown 时，才会加载 `renderers/mermaid.js`。同一页面只需加载一次。

纯文本不加载高亮引擎。代码预览按语言加载所需的语法组。打开 `.patch` 时加载左右比对工具，打开 `.bundle` 或 `.bdl` 时加载 Git 解压工具。

通过 jsDelivr 或 unpkg 加载 IIFE/AMD 时，CAD 和 Draw.io 资源从所选 CDN 的同版本资产包读取。
自托管部署继续使用本地资源；显式资源 URL 和 `setDefaultFullAssetBaseUrl()` 可覆盖默认位置。

```js
require.config({ paths: { viewer: '/file-viewer/flyfish-file-viewer-web-full.amd' } })
require(['viewer'], viewer => {
  viewer.mountViewer(document.getElementById('viewer'), { url: '/files/report.pdf' })
})
```

[完整接入示例](https://doc.file-viewer.app/zh/guide/quickstart-web#requirejsamd)。

<!-- FILE_VIEWER_GENERATED:START -->

## Full 包快速开始

本包内置 `@file-viewer/preset-all`。用随包安装的命令复制同版本资源，发布到 `<部署基址>/file-viewer/`。根目录部署时路径是 `/file-viewer/`。

```bash
npx --no-install file-viewer-copy-assets ./public/file-viewer
```

先放置 `<div id="viewer" style="height:70vh"></div>`。用 `onEvent` 和 `onStateChange` 监听变化，移除容器前调用 `viewer.destroy()`。自定义元素 `<flyfish-file-viewer>` 也会触发 `viewer-ready`、`viewer-event`、`viewer-state-change` 和 `viewer-error`。

```ts
import { mountViewer } from '@file-viewer/web-full'

const host = document.getElementById('viewer')!
const viewer = mountViewer(host, {
  url: '/files/report.docx',
  options: { search: true }
})
```

如果资源放在其他目录，从当前包导入 `setDefaultFullAssetBaseUrl`，在挂载前调用 `setDefaultFullAssetBaseUrl("/static/file-viewer/")`。用 `resetDefaultFullAssetBaseUrl()` 恢复默认值。

## Worker、WASM 与私有化部署

Vite 项目安装 `@file-viewer/vite-plugin` 后，把下面的插件加到配置中即可在构建时复制资源。其他打包工具可用上面的复制命令。

```ts
import { fileViewerRenderers } from '@file-viewer/vite-plugin'

export default { plugins: [fileViewerRenderers({ copyAssets: true })] }
```

Full 保持原有格式范围。需要 DICOM 时先运行 `npx file-viewer-cli add dcm --write`，再运行 `npx file-viewer-cli install --yes`。把新增资源和生成的配置一起部署。

Worker、WASM 和字体都可以自行托管。资源路径和版本要与预览器一致。上线后检查响应状态、脚本类型和 `application/wasm`，尤其要避免把 Worker 请求重定向到首页。

IIFE 用 `document.baseURI` 解析 `./file-viewer/` 等相对路径，页面的 `<base href>` 会影响结果。部署到子目录时要检查渲染器脚本的最终地址。

## 统一参数与事件

远程文件传 `url`，本地文件传带文件名的 `file`。命令式挂载用 `ViewerMountOptions`，传 `buffer` 时同时提供 `name` 或 `filename`。已知类型和大小时可以传 `type`、`size`。预览配置放在 `options`（`FileViewerOptions`）里。

- `theme` 可选 `light`、`dark` 或 `system`。`locale` 支持 `zh-CN`, `en-US`, `ja-JP`, `zh-TW`, `zh-HK`, `de-DE`, `ru-RU`。用 `i18n` 或 `messages` 自定义翻译。
- `watermark` 支持文字和图片。`search` 控制匹配、高亮和结果数，`ai` 限制提取的文本量。
- 按格式设置 `pdf`、`docx`、`spreadsheet`、`presentation`、`iwork`、`hangul`、`wordPerfect`、`archive`、`cad`、`typst` 或 `data`。
- 需要为单个文件指定预览器时，用 [`rendererId` 或 `selectRenderer`](https://doc.file-viewer.app/zh/guide/renderer-selection)。用 [`onRenderStatus`](https://doc.file-viewer.app/zh/guide/render-status) 监听异步就绪和错误。

## 样式隔离与主题定制

[`styleIsolation`](https://doc.file-viewer.app/zh/guide/style-isolation) 默认是 `auto`。使用 Shadow DOM 时，在宿主元素设置 CSS 变量，用 `::part` 选择开放的部件。也可指定 `shadow`、`scoped` 或 `none`。选择 `none` 时页面样式会影响预览区。

使用自定义元素时，可直接用标签名作为选择器。

```css
flyfish-file-viewer { --file-viewer-button-color: #154b83; --file-viewer-button-radius: 6px; }
flyfish-file-viewer::part(toolbar) { gap: 6px; }
```

## 自定义工具栏

自定义工具栏时设 `toolbar: false`。内置工具栏可配置 `position`、`order`、`search`、`zoom`、`download`、`print`、`exportHtml` 和 `theme`。按钮能否点击以 `getOperationAvailability()` 为准，有些操作要等渲染完成，部分格式不支持。

## 生命周期与操作事件

通过组件事件监听 `load-start`、`load-complete`、`unload-start` 和 `unload-complete`，或在 `hooks` 中设置 `onLoadStart`、`onLoadComplete`、`onUnloadStart`、`onUnloadComplete`。用 `beforeOperation`、`beforeDownload`、`beforePrint`、`beforeExportHtml` 检查操作。可监听 `operation-before`、`operation-cancel` 和 `operation-availability-change`。

在 `search-change`、`location-change`、`zoom-change`、`theme-change` 和 `view-state-change` 时同步界面。用 `getViewState()` 保存阅读位置，再用 `applyViewState(state)` 恢复同一文档的进度。

## 公共操作 API

通过组件 ref 或挂载后返回的控制器调用。

| 操作 | 方法 |
| --- | --- |
| 控制器 | `load`, `update`, `reload`, `destroy` |
| 文件 | `downloadOriginalFile()`, `printRenderedHtml(options?)`, `printWithMask(options?)`, `exportRenderedHtml()` |
| 缩放 | `fitToView()`, `zoomIn()`, `zoomOut()`, `resetZoom()`, `getZoomState()` |
| 搜索 | `searchDocument(query)`, `nextSearchResult()`, `previousSearchResult()`, `clearDocumentSearch()`, `getSearchState()` |
| 定位 | `collectDocumentAnchors()`, `scrollToAnchor(anchor)`, `scrollToLine(line)`, `getDocumentTextChunks()` |

## 质量门禁

在部署环境打开实际文件，断网确认按需异步加载的渲染器和 Worker 来自本地。切换文件后，按格式检查搜索、缩放和打印。

[使用指南](https://doc.file-viewer.app/zh/guide/usage) · [按需加载](https://doc.file-viewer.app/zh/guide/on-demand-renderers) · [部署](https://doc.file-viewer.app/zh/guide/distribution) · [Demo](https://demo.file-viewer.app/)

File Viewer 项目代码采用 Apache-2.0。部署时请保留所用资源对应的第三方许可证和声明。

## 格式支持矩阵

256 个扩展名，33 条预览链路。稳定 256 个，实验性 0 个。表中列出 Full 默认支持的格式。完整目录包含 308 个扩展名、47 条预览链路。

| 预览链路 | 分类 | 扩展名 | 等级 / 状态 | 能力 | 加载 |
| --- | --- | --- | --- | --- | --- |
| Word OpenXML | office | `.docx`, `.docm`, `.dotx`, `.dotm` | high-fidelity / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索 | 按需异步 |
| Word Binary | office | `.doc`, `.dot` | structured / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索 | 按需异步 |
| PowerPoint 97–2003 | office | `.ppt`, `.pot` | structured / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider) | 按需异步 |
| PowerPoint OpenXML | office | `.pptx`, `.pptm`, `.potx`, `.potm`, `.ppsx`, `.ppsm` | high-fidelity / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Open Document | office | `.rtf`, `.odt`, `.odp` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Spreadsheet | office | `.xlsx`, `.xltx`, `.xlsm`, `.xlsb`, `.xls`, `.xlt`, `.xla`, `.xlam`, `.xltm`, `.csv`, `.tsv`, `.ods`, `.fods` | structured / stable | 下载, 缩放(Provider), 搜索 | 按需异步 |
| Apple Pages | office | `.pages` | high-fidelity / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索 | 按需异步 |
| Apple Numbers | office | `.numbers` | high-fidelity / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索 | 按需异步 |
| Apple Keynote | office | `.key` | high-fidelity / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索 | 按需异步 |
| WordPerfect | office | `.wpd`, `.wp`, `.wp5`, `.wp6` | structured / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索 | 按需异步 |
| dBASE Table | office | `.dbf` | structured / stable | 下载, 缩放(Provider), 搜索 | 按需异步 |
| PDF | document | `.pdf` | high-fidelity / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索(Provider) | 按需异步 |
| OFD | document | `.ofd` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Hancom Hangul | office | `.hwp`, `.hwpx` | structured / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索 | 按需异步 |
| Typst | document | `.typ`, `.typst` | high-fidelity / stable | 下载, 打印(适配器), HTML(适配器), 缩放(Provider), 搜索 | 按需异步 |
| Archive | archive | `.zip`, `.zipx`, `.7z`, `.rar`, `.tar`, `.gz`, `.gzip`, `.tgz`, `.bz2`, `.bzip2`, `.tbz`, `.tbz2`, `.xz`, `.txz`, `.lzma`, `.zst`, `.tzst`, `.cab`, `.ar`, `.cpio`, `.iso`, `.xar`, `.lha`, `.lzh`, `.jar`, `.war`, `.ear`, `.apk`, `.cbz`, `.cbr` | structured / stable | 下载, 搜索 | 按需异步 |
| Compiled HTML Help | ebook | `.chm` | structured / stable | 下载, 打印(适配器), HTML(适配器), 搜索 | 按需异步 |
| Email | email | `.eml`, `.msg`, `.mbox` | structured / stable | 下载, HTML, 搜索 | 按需异步 |
| EDA | eda | `.olb`, `.dra`, `.gds`, `.oas`, `.oasis`, `.gbr`, `.ger`, `.gerber`, `.gtl`, `.gbl`, `.gts`, `.gbs`, `.gto`, `.gbo`, `.gtp`, `.gbp`, `.gm1`, `.gml`, `.gko`, `.gta`, `.gba`, `.gdl`, `.gdd`, `.drl`, `.xln`, `.exc`, `.ncd`, `.xnc`, `.excellon`, `.gcode`, `.nc`, `.ngc`, `.tap`, `.cnc`, `.gco`, `.ncl` | structured / stable | 下载, 打印, HTML, 搜索 | 按需异步 |
| CAD | cad | `.dxf`, `.dwg`, `.dwf`, `.dwfx`, `.xps` | high-fidelity / stable | 下载, 打印, HTML, 缩放(Provider) | 按需异步 |
| 3D Model | model | `.glb`, `.gltf`, `.obj`, `.stl`, `.ply`, `.fbx`, `.dae`, `.3ds`, `.3mf`, `.amf`, `.usd`, `.usda`, `.usdc`, `.usdz`, `.kmz`, `.step`, `.stp`, `.iges`, `.igs`, `.ifc`, `.3dm`, `.brep`, `.pcd`, `.wrl`, `.vrml`, `.xyz`, `.vtk`, `.vtp` | structured / stable | 下载, 缩放(Provider) | 按需异步 |
| Geospatial | geo | `.geojson`, `.kml`, `.gpx`, `.shp` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Drawing | drawing | `.excalidraw`, `.drawio`, `.dio`, `.mermaid`, `.mmd`, `.plantuml`, `.puml` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Mind Map | mindmap | `.xmind` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| EPUB | ebook | `.epub` | high-fidelity / stable | 下载, HTML, 搜索(Provider) | 按需异步 |
| FictionBook | ebook | `.fb2` | structured / stable | 下载, 打印, HTML, 搜索 | 按需异步 |
| UMD | ebook | `.umd` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Image | image | `.gif`, `.jpg`, `.jpeg`, `.bmp`, `.tiff`, `.tif`, `.png`, `.svg`, `.webp`, `.avif`, `.ico`, `.heic`, `.heif`, `.jxl` | high-fidelity / stable | 下载, 打印, HTML, 缩放(Provider) | 按需异步 |
| Markdown | markdown | `.md`, `.markdown` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Code and Text | code | `.txt`, `.lrc`, `.json`, `.js`, `.mjs`, `.cjs`, `.css`, `.java`, `.py`, `.html`, `.htm`, `.jsx`, `.ts`, `.tsx`, `.xml`, `.log`, `.vue`, `.yaml`, `.yml`, `.ini`, `.cfg`, `.config`, `.sh`, `.bash`, `.sql`, `.go`, `.rs`, `.php`, `.c`, `.cpp`, `.cc`, `.h`, `.hpp`, `.cs`, `.diff`, `.patch`, `.bundle`, `.bdl`, `.jsonc`, `.json5`, `.ipynb`, `.toml`, `.proto`, `.hcl`, `.tex`, `.gv`, `.http`, `.react`, `.rb`, `.swift`, `.kt` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Video | media | `.mp4`, `.webm`, `.m3u8` | high-fidelity / stable | 下载 | 按需异步 |
| Audio | media | `.mp3`, `.mpeg`, `.wav`, `.ogg`, `.oga`, `.opus`, `.m4a`, `.aac`, `.flac`, `.weba`, `.midi`, `.mid` | high-fidelity / stable | 下载 | 按需异步 |
| Data Asset | asset | `.ttf`, `.otf`, `.woff`, `.woff2`, `.psd`, `.ai`, `.eps`, `.sqlite`, `.wasm`, `.parquet`, `.avro`, `.webarchive` | structured / stable | 下载, HTML, 搜索 | 按需异步 |

## 生态包矩阵

各框架组件共享 `@file-viewer/core`。选择项目所用框架和版本对应的包即可。

| 框架 | 标准 npm 包 | 入口格式 | GitHub | Gitee | 兼容历史包 |
| --- | --- | --- | --- | --- | --- |
| Vanilla JS / Pure Web | `@file-viewer/web` | ESM, 类型声明, script 标签 IIFE, RequireJS AMD | [file-viewer-web](https://github.com/flyfish-dev/file-viewer-web) | [file-viewer-web](https://gitee.com/flyfish-dev/file-viewer-web) | `@flyfish-group/file-viewer-web` |
| Vanilla JS / Pure Web Full | `@file-viewer/web-full` | ESM, 类型声明, script 标签 IIFE, RequireJS AMD | [file-viewer-web-full](https://github.com/flyfish-dev/file-viewer-web-full) | [file-viewer-web-full](https://gitee.com/flyfish-dev/file-viewer-web-full) | 无 |
| Vue 3 | `@file-viewer/vue3` | ESM, 类型声明 | [file-viewer-vue3](https://github.com/flyfish-dev/file-viewer-vue3) | [file-viewer-vue3](https://gitee.com/flyfish-dev/file-viewer-vue3) | `@flyfish-group/file-viewer3`, `file-viewer3` |
| Vue 3 Full | `@file-viewer/vue3-full` | ESM, 类型声明 | [file-viewer-vue3-full](https://github.com/flyfish-dev/file-viewer-vue3-full) | [file-viewer-vue3-full](https://gitee.com/flyfish-dev/file-viewer-vue3-full) | 无 |
| Vue 2.7 | `@file-viewer/vue2.7` | ESM, 类型声明 | [file-viewer-vue2.7](https://github.com/flyfish-dev/file-viewer-vue2.7) | [file-viewer-vue2.7](https://gitee.com/flyfish-dev/file-viewer-vue2.7) | `@flyfish-group/file-viewer` |
| Vue 2.7 Full | `@file-viewer/vue2.7-full` | ESM, 类型声明 | [file-viewer-vue2.7-full](https://github.com/flyfish-dev/file-viewer-vue2.7-full) | [file-viewer-vue2.7-full](https://gitee.com/flyfish-dev/file-viewer-vue2.7-full) | 无 |
| Vue 2.6 | `@file-viewer/vue2.6` | ESM, 类型声明 | [file-viewer-vue2.6](https://github.com/flyfish-dev/file-viewer-vue2.6) | [file-viewer-vue2.6](https://gitee.com/flyfish-dev/file-viewer-vue2.6) | 无 |
| Vue 2.6 Full | `@file-viewer/vue2.6-full` | ESM, 类型声明 | [file-viewer-vue2.6-full](https://github.com/flyfish-dev/file-viewer-vue2.6-full) | [file-viewer-vue2.6-full](https://gitee.com/flyfish-dev/file-viewer-vue2.6-full) | 无 |
| React 18/19 | `@file-viewer/react` | ESM, 类型声明 | [file-viewer-react](https://github.com/flyfish-dev/file-viewer-react) | [file-viewer-react](https://gitee.com/flyfish-dev/file-viewer-react) | `@flyfish-group/file-viewer-react` |
| React 18/19 Full | `@file-viewer/react-full` | ESM, 类型声明 | [file-viewer-react-full](https://github.com/flyfish-dev/file-viewer-react-full) | [file-viewer-react-full](https://gitee.com/flyfish-dev/file-viewer-react-full) | 无 |
| React 16.8/17 | `@file-viewer/react-legacy` | ESM, 类型声明 | [file-viewer-react-legacy](https://github.com/flyfish-dev/file-viewer-react-legacy) | [file-viewer-react-legacy](https://gitee.com/flyfish-dev/file-viewer-react-legacy) | 无 |
| React 16.8/17 Full | `@file-viewer/react-legacy-full` | ESM, 类型声明 | [file-viewer-react-legacy-full](https://github.com/flyfish-dev/file-viewer-react-legacy-full) | [file-viewer-react-legacy-full](https://gitee.com/flyfish-dev/file-viewer-react-legacy-full) | 无 |
| jQuery | `@file-viewer/jquery` | ESM, 类型声明 | [file-viewer-jquery](https://github.com/flyfish-dev/file-viewer-jquery) | [file-viewer-jquery](https://gitee.com/flyfish-dev/file-viewer-jquery) | 无 |
| jQuery Full | `@file-viewer/jquery-full` | ESM, 类型声明 | [file-viewer-jquery-full](https://github.com/flyfish-dev/file-viewer-jquery-full) | [file-viewer-jquery-full](https://gitee.com/flyfish-dev/file-viewer-jquery-full) | 无 |
| Svelte | `@file-viewer/svelte` | Svelte 组件, ESM, 类型声明 | [file-viewer-svelte](https://github.com/flyfish-dev/file-viewer-svelte) | [file-viewer-svelte](https://gitee.com/flyfish-dev/file-viewer-svelte) | 无 |
| Svelte Full | `@file-viewer/svelte-full` | Svelte 组件, ESM, 类型声明 | [file-viewer-svelte-full](https://github.com/flyfish-dev/file-viewer-svelte-full) | [file-viewer-svelte-full](https://gitee.com/flyfish-dev/file-viewer-svelte-full) | 无 |

<!-- FILE_VIEWER_GENERATED:END -->

## 格式与相关包

File Viewer 在浏览器内预览 306+ 种扩展名，覆盖 Office、PDF/OFD、CAD、3D、压缩包、邮件、图片、音视频和代码，无需服务端转码；完整清单见 [格式矩阵](https://doc.file-viewer.app/guide/formats)。

- 组件：`@file-viewer/web`、`@file-viewer/vue3`、`@file-viewer/vue2.7`、`@file-viewer/vue2.6`、`@file-viewer/react`、`@file-viewer/react-legacy`、`@file-viewer/svelte`、`@file-viewer/jquery`，以及对应的 `-full` 包
- 能力组合：`@file-viewer/preset-lite`、`@file-viewer/preset-office`、`@file-viewer/preset-engineering`、`@file-viewer/preset-all`
- 构建：`@file-viewer/vite-plugin`、`file-viewer-copy-assets`

## 许可证

本包采用 Apache-2.0。`*-full` 包包含 `@flyfish-dev/cad-viewer` 等 DWG/DWF/DWFX 运行时，该部分采用 **AGPL-3.0-only**，使用 CAD 能力时请遵守其许可证。详见 [LICENSE](https://github.com/flyfish-dev/file-viewer/blob/main/LICENSE)。
