# @file-viewer/renderer-word

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/word/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/word/README.zh-CN.md)

Flyfish File Viewer 的 Word / OpenDocument renderer 包。standard/full 默认承接 DOCX/DOCM/DOTX/DOTM、旧版 DOC/DOT 与 ODT/ODP；RTF 由 `@file-viewer/capability-rtf` 显式启用。

## 用法

```ts
import FileViewer from '@file-viewer/vue3'
import { wordRenderer } from '@file-viewer/renderer-word'

const options = {
  rendererMode: 'replace',
  renderers: wordRenderer,
}
```

也可以和其他 renderer 一起组合：

```ts
import { wordRenderer } from '@file-viewer/renderer-word'
import { pdfRenderer } from '@file-viewer/renderer-pdf'
import { presentationRenderer } from '@file-viewer/renderer-presentation'

const options = {
  rendererMode: 'replace',
  renderers: [wordRenderer, pdfRenderer, presentationRenderer],
}
```

官方 Demo 和完整格式矩阵可以直接使用 `@file-viewer/preset-all`。

## 能力边界

- DOCX / DOCM / DOTX / DOTM 使用自研 `@file-viewer/docx`，默认 Worker 解析、连续流式阅读、目录字段缓存、异步分批渲染，并跟随 viewer 主题启用暗黑文档面。
- 二进制 DOC / DOT 由 `@file-viewer/doc` 解析。默认按分节纸张、页边距和浏览器实测高度分页，支持按页跳转、缩放、打印和 HTML 导出。通过 `viewer.getViewState()` 读取 `page` 和 `pageCount`，用 `await viewer.applyViewState({ page: 3 })` 跳到第 3 页。页码从 1 开始。把 `options.docx.visualPagination` 设为 `false` 可恢复只按显式分页符拆页的方式。浏览器字体与 Word 不同时，换行和页数可能有差异。
- 安装 RTF capability 后才使用 `rtf.js`；未安装时会显示精确 CLI 启用命令。 ODT 可预览正文和结构。ODP 还会显示文本框、母版背景、常见形状和内嵌图片，不播放动画。
- 设置 `options.onDocumentProperties(properties, source)` 可读取 DOCX、DOCM、DOTX 和 DOTM 的标题、作者、日期及保存时的页数与字数。字段缺失时会省略，压缩包中的文件也可用。
- 继续复用 core 的统一搜索、缩放、打印、导出、生命周期和操作能力。

DOCX 的解析、分页、制表位、绘图锚点、VML 文本坐标、合并单元格边框、背景图和修订样式均由 `docxjs` 引擎负责。本包负责容器适配、交互与输出接入，不再对生成的文档节点做补救改写。

Word 2003 XML 按根元素及其完整命名空间识别，HTML 注释、正文中的示例或命名空间子串不会改变容器类型。未内置 JSZip 的 DOCX Worker 使用同源 HTTP(S) 或 Blob 库地址，拒绝跨源及含凭据的地址。

## 文本修订

`options.docx.reviewMode` 同时适用于 DOC 和 DOCX：`all`（默认）用下划线显示实际插入、用删除线显示实际删除；`final` 显示定稿，`original` 显示修订前文字。同一组件修改该参数后会更新预览，不需要重新选择文件，也不会接受、拒绝修订或重写原始文件。文本修订支持不等于完整支持 Word 审阅历史、格式修订或移动记录。

在 DOCX 的 `all` 审阅预览中，点击标记可阅读批注。`final` 和 `original` 模式隐藏批注标记。打印和 HTML 导出省略批注浮层。

## 离线资产

DOCX Worker 默认读取 viewer assets 下的：

- `vendor/docx/docx.worker.js`
- `vendor/docx/jszip.min.js`

私有化部署时可以通过 `options.docx.workerUrl` 和 `options.docx.workerJsZipUrl` 覆盖：

```ts
const options = {
  docx: {
    workerUrl: '/file-viewer/vendor/docx/docx.worker.js',
    workerJsZipUrl: '/file-viewer/vendor/docx/jszip.min.js',
  },
}
```

DOCX 暗黑渲染默认由 `options.theme` 决定：`dark` 开启、`light` 关闭、`system` 跟随浏览器系统主题。需要业务固定效果时可传 `options.docx.darkMode: true / false`。

DOC、DOCX 与 RTF 的外部链接及 HTTP(S) 图片关系默认阻断。只有显式设置 `options.docx.externalLinkPolicy: 'allow'` 和 `options.docx.externalResourcePolicy: 'allow'` 才会启用；链接仍只接受 HTTP(S)、`mailto:`、`tel:` 和安全相对地址，未知协议与协议相对地址始终拒绝。内嵌图片、内部书签以及本地 `data:`/`blob:` 图片资源不受影响。

标准 renderer 会在挂载前净化 `rtf.js` 产生的 DOM。自定义 RTF 集成若直接消费 HTML，应先调用 `sanitizeFileViewerRtfHtml(document, markup, options)`；该边界与标准挂载使用同一链接策略和 DOMPurify 配置。严格 Trusted Types CSP 需允许 `file-viewer-document-sanitizer` 策略名。

## 嵌入 HTML

使用 `options.docx.renderAltChunks: false` 可以完全省略 DOCX 内嵌 HTML 部件，正文与普通内嵌图片不受影响。未指定或设为 `true` 时保留引擎原有沙箱渲染，不会开启脚本执行、同源权限或放宽外部链接/资源策略。该选项适用于 Worker 与主线程解析，不涉及旧二进制 DOC。

## 迁移说明

`@file-viewer/core` 已不再直接依赖 `@file-viewer/docx`、`@file-viewer/doc`、`rtf.js`、`linkedom` 或 `@xmldom/xmldom`。需要 Word 完整预览时，请安装本包并通过 `renderers` 传入，或使用 `@file-viewer/preset-all`。

## 打印页面

固定分页 DOCX 按每页原始纸张尺寸输出，支持横向分节和 A4／Letter 混排。
预览缩放不改变打印尺寸；通过具名 CSS 页面规则避免额外添加外层页边距，
文档本身的页边距保持不变。流式模式仍由浏览器分页，不按固定高度裁切。
打印驱动或打印对话框中的纸张设置仍可能覆盖浏览器提供的尺寸。
