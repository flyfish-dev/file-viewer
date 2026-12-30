# @file-viewer/renderer-image

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/image/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/image/README.zh-CN.md)

Flyfish File Viewer 的独立图片 renderer 包。它负责 `png`、`jpg`、`webp`、`avif`、`gif`、`svg`、`tiff`、`ico`、`heic`、`heif`、`jxl` 等图片类文件的浏览器端预览、灯箱查看和统一缩放。

TIFF 会在命中格式后按需加载 MIT 许可的 UTIF.js，支持 CCITT Group 4 和多页纵向预览，并提供整组缩放、旋转、适宽、页码状态与双击/键盘放大。解码前会限制源文件大小、页数、单页尺寸和累计像素，逐页转换后立即释放 RGBA 缓冲；普通 PNG/JPEG/WEBP 等路径不加载 TIFF 解码器。

## 使用

```ts
import { imageRenderer } from '@file-viewer/renderer-image'

const options = {
  builtinRenderers: 'none',
  renderers: [imageRenderer],
}
```

也可以通过全量 preset 自动装配：

```ts
import { allRenderers } from '@file-viewer/preset-all'

const options = {
  builtinRenderers: 'none',
  renderers: allRenderers,
}
```

## 能力

- 普通图片使用浏览器原生解码，不引入额外运行时。
- HEIC/HEIF 用本地 Worker 打开第一张主层级图片，默认预览 SDR。请把构建产出的 WASM 和 Worker 一起部署；打开 PNG、JPEG 等普通图片时不会下载解码器。
- 支持左右 90° 旋转；主视图和灯箱都会按旋转后的宽高重新适配，不裁切图片。
- 支持图片灯箱、统一缩放和 view-state provider、明暗主题背景和组件卸载清理。

## 迁移说明

`@file-viewer/core` 仍保留 PNG / JPEG / SVG / WebP 等浏览器原生图片的轻量预览，但不会默认安装 HEIC 解码器。需要 HEIC / HEIF 转换预览、或希望完全由独立图片 renderer 接管图片链路时，请显式安装本包，或直接使用 `@file-viewer/preset-all` 聚合能力。

## 鼠标手型拖拽

在查看器配置中设置 `image: { handTool: true }`，即可用鼠标主键拖动放大后超出容器的图片，默认 `false`。轻量内置图片、独立图片包与多页 TIFF 使用同一配置，放大后仍可滚动到图片两端。

TIFF 页面与灯箱预览会禁用浏览器原生拖图。

普通单击和键盘操作仍可打开大图，TIFF 保留双击和键盘打开方式；完成拖动时会抑制其意外单击。工具栏、滚动条及原生触摸滚动/捏合保持原有行为，取消指针、失焦、来源中止和卸载会释放拖动状态。

旧版构建器可通过同源资产安装后配置 `image.heicWorkerUrl` 与 `image.heicWorkerType: "classic"`；参考 codec 包完整安装说明。现代构建器默认按需打包模块 Worker。
