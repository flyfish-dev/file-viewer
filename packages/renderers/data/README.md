# @file-viewer/renderer-data

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/data/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/data/README.zh-CN.md)

Standalone data asset renderer for Flyfish File Viewer. It covers PSD, SQLite, Parquet, Avro, WASM, fonts, AI/EPS, WebArchive, and other non-document data assets without forcing regular document preview users to install data parsing dependencies.

## Usage

```ts
import FileViewer from '@file-viewer/vue3'
import { dataRenderer } from '@file-viewer/renderer-data'

const options = {
  rendererMode: 'replace',
  renderers: dataRenderer,
}
```

You can compose it with other renderers:

```ts
import { dataRenderer } from '@file-viewer/renderer-data'
import { textRenderer } from '@file-viewer/renderer-text'

const options = {
  rendererMode: 'replace',
  renderers: [dataRenderer, textRenderer],
}
```

## Offline Assets

The `sql.js` browser runtime loads when you open a SQLite file. Its WASM and licenses ship in the `@file-viewer/assets-data` dependency. Select `sqlite` when copying assets with the Vite plugin, or copy the pack’s `viewer/wasm/data/` directory, including `licenses/`, to `wasm/data/` on your site. The default URL is `wasm/data/sql-wasm.wasm`. Set `options.data.sqlWasmUrl` to use another self-hosted URL.

## Migration Notes

`@file-viewer/core` no longer bundles the data asset renderer and no longer installs `ag-psd`, `sql.js`, `hyparquet`, or `avsc` by default. Install this package explicitly, or use `@file-viewer/preset-all`, when you need PSD, SQLite, Parquet, Avro, WASM, font, AI, EPS, or WebArchive previews.

## Scope

- PSD uses `ag-psd` for canvas and layer previews with layer visibility toggles, redraw, and unified zoom.
- The legacy PSD path limits decoded buffers to 128 MiB by default, honors a positive integer `options.design.maxDecodedBytes`, and skips unused thumbnails and linked-file payloads.
- SQLite uses `sql.js` for table metadata and sample rows.
- Parquet uses `hyparquet` for column metadata and sample rows.
- Avro previews show the writer schema and up to 30 records from uncompressed or DEFLATE object containers. Decoded blocks are limited to 32 MiB in total. The reader does not require `unsafe-eval`.
- WASM uses browser `WebAssembly.Module` to inspect imports and exports safely.
- AI/EPS/WebArchive fall back to safe summaries and readable text snippets without executing scripts.
