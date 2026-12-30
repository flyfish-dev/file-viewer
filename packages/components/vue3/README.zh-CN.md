# @file-viewer/vue3

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/vue3/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/vue3/README.zh-CN.md)

<!-- FILE_VIEWER_PACKAGE_HEADER -->
<p>
  <a href="https://www.npmjs.com/package/@file-viewer/vue3"><img src="https://img.shields.io/npm/v/@file-viewer%2Fvue3?logo=npm" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@file-viewer/vue3"><img src="https://img.shields.io/npm/dm/@file-viewer%2Fvue3?logo=npm" alt="npm downloads"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/stargazers"><img src="https://img.shields.io/github/stars/flyfish-dev/file-viewer?style=flat&logo=github" alt="GitHub stars"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
</p>

<p>
  <a href="https://github.com/flyfish-dev/file-viewer">GitHub</a> · <a href="https://doc.file-viewer.app/zh/">文档</a> · <a href="https://demo.file-viewer.app/">在线 Demo</a> · <a href="https://doc.file-viewer.app/guide/formats">格式矩阵</a> · <a href="https://github.com/flyfish-dev/file-viewer/issues">问题反馈</a> · <a href="https://github.com/flyfish-dev/file-viewer/blob/main/packages/components/vue3/README.md">English</a>
</p>

<p>
  <a href="https://demo.file-viewer.app/"><img src="https://raw.githubusercontent.com/flyfish-dev/file-viewer/main/docs/public/_media/file-viewer-demo-v3-zh.webp" width="760" alt="File Viewer 在线演示：Word、Excel、PPT、3D 模型、CAD 图纸与二进制检查器"></a>
</p>

