# @file-viewer/renderer-image

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/image/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/image/README.zh-CN.md)

Standalone image renderer package for Flyfish File Viewer. It handles browser-side preview, lightbox viewing, and unified zoom for `png`, `jpg`, `webp`, `avif`, `gif`, `svg`, `tiff`, `ico`, `heic`, `heif`, `jxl`, and related image files.

TIFF opens the MIT-licensed UTIF.js decoder only after the format is selected. It supports CCITT Group 4 and vertically stacked multipage previews with group zoom, rotation, fit-width behavior, page status, and double-click or keyboard lightbox access. Source bytes, page count, dimensions, per-page pixels, and cumulative decoded pixels are bounded; page RGBA buffers are released after progressive conversion. Native PNG/JPEG/WEBP paths do not load the TIFF decoder.

## Usage

```ts
import { imageRenderer } from '@file-viewer/renderer-image'

const options = {
  builtinRenderers: 'none',
  renderers: [imageRenderer],
}
```

Or compose it through the full preset:

```ts
import { allRenderers } from '@file-viewer/preset-all'

const options = {
  builtinRenderers: 'none',
  renderers: allRenderers,
}
```

## Features

- Common image formats use native browser decoding without extra runtime work.
- HEIC/HEIF opens the first top-level image in a local module Worker. Serve its separate WASM next to the built Worker; it is not downloaded for PNG, JPEG or other ordinary images. The default preview is SDR.
- Rotates left or right in 90° steps and refits both the main view and lightbox without clipping.
- Includes lightbox viewing, unified zoom and view-state providers, a theme-aware background, and unmount cleanup.

## Migration Note

`@file-viewer/core` still keeps lightweight native image preview for browser-supported PNG / JPEG / SVG / WebP formats, but it does not install the HEIC codec by default. Install this package explicitly, or use `@file-viewer/preset-all`, when HEIC / HEIF conversion or the full standalone image renderer is required.

## Mouse drag panning

Set `image: { handTool: true }` in the viewer options to pan a zoomed image with the primary mouse button. The default is `false`. The setting applies to the core native-image path, this renderer and multipage TIFF. Both image edges remain reachable when zoomed.

TIFF page and lightbox previews disable native image dragging.

Ordinary image clicks and keyboard activation still open the lightbox (TIFF uses double-click or keyboard activation). A completed drag suppresses its accidental click. Controls, scrollbars and native touch scrolling/pinch retain their normal behavior; pointer cancellation, blur, source abort and unmount release the drag.

Legacy bundlers can use the same installed codec asset tree via `image.heicWorkerUrl` and `image.heicWorkerType: "classic"`; see the codec package for self-hosted installation. Modern bundlers use the default lazy module Worker.
