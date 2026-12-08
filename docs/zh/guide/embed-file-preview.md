---
description: "如何在自己的业务系统里嵌入文件预览：纯前端、无需后端转码。Vue3、React、原生 JS 三步接入，在浏览器里预览 Word、Excel、PPT、PDF，内网离线也能用。"
---

# 如何在自己的系统里嵌入文件预览（纯前端，无需后端）

**一句话结论：** 装一个组件包加一个 preset，给容器一个明确的高度，把文件 `url` 或 `File` 传进去，就能在浏览器里预览 Word、Excel、PPT、PDF 等附件。解析和渲染都在浏览器里完成，不需要部署转码服务，也不需要用户安装插件。

适合：企业后台、OA、ERP、知识库、工单系统、附件中心这类"用户点一下附件就想直接看"的页面。

## 三步接入

1. **选组件包。** 按项目框架选标准包：Vue 3 用 `@file-viewer/vue3`，React 用 `@file-viewer/react`，不用框架用 `@file-viewer/web`（Web Component）。
2. **选格式能力。** Word、Excel、PPT、PDF、OFD 这类办公附件用 `@file-viewer/preset-office`；只要图片、文本、音视频用 `@file-viewer/preset-lite`；图纸、压缩包等工程类附件用 `@file-viewer/preset-engineering`。
3. **传文件。** 传 `url`，或者传带文件名的 `File` / `Blob`，并给外层容器设置高度。

组件包本身很轻，只有当前框架的原生组件和基础能力。PDF、Office、CAD 等较重的渲染器按文件类型按需加载，不会一次性进入首屏。

## Vue 3

```bash
pnpm add @file-viewer/vue3 @file-viewer/preset-office
```

```ts
// main.ts
import { createApp } from 'vue'
import App from './App.vue'
import FileViewer from '@file-viewer/vue3'

createApp(App).use(FileViewer).mount('#app')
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
    <file-viewer url="/files/demo.docx" :options="options" />
  </div>
</template>
```

Vue 2.7 / 2.6 老项目用 `@file-viewer/vue2.7` / `@file-viewer/vue2.6`，options 和事件语义与 Vue 3 一致，见 [Vue2 集成](/zh/guide/quickstart-vue2)。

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
        options={{
          preset: officePreset,
          rendererMode: 'replace',
          theme: 'light',
          toolbar: { position: 'bottom-right' }
        }}
      />
    </div>
  )
}
```

React 16.8 / 17 使用 `@file-viewer/react-legacy`。详见 [React 集成](/zh/guide/quickstart-react)。

## 不用框架：原生 JS / Web Component

```bash
npm install @file-viewer/web @file-viewer/preset-office
```

```html
<flyfish-file-viewer
  id="viewer"
  src="/files/demo.pdf"
  filename="demo.pdf"
  locale="zh-CN"
  theme="light"
  style="display:block;height:720px"
></flyfish-file-viewer>
```

```ts
import { defineFileViewerElement } from '@file-viewer/web'
import officePreset from '@file-viewer/preset-office'

defineFileViewerElement()

const viewer = document.getElementById('viewer') as HTMLElement & { options: unknown }
viewer.options = { preset: officePreset, rendererMode: 'replace', theme: 'light' }
```

jQuery、Svelte 项目见 [生态组件总览](/zh/guide/ecosystem)；完整参数见 [纯 JS 集成](/zh/guide/quickstart-web)。

## 只想用一个 script 标签

没有构建工具的老页面，可以用 `@file-viewer/web-full` 的 CDN 入口。它自带完整格式能力，具体渲染器在命中文件类型时才异步加载：

```html
<div id="viewer" style="height:720px"></div>

<script src="https://unpkg.com/@file-viewer/web-full@latest/dist/flyfish-file-viewer-web-full.iife.js"></script>
<script>
  FlyfishFileViewerWebFull.mountViewer(document.getElementById('viewer'), {
    url: '/files/demo.pdf',
    options: { theme: 'light', toolbar: { position: 'bottom-right' } }
  })
</script>
```

内网或严格 CSP 环境不要依赖公网 CDN，把 `@file-viewer/web-full/dist` 整体部署到自己的静态目录即可，见 [发布与分发](/zh/guide/distribution)。

## 文件需要登录态才能下载怎么办

先由你的业务代码带着登录态把文件取回来，再把二进制交给预览组件。传 `Blob` / `ArrayBuffer` 时要同时传文件名，组件靠扩展名判断走哪条渲染链路：

```ts
const blob = await fetch('/api/files/contract', { credentials: 'include' }).then(res => res.blob())

const viewer = document.querySelector('flyfish-file-viewer')
viewer.file = blob
viewer.name = 'contract.pdf'
```

Vue 3 组件推荐包装成 `File`：`new File([blob], 'contract.pdf', { type: blob.type })`。详见 [OA / ERP 附件预览](/zh/guide/oa-erp-attachment-preview)。

## 常见问题

### 怎么在自己的系统里嵌入文件预览功能？

按上面三步：安装对应框架的标准包和一个 preset，传入 `url` 或 `File`，给容器设置高度。

### 有什么轻量的网页文件预览方案？

直接安装 `@file-viewer/vue3`、`@file-viewer/react`、`@file-viewer/web` 这类标准组件包是最轻的接入方式。它们不会默认带上 PDF、Office、CAD 等重型渲染依赖；你再按业务只装需要的 preset 或单个 renderer，例如只装 `@file-viewer/renderer-pdf`。

### 页面一片空白怎么办？

最常见的原因有三个：外层容器没有明确高度；传 `Blob` / `ArrayBuffer` 时没有同时传文件名；`url` 不能被浏览器直接访问或服务端没有配置 CORS。详见 [常见问题](/zh/guide/faq)。

### 带参数的下载地址识别不了格式怎么办？

预览器根据文件名扩展名选择渲染链路。像 `/download?id=123` 这种没有后缀的地址，建议先在业务侧取回 `Blob`，再包装成带正确文件名的 `File`。

### 需要后端转换吗？

内置渲染器不需要转换服务。需要长期归档固化为 PDF、批量转换、OCR 这类能力时，服务端转码仍然更合适，两者可以组合，见 [kkFileView 替代方案与选型](/zh/guide/kkfileview-alternative)。

## 边界

File Viewer 是只读预览组件，不是编辑器。复杂 Office 文档不承诺与原生软件逐像素一致，详见 [格式完整度](/zh/guide/format-fidelity) 和 [方案对比](/zh/guide/compare)。请用你自己的脱敏业务文件在 [在线演示](https://demo.file-viewer.app) 里验证。

## 相关页面

- [快速开始](/zh/guide/quickstart)
- [浏览器在线预览 docx / xlsx / pptx / pdf](/zh/guide/browser-office-preview)
- [kkFileView 替代方案与选型](/zh/guide/kkfileview-alternative)
- [OA / ERP 附件预览](/zh/guide/oa-erp-attachment-preview)
