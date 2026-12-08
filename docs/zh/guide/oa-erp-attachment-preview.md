---
description: "OA、ERP、工单系统附件在线预览方案：带登录态的文件怎么预览、预览加水印、控制下载和打印、内网离线部署、手机 H5 预览。纯前端，无需后端转码。"
---

# OA / ERP 附件在线预览：登录态、水印、权限和内网离线

**一句话结论：** 业务系统自己带着登录态把附件取回成 `Blob`，连同文件名交给预览组件；水印、下载 / 打印按钮权限都用组件的 `options` 控制；内网部署把 Worker、WASM、字体放在自己的静态目录。整个过程不需要转换后端。

## 1. 带登录态的附件怎么预览

附件下载接口需要 Cookie 或 Token 时，浏览器直接用 `url` 取文件可能拿不到。做法是先在业务代码里完成鉴权下载，再把二进制传给组件。传 `Blob` / `ArrayBuffer` 时必须同时传文件名，组件靠扩展名选渲染器。

React：

```tsx
import { useEffect, useState } from 'react'
import FileViewer, { type FileRef } from '@file-viewer/react'

export function PrivatePreview() {
  const [file, setFile] = useState<FileRef>()

  useEffect(() => {
    fetch('/api/files/contract', { credentials: 'include' })
      .then(response => response.blob())
      .then(setFile)
  }, [])

  return (
    <div style={{ height: '100vh' }}>
      <FileViewer file={file} name="contract.pdf" />
    </div>
  )
}
```

Vue 3 推荐包装成带扩展名的 `File`：

```ts
file.value = new File([blob], 'contract.pdf', { type: blob.type })
```

`file` 和 `url` 同时存在时 `file` 优先。

## 2. 预览水印

```vue
<file-viewer
  :url="url"
  :options="{
    theme: 'light',
    watermark: { text: '内部预览', opacity: 0.14 }
  }"
/>
```

开启水印后，打印输出会带上同一套水印样式。水印支持文字和图片，可调透明度、旋转角度和间距。

## 3. 控制下载、打印和导出

```ts
const options = {
  toolbar: {
    position: 'bottom-right',
    download: true,
    print: true,
    exportHtml: true,
    permissions: {
      print: canPrint
    }
  },
  async beforeOperation(context) {
    if (context.operation === 'print') {
      return await checkCanPrint(context.filename)
    }
    return true
  }
}
```

- `toolbar.permissions` 里设为 `false` 的操作，内置按钮和外部 API 调用都会被拦截。
- `options.beforeOperation` 是全局前置钩子，返回 `false` 就取消这次操作。
- `toolbar: false` 隐藏内置工具栏后，仍可以用 controller 上的下载、打印、缩放 API 做自己的按钮。

提醒：前端的水印和按钮权限只能提高门槛，不是安全边界。真正需要防泄露的文件，请在业务后端控制谁能拿到文件。

## 4. 内网、离线、私有化

- 预览运行时不默认访问公共 CDN，Worker、WASM、字体、vendor 资源都可以自托管。
- Vite：`fileViewerRenderers({ copyAssets: true })`；其他构建工具运行 `npx --no-install file-viewer-copy-assets ./public/file-viewer`。
- 也可以使用 Docker 镜像部署演示站，见 [Docker 部署](/zh/guide/docker)。
- 严格 CSP 下直接打印需要在 `frame-src` 中允许 `blob:`。

## 5. 手机 H5 / WebView

给承载容器设置稳定高度，例如 `height: 100dvh; min-height: 0`，工具栏放到右下角 `toolbar.position: 'bottom-right'`。React Native 不能直接运行 DOM 版组件，需要用 `WebView` 承载 H5 预览页。详见 [React 集成](/zh/guide/quickstart-react)。

## 6. 国产化格式

OA 里常见的 OFD（电子发票、公文）在 `@file-viewer/preset-office` 里，浏览器端解析渲染。

## 常见问题

### OA 系统的附件怎么在线预览？

用业务代码取回附件 `Blob`，传给预览组件；按上面的方式加水印和权限控制。

### 文件需要登录鉴权才能下载，前端怎么预览？

先带登录态取回文件，再传 `file` 和 `name`，见第 1 节。

### 预览时怎么加水印、禁止下载 / 打印？

用 `options.watermark` 加水印；用 `toolbar.permissions` 把 `download`、`print` 设为 `false`。注意这不是安全边界。

### 内网离线环境怎么做文件预览？

自托管运行时资源，见第 4 节。

### 带 `/download?id=123` 这种没有后缀的地址怎么预览？

先取回 `Blob`，再包装成带正确文件名的 `File`。

## 边界

只读预览。复杂 Word / Excel / PPT 的版式不承诺与 Office 逐像素一致，合同、公文这类强一致场景请先用真实文件验证，必要时配合服务端转 PDF，见 [kkFileView 替代方案与选型](/zh/guide/kkfileview-alternative)。

## 相关页面

- [如何在自己的系统里嵌入文件预览](/zh/guide/embed-file-preview)
- [浏览器在线预览 docx / xlsx / pptx / pdf](/zh/guide/browser-office-preview)
- [组件用法与参数](/zh/guide/usage)
