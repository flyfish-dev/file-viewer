---
description: "在浏览器里预览 DWG、DXF、DWF 图纸：纯前端、无需安装 CAD 软件和插件。说明接入代码、WASM 资源自托管、内网部署、AGPL 许可证提醒和图纸预览的边界。"
---

# 浏览器预览 DWG / DXF 图纸（无需 CAD 软件和插件）

**一句话结论：** 安装 `@file-viewer/preset-engineering`（或单独安装 `@file-viewer/renderer-cad`），把 `.dwg`、`.dxf` 文件传给预览组件，就能在浏览器里打开图纸。DWG 在独立 Worker 里用 WebAssembly 解析，图纸文件不需要上传到转换服务。

适合：工程资料库、设计院附件中心、OA 里的图纸附件，用户只需要快速"看一眼"和初筛。

## 支持的图纸格式

`dwg`、`dxf`、`dwf`、`dwfx`、`xps`。

| 格式 | 解析方式 |
| --- | --- |
| DWG | Worker + LibreDWG WASM，在浏览器本地解析 |
| DXF | JavaScript 解析器 |
| DWF / DWFx / XPS | native `dwf-viewer` 渲染，支持 WebGL，必要时使用 WASM 回退 |

DWG / DXF 解析后使用 WebGL 渲染，浏览器不支持 WebGL 时回退到 Canvas2D。

## 接入代码

```bash
pnpm add @file-viewer/vue3 @file-viewer/renderer-cad
```

```ts
import { cadRenderer } from '@file-viewer/renderer-cad'

export const viewerOptions = {
  rendererMode: 'replace',
  renderers: cadRenderer,
  theme: 'light'
}
```

```vue
<div style="height: 100vh">
  <file-viewer url="/files/floor-plan.dwg" :options="viewerOptions" />
</div>
```

同一页还要预览 PDF 等其他格式时，把多个 renderer 放进数组：`renderers: [pdfRenderer, cadRenderer]`。想一次拿到工程类常见格式，用 `@file-viewer/preset-engineering`。

## 内网部署：WASM 资源

DWG 预览要用到 `wasm/cad/` 目录下的 `libredwg-web.js`、`libredwg-web.wasm`、`dwfv-render.wasm` 和 `dwg-worker.js`。内网或离线部署时：

- 确认这些文件能被静态服务直接访问。
- 确认网关没有把 `.wasm` 请求回退成 HTML。
- 路径不同时，用 `options.cad.wasmPath`、`options.cad.workerUrl`、`options.cad.dwfWasmUrl` 指向自托管地址。

资源复制方式见 [发布与分发](/zh/guide/distribution)。

## 许可证提醒（请务必阅读）

File Viewer 自有源码使用 Apache-2.0。但 DWG / DWF / DWFx 运行时（`@flyfish-dev/cad-viewer`、`dwf-viewer`）使用 **AGPL-3.0-only**。使用或分发 CAD 能力时需要遵守该许可证，商业项目请先评估。

## 边界

- 这是只读的图纸预览与初筛，不是 CAD 软件，不能编辑。
- 字体、线型、外部引用等细节可能与 AutoCAD 等桌面软件有差异。需要精确出图、测量或编辑的场景，请继续使用专业软件。详见 [格式完整度](/zh/guide/format-fidelity)。
- 请用你自己的脱敏图纸在 [在线演示](https://demo.file-viewer.app) 里验证。

## 常见问题

### 前端怎么预览 DWG 图纸？不想装 CAD 软件、不想装插件。

用上面的 `renderer-cad` 或 `preset-engineering`，浏览器本地解析，用户不需要安装任何软件。

### 图纸会被上传到服务器吗？

内置 CAD 渲染链路在浏览器里解析文件，不需要转换服务。文件从哪里来仍由你的业务系统决定，例如你自己的文件下载接口。

### DWG 预览为什么一直转圈或空白？

先检查 `wasm/cad/` 下的资源是否能被浏览器直接访问，`.wasm` 的 MIME 是否正确，以及网关是否把它们回退成了 HTML。

## 相关页面

- [浏览器在线预览 docx / xlsx / pptx / pdf](/zh/guide/browser-office-preview)
- [如何在自己的系统里嵌入文件预览](/zh/guide/embed-file-preview)
- [支持格式](/zh/guide/formats)