> ⭐ 如果 File Viewer 对你有帮助，欢迎到 [GitHub](https://github.com/flyfish-dev/file-viewer) 点个 Star。

标准 Vue3 native 组件包。它维护 Vue3 组件生命周期和本地 controller，同时消费共享的 `@file-viewer/core` 底层契约与 core browser engine，提供插件安装、组件 props、生命周期事件、搜索/缩放/打印/导出等 ref API。

```bash
npm install vue @file-viewer/vue3
```

```ts
import { createApp } from 'vue'
import FileViewer from '@file-viewer/vue3'
import '@file-viewer/vue3/dist/file-viewer3.css'

import App from './App.vue'

createApp(App).use(FileViewer).mount('#app')
```

```vue
<template>
  <section style="height: 100vh">
    <file-viewer
      ref="viewer"
      url="/example/demo.pdf"
      :options="{
        theme: 'light',
        toolbar: { position: 'bottom-right' }
      }"
      @load-complete="handleLoadComplete"
    />
  </section>
</template>
```

组件实例支持 `destroy()`、`downloadOriginalFile()`、`printRenderedHtml()`、`exportRenderedHtml()`、`zoomIn()`、`zoomOut()`、`resetZoom()`、`searchDocument()`、`clearDocumentSearch()`、`nextSearchResult()`、`previousSearchResult()`、`collectDocumentAnchors()`、`scrollToAnchor()`、`scrollToLine()` 和 `getDocumentTextChunks()`。历史包名 `@flyfish-group/file-viewer3` 和 `file-viewer3` 会继续同步维护，用于兼容旧项目；新项目建议优先使用标准组件包 `@file-viewer/vue3`。

Vue3 组件会跟随宿主生命周期自动释放资源。放在 Element Plus `el-dialog destroy-on-close`、`v-if`、路由页签或抽屉中时，组件卸载会取消当前加载、销毁 renderer session、清空预览 DOM，并触发 `unload-complete`，`reason` 为 `component-unmount`。如果弹窗只是隐藏组件，例如 `v-show` 或未开启 `destroy-on-close`，预览器会继续保留当前文档；需要主动释放时可通过模板 `ref` 调用 `viewerRef.value?.destroy()`。

PPTX 图表同样遵循这套生命周期。图表会绑定当前预览根节点（包括 Shadow DOM）；组件卸载、主动 `destroy()`、切换文件或幻灯片窗口回收时都会销毁图表实例，不会向 `document.body` 泄漏图表 DOM。

## 能力范围

`@file-viewer/vue3` 与其他标准组件包共享同一套 core 接口和 renderer/preset 装配模型；完整能力可通过按需 renderer 或 `@file-viewer/preset-all` 覆盖 PDF、Word、Excel、PPT、OFD、CAD/DWG/DXF/DWF、EPUB/UMD、压缩包、邮件、Markdown、代码高亮、图片、音频、视频、3D 模型、地理数据和结构化数据资产等预览链路。完整格式矩阵和参数说明见官方文档: https://doc.file-viewer.app/guide/formats


English README: [README.en.md](./README.en.md)。

<!-- FILE_VIEWER_GENERATED:START -->

## 工程级按需 renderer 装配

组件按需加载你选择的渲染器。下面用 DOCX 举例，先安装 Office 预设并把资源复制到静态目录。把示例地址换成自己的文件地址。

```bash
npm install @file-viewer/preset-office file-viewer-copy-assets
npx --no-install file-viewer-copy-assets ./public/file-viewer --renderers office-word-openxml
```

局部注册用具名导出 `FileViewer`，全局注册用默认插件。传入 `url` 或 `file` 和 `options`，用模板 ref 获取 `FileViewerExpose`。可以监听 `@load-complete`、`@zoom-change` 和 `@operation-availability-change`。

```vue
<script setup>
import { FileViewer } from '@file-viewer/vue3'
import office from '@file-viewer/preset-office'

const docx = {
  workerUrl: '/file-viewer/vendor/docx/docx.worker.js',
  workerJsZipUrl: '/file-viewer/vendor/docx/jszip.min.js'
}
const options = { preset: office, docx, search: true }
</script>

<template>
  <section style="height: 70vh">
    <FileViewer url="/files/report.docx" :options="options" />
  </section>
</template>
```

上面的命令只复制 Word 资源。去掉 `--renderers office-word-openxml` 可复制整套资源。文本和媒体可选 `@file-viewer/preset-lite`，工程图纸可选 `@file-viewer/preset-engineering`。安装并导入预设后，用 `preset: [office, engineering]` 组合。只看 PDF 时可传 `renderers: [pdfRenderer]` 和 `rendererMode: "replace"`，需要调整内置默认项时再用 `builtinRenderers`。

## Worker、WASM 与私有化部署

Vite 项目安装 `@file-viewer/vite-plugin` 后，把下面的插件加到配置中即可在构建时复制资源。其他打包工具可用上面的复制命令。

```ts
import { fileViewerRenderers } from '@file-viewer/vite-plugin'

export default { plugins: [fileViewerRenderers({ copyAssets: true })] }
```

插件会识别已安装的预设。开启 `scan: true` 后，还会读取 `fileViewerFormats`、`data-file-viewer-formats` 和 `accept`。启用插件的项目可从 `virtual:file-viewer-renderers` 导入 `configuredFileViewerRenderers` 手动注册。

Worker、WASM 和字体都可以自行托管。资源路径和版本要与预览器一致。上线后检查响应状态、脚本类型和 `application/wasm`，尤其要避免把 Worker 请求重定向到首页。

## 统一参数与事件

远程文件传 `url`，本地文件传带文件名的 `file`。命令式挂载用 `ViewerMountOptions`，传 `buffer` 时同时提供 `name` 或 `filename`。已知类型和大小时可以传 `type`、`size`。预览配置放在 `options`（`FileViewerOptions`）里。

- `theme` 可选 `light`、`dark` 或 `system`。`locale` 支持 `zh-CN`, `en-US`, `ja-JP`, `zh-TW`, `zh-HK`, `de-DE`, `ru-RU`。用 `i18n` 或 `messages` 自定义翻译。
- `watermark` 支持文字和图片。`search` 控制匹配、高亮和结果数，`ai` 限制提取的文本量。
- 按格式设置 `pdf`、`docx`、`spreadsheet`、`presentation`、`iwork`、`hangul`、`wordPerfect`、`archive`、`cad`、`typst` 或 `data`。
- 需要为单个文件指定预览器时，用 [`rendererId` 或 `selectRenderer`](https://doc.file-viewer.app/zh/guide/renderer-selection)。用 [`onRenderStatus`](https://doc.file-viewer.app/zh/guide/render-status) 监听异步就绪和错误。

## 样式隔离与主题定制

[`styleIsolation`](https://doc.file-viewer.app/zh/guide/style-isolation) 默认是 `auto`。使用 Shadow DOM 时，在宿主元素设置 CSS 变量，用 `::part` 选择开放的部件。也可指定 `shadow`、`scoped` 或 `none`。选择 `none` 时页面样式会影响预览区。

给预览器宿主元素添加 `file-viewer-host` 类名。

```css
.file-viewer-host { --file-viewer-button-color: #154b83; --file-viewer-button-radius: 6px; }
.file-viewer-host::part(toolbar) { gap: 6px; }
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

308 个扩展名，47 条预览链路。稳定 258 个，实验性 50 个。表中列出所有可选格式。实际能打开哪些文件，取决于项目安装和启用的预设或渲染器。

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
| BPMN 2.0 | drawing | `.bpmn` | structured / experimental | 下载, 缩放(Provider) | 按需异步 |
| Mind Map | mindmap | `.xmind` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| EPUB | ebook | `.epub` | high-fidelity / stable | 下载, HTML, 搜索(Provider) | 按需异步 |
| FictionBook | ebook | `.fb2` | structured / stable | 下载, 打印, HTML, 搜索 | 按需异步 |
| UMD | ebook | `.umd` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Image | image | `.gif`, `.jpg`, `.jpeg`, `.bmp`, `.tiff`, `.tif`, `.png`, `.svg`, `.webp`, `.avif`, `.ico`, `.heic`, `.heif`, `.jxl` | high-fidelity / stable | 下载, 打印, HTML, 缩放(Provider) | 按需异步 |
| DICOM | medical-image | `.dcm`, `.dicom` | basic / experimental | 下载, 缩放(Provider) | 按需异步 |
| Digital signatures and evidence containers | cryptographic-container | `.p7m`, `.p7s`, `.p7c`, `.p7b`, `.pkcs7`, `.cms`, `.cmsc`, `.tsd`, `.tst`, `.tsq`, `.tsr`, `.asics`, `.scs`, `.asice`, `.sce`, `.ers`, `.asc`, `.sig`, `.pgp`, `.gpg`, `.jws` | structured / experimental | 下载 | 按需异步 |
| Markdown | markdown | `.md`, `.markdown` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Code and Text | code | `.txt`, `.lrc`, `.json`, `.js`, `.mjs`, `.cjs`, `.css`, `.java`, `.py`, `.html`, `.htm`, `.jsx`, `.ts`, `.tsx`, `.xml`, `.log`, `.vue`, `.yaml`, `.yml`, `.ini`, `.cfg`, `.config`, `.sh`, `.bash`, `.sql`, `.go`, `.rs`, `.php`, `.c`, `.cpp`, `.cc`, `.h`, `.hpp`, `.cs`, `.diff`, `.patch`, `.bundle`, `.bdl`, `.jsonc`, `.json5`, `.ipynb`, `.toml`, `.proto`, `.hcl`, `.tex`, `.gv`, `.http`, `.react`, `.rb`, `.swift`, `.kt` | structured / stable | 下载, 打印, HTML, 缩放(Provider), 搜索 | 按需异步 |
| Video | media | `.mp4`, `.webm`, `.m3u8` | high-fidelity / stable | 下载 | 按需异步 |
| Audio | media | `.mp3`, `.mpeg`, `.wav`, `.ogg`, `.oga`, `.opus`, `.m4a`, `.aac`, `.flac`, `.weba`, `.midi`, `.mid` | high-fidelity / stable | 下载 | 按需异步 |
| Adobe Photoshop | asset | `.psb`, `.pdd`, `.psdt`, `.psd`（增强 `data-asset`） | experimental / experimental | 下载, 打印, 缩放 | 按需异步 |
| Adobe Illustrator AI/AIT | asset | `.ait`, `.ai`（增强 `data-asset`） | experimental / experimental | 下载, 打印, 缩放, 搜索 | 按需异步 |
| Adobe InDesign IDML | asset | `.idml` | experimental / experimental | 下载, 打印, 缩放 | 按需异步 |
| Adobe InCopy and InDesign Exchange | asset | `.icml`, `.idms`, `.inx` | structured / experimental | 下载, 打印, HTML, 搜索 | 按需异步 |
| Adobe Animate XFL | asset | `.fla`, `.xfl` | structured / experimental | 下载 | 按需异步 |
| Adobe XD Package | asset | `.xd` | structured / experimental | 下载 | 按需异步 |
| Adobe InDesign Native | asset | `.indd`, `.indt` | structured / experimental | 下载 | 按需异步 |
| Adobe EPS and PostScript | asset | `.ps`, `.eps`（增强 `data-asset`） | experimental / experimental | 下载, 打印, 缩放 | 按需异步 |
| Adobe Color Palettes | asset | `.ase`, `.aco` | structured / stable | 下载, 打印, HTML, 搜索 | 按需异步 |
| Adobe Photoshop Resources and Presets | asset | `.abr`, `.csh`, `.pat`, `.grd`, `.asl` | structured / experimental | 下载, 打印, 搜索 | 按需异步 |
| Data Asset | asset | `.ttf`, `.otf`, `.woff`, `.woff2`, `.psd`, `.ai`, `.eps`, `.sqlite`, `.wasm`, `.parquet`, `.avro`, `.webarchive` | structured / stable | 下载, HTML, 搜索 | 按需异步 |
| Binary Inspector | asset | `.bin`, `.hex`, `.elf`, `.exe`, `.dll`, `.class`, `.macho` | structured / experimental | 下载 | 按需异步 |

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

## 扩展原生工具栏

Vue 3 组件提供 `toolbar-start` 与 `toolbar-end` 插槽。它们保留内置搜索、缩放、下载、打印和主题能力，同时允许业务侧加入返回、文件信息、全屏、审核等操作。插槽属性会随预览状态响应式更新：

```vue
<FileViewer
  :file="file"
  :options="{
    styleIsolation: 'none',
    search: true,
    toolbar: { search: true }
  }"
>
  <template #toolbar-start="{ api, availability, zoomState, searchState }">
    <button type="button" @click="goBack">返回</button>
    <span>{{ file.name }}</span>
  </template>

  <template #toolbar-end="{ api }">
    <button type="button" @click="toggleFullscreen">全屏</button>
  </template>
</FileViewer>
```

- `api`：完整的 `FileViewer` 实例 API。
- `availability`：下载、打印、导出和缩放的当前可用性。
- `zoomState`：当前缩放比例及按钮状态。
- `searchState`：查询、命中总数和当前命中位置。

使用宿主页面 CSS 定制插槽内容时，建议设置 `styleIsolation: 'none'`；Shadow DOM 模式下可使用内联样式或 File Viewer CSS 变量。

## 格式与相关包

File Viewer 在浏览器内预览 306+ 种扩展名，覆盖 Office、PDF/OFD、CAD、3D、压缩包、邮件、图片、音视频和代码，无需服务端转码；完整清单见 [格式矩阵](https://doc.file-viewer.app/guide/formats)。

- 组件：`@file-viewer/web`、`@file-viewer/vue3`、`@file-viewer/vue2.7`、`@file-viewer/vue2.6`、`@file-viewer/react`、`@file-viewer/react-legacy`、`@file-viewer/svelte`、`@file-viewer/jquery`，以及对应的 `-full` 包
- 能力组合：`@file-viewer/preset-lite`、`@file-viewer/preset-office`、`@file-viewer/preset-engineering`、`@file-viewer/preset-all`
- 构建：`@file-viewer/vite-plugin`、`file-viewer-copy-assets`

## 许可证

本包采用 Apache-2.0。详见 [LICENSE](https://github.com/flyfish-dev/file-viewer/blob/main/LICENSE)。
