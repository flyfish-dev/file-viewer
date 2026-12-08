---
description: "在浏览器里在线预览 docx、xlsx、pptx、pdf、ofd：纯前端渲染，不装插件、不依赖后端转换。给出各格式的渲染链路、接入代码、离线部署和已知边界。"
---

# 浏览器在线预览 docx / xlsx / pptx / pdf（不装插件、不依赖后端）

**一句话结论：** 安装一个框架组件包加 `@file-viewer/preset-office`，传入文件 `url` 或 `File`，Word、Excel、PowerPoint、PDF、OFD 都会在浏览器里直接渲染。文件不需要上传到转换服务，也不需要用户安装 Office 或浏览器插件。

## 各格式怎么渲染

| 你要预览的文件 | 扩展名 | 在浏览器里的渲染方式 |
| --- | --- | --- |
| Word | `docx`、`docm`、`dotx`、`dotm` | `@file-viewer/renderer-word` + 自研 `@file-viewer/docx` 引擎，Worker 解析，连续流式阅读 |
| Word 97-2003 | `doc`、`dot` | `@file-viewer/renderer-word` + `@file-viewer/doc` |
| Excel | `xlsx`、`xltx`，以及 `xls`、`xlsm`、`xlsb`、`csv`、`tsv`、`ods` 等兼容格式 | `@file-viewer/renderer-spreadsheet`，虚拟滚动，支持合并单元格和常见样式；CSV / TSV 自动识别 UTF-8、GBK、GB18030 |
| PowerPoint | `pptx` 等 OpenXML 格式 | `@file-viewer/renderer-presentation` + `@file-viewer/pptx`，Worker 渐进解析，按页输出 |
| PowerPoint 97-2003 | `ppt` | 独立的 `@file-viewer/ppt` 原生引擎，不会误走 PPTX 解析器 |
| PDF | `pdf` | 浏览器端 PDF 渲染，支持缩放、页侧边栏 / 目录、宽度自适应、打印；服务端支持 Range 时自动分片加载 |
| OFD | `ofd` | `@file-viewer/renderer-ofd`，浏览器端解析和渲染，vendor 随包离线分发 |

Word 以外的常见办公格式，包括 RTF 和 OpenDocument（`odt`、`odp`），也在 [支持格式](/zh/guide/formats) 里列出。

## 最短代码（Vue 3）

```bash
pnpm add @file-viewer/vue3 @file-viewer/preset-office
```

```vue
<script setup lang="ts">
import officePreset from '@file-viewer/preset-office'

const options = {
  preset: officePreset,
  rendererMode: 'replace',
  theme: 'light',
  toolbar: { position: 'bottom-right' }
}
</script>

<template>
  <div style="height: 100vh">
    <file-viewer url="/files/report.docx" :options="options" />
  </div>
</template>
```

`url` 换成 `report.xlsx`、`slides.pptx`、`contract.pdf` 即可，不用改代码。React、原生 JS 的写法见 [如何在自己的系统里嵌入文件预览](/zh/guide/embed-file-preview)。

## 只需要预览 docx，也可以直接用引擎

如果你只处理 Word，可以不装整个组件，直接用独立的 DOCX 引擎 `@file-viewer/docx`：

```bash
npm install @file-viewer/docx
```

```ts
import { renderAsync } from '@file-viewer/docx'

await renderAsync(fileOrArrayBuffer, container, null, {
  useWorker: true,
  workerUrl: new URL('@file-viewer/docx/worker', import.meta.url).toString(),
  awaitLayout: true
})
```

这是引擎自己的最小用法，来自 [@file-viewer/docx 的 README](https://github.com/flyfish-dev/docxjs)。它是独立的 DOCX 引擎，不是多格式组件；需要搜索、缩放、打印、多格式时用上面的组件。

## 内网 / 离线

预览运行时不会默认访问公共 CDN。Worker、WASM、字体等资源可以全部放在你自己的静态目录里：

- Vite 项目：注册 `@file-viewer/vite-plugin`，打开 `copyAssets: true`。
- 其他构建工具：运行一次 `npx --no-install file-viewer-copy-assets ./public/file-viewer`（Full 包自带该命令）。

详见 [发布与分发](/zh/guide/distribution)。

## 不支持或需要注意的地方

- 这是**只读预览**，不是编辑器。
- 纯前端渲染不承诺与 Microsoft Office / WPS 逐像素一致。仓库的 [方案对比](/zh/guide/compare) 写明：DOCX 当前偏流式阅读，Excel / PPTX 覆盖常见业务预览。合同、正式公文这类对版式要求极高的场景，请先用真实文件验证，必要时配合服务端转 PDF。
- 带密码加密的文件、字体缺失、超大文件都可能影响效果，见 [格式完整度](/zh/guide/format-fidelity)。
- `url` 必须能被浏览器直接访问，跨域文件需要服务端配置 CORS；需要登录态的文件请先在业务代码里取回 `Blob`，再连同文件名一起传入。

## 常见问题

### 浏览器里怎么在线预览 docx / xlsx / pptx？

安装 `@file-viewer/preset-office` 和你项目框架对应的组件包，把文件地址传给组件，见上面的代码。

### 能预览 pptx 吗？还原度怎么样？

可以。`pptx` 使用独立的 Worker 引擎按页渲染，支持缩放、打印和导出 HTML。复杂动画和特殊版式不承诺与 PowerPoint 完全一致，请用你自己的文件在 [在线演示](https://demo.file-viewer.app) 里验证。

### 能预览 OFD 吗？

可以，`ofd` 在 `preset-office` 里，浏览器端解析和渲染。

### 能预览压缩包里的文件吗？

可以。`zip`、`7z`、`rar`、`tar` 等压缩包先读目录，点击文件后按需解压，再交给对应格式的预览器。压缩包属于 `preset-engineering`，或直接使用 Full 包。

### 老的 .doc / .ppt 能预览吗？

可以。`doc` 走 `@file-viewer/doc`，二进制 `ppt` 走 `@file-viewer/ppt`。

## 相关页面

- [如何在自己的系统里嵌入文件预览](/zh/guide/embed-file-preview)
- [kkFileView 替代方案与选型](/zh/guide/kkfileview-alternative)
- [支持格式](/zh/guide/formats)
