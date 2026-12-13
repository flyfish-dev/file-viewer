# @file-viewer/renderer-eda

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/eda/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/eda/README.zh-CN.md)

浏览器内预览电路板图层、钻孔和刀路，也能检查 OrCAD / Allegro 元件库、GDSII 和 OASIS 版图。各类解析器按文件加载。

## 打开单个文件或整板压缩包

`file` 是用户选择的文件。预览 ZIP 时同时安装 `@file-viewer/renderer-archive`，并部署它的 Worker 和 WASM。工程预设已经包含这两个渲染器。

```ts
import { createViewer } from '@file-viewer/core'
import { archiveRenderer } from '@file-viewer/renderer-archive'
import { edaRenderer } from '@file-viewer/renderer-eda'

const viewer = createViewer(document.querySelector('#viewer')!, {
  options: {
    rendererMode: 'replace',
    renderers: [archiveRenderer, edaRenderer],
  },
})
await viewer.load({ file })
```

- 打开 Gerber 或 Excellon/XNC 可看单层。在 ZIP 里点选一层，再选择顶面或底面，才会读取同目录的其他图层。不同板子应分别放在不同目录。也可在 `createViewer` 的第二个参数中传 `relatedFiles: otherFiles`，把同一块板的其他 `File` 对象交给预览器。多个文件共用毫米坐标，底面左右翻转。
- ZIP 由压缩包渲染器打开。应在加载 ZIP 前注册自定义插件。要与内置扩展名共存，在自定义定义上设置 `selectionOnly: true`，让 `options.selectRenderer` 根据 `source.extension` 和 `parent?.rendererId` 选择它。
- 要在解压前识别整板 ZIP，可以在异步 `selectRenderer` 中用 `@file-viewer/core` 的 `listFileViewerZipEntries(source, { signal })` 查看目录。返回自有整板插件的定义 ID，或返回 `undefined` 保留压缩包预览。
- 单层最多 16 MiB。整板最多 64 层、合计 32 MiB，同时受压缩包预览限额约束。复杂度过高会停止预览。没有图形的图层会显示提示。
- G-code 支持直线、圆弧、英制与公制、相对与绝对坐标，以及按刀具分色。可切换平面与等轴测视图并隐藏空移。只作目视检查，回零位置按原点近似，不运行控制器宏、刀具补偿或加工循环。

## 能力边界

- `gds` 读取标准 GDSII record，提取 library、structure、boundary、path、text、sref/aref 和坐标边界；小文件生成 SVG 快速版图预览，元素较多时自动使用 `@file-viewer/eda-layout` 的 WebGL typed-array 批次和 canvas 渲染。
- `oas` / `oasis` 的可读文本版图夹具会生成 SVG 预览；真实 SEMI 二进制 OASIS 做安全二进制索引、可读字符串、结构候选和诊断，不虚标为完整几何渲染。
- `olb` / `dra` 使用 `cfb` 读取常见复合文档容器，展示结构树、对象候选、属性、可读字符串和诊断。
- `parseEdaFile()` 用于旧版图和元件库的结构检查。电路板与刀路通过 `edaRenderer` 预览。

## 迁移说明

`@file-viewer/core` 已不再内置 EDA renderer，也不再默认安装 `cfb`。需要 OLB / DRA / GDSII / OASIS 预览时，请显式安装本包，或使用 `@file-viewer/preset-all`。底层 `parseEdaFile()` 也从本包导出，适合业务侧做结构索引、诊断和后续自研 WASM 内核对接。

## 离线部署

当前 EDA renderer 没有额外 Worker/WASM 静态资产。GDSII 大图使用浏览器原生 WebGL canvas，不依赖公共 CDN；命中 OLB、DRA、GDSII 或 OASIS 格式时才加载 `cfb`、`@file-viewer/eda-layout`、`@file-viewer/eda-orcad` 和本包 UI 代码。
