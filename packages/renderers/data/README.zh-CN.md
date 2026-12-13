# @file-viewer/renderer-data

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/data/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/data/README.zh-CN.md)

Flyfish File Viewer 的独立数据资产 renderer 包。它承接 PSD、SQLite、Parquet、Avro、WASM、字体、AI/EPS、WebArchive 等非文档型数据资产预览，避免普通文档预览场景安装数据解析链路。

## 用法

```ts
import FileViewer from '@file-viewer/vue3'
import { dataRenderer } from '@file-viewer/renderer-data'

const options = {
  rendererMode: 'replace',
  renderers: dataRenderer,
}
```

也可以和其他 renderer 一起组合：

```ts
import { dataRenderer } from '@file-viewer/renderer-data'
import { textRenderer } from '@file-viewer/renderer-text'

const options = {
  rendererMode: 'replace',
  renderers: [dataRenderer, textRenderer],
}
```

## 离线资产

打开 SQLite 文件时才加载 `sql.js` 的浏览器运行时。随包安装的 `@file-viewer/assets-data` 包含 WASM 和许可证。使用 Vite 插件复制资源时选择 `sqlite`，手动部署时将该包的 `viewer/wasm/data/` 复制到站点的 `wasm/data/`，保留 `licenses/` 目录。默认地址为 `wasm/data/sql-wasm.wasm`，可用 `options.data.sqlWasmUrl` 指定自托管地址。

## 迁移说明

`@file-viewer/core` 已不再内置数据资产 renderer，也不再默认安装 `ag-psd`、`sql.js`、`hyparquet` 和 `avsc`。需要 PSD / SQLite / Parquet / Avro / WASM / 字体 / AI / EPS / WebArchive 预览时，请显式安装本包，或使用 `@file-viewer/preset-all` 聚合能力。

## 能力边界

- PSD 使用 `ag-psd` 读取画布和图层，支持图层选择显隐、重绘和统一缩放。
- 旧 PSD 路径默认限制解码缓冲区为 128 MiB，可通过正整数 `options.design.maxDecodedBytes` 调整，并跳过未使用的缩略图和关联文件数据。
- SQLite 使用 `sql.js` 读取表结构和首个表的示例数据。
- Parquet 使用 `hyparquet` 读取列式元数据和示例行。
- Avro 对象容器支持未压缩和 DEFLATE 两种编码。预览展示文件中的 schema 和前 30 条记录，解压后的数据上限为 32 MiB，无需开启 `unsafe-eval`。
- WASM 使用浏览器 `WebAssembly.Module` 安全读取 import/export 摘要。
- AI/EPS/WebArchive 等格式以摘要和可读文本片段安全展示，不执行脚本。
