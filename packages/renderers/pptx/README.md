# @file-viewer/pptx

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/pptx/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/pptx/README.zh-CN.md)

Native PPTX rendering engine extracted from Flyfish File Viewer. It is maintained as a standalone package so presentation rendering can evolve independently from framework adapters.

## Highlights

- Pure TypeScript/DOM API with no Vue, React, or iframe dependency.
- Web Worker based PPTX parsing with progressive slide output.
- Preserves the latest native Flyfish rendering path for themes, images, shapes, tables, text, and basic charts.
- Supports `fitMode`, `zoomPercent`, custom Worker URLs, and Worker factories for private deployment and strict CSP environments.
- Charts retain authored sizes and text styles through slideshow zoom. CJK labels use independent logical measurements; legends support bottom, right, top, top-right and left positions. Fonts must be installed or supplied by the host; unavailable fonts use browser fallbacks.

`resolvePptxPackageWorkerUrl()` lets integrations identify an emitted or directly served package Worker URL. It returns `undefined` when the location is not recognized, not as proof that a file is missing; integrations can then use their asset-copy strategy or explicit Worker configuration.

When `PptxViewer` is used directly, Vite or Webpack can serve a recognized package Worker; an unrecognized build never guesses an application-relative path. Angular, IIFE, offline static directories, and strict CSP deployments should use `file-viewer-copy-assets` or an explicit `workerUrl` so the final static origin serves the Worker reliably.

## Usage

```ts
import { PptxViewer } from '@file-viewer/pptx'

const buffer = await file.arrayBuffer()
const viewer = await PptxViewer.open(buffer, document.querySelector('#app')!, {
  fitMode: 'contain',
  zoomPercent: 100,
  onSlideRendered(index) {
    console.log('slide rendered', index)
  },
})

await viewer.setZoom(125)
viewer.destroy()
```

Most users should consume PPTX through `@file-viewer/core` or a standard framework package. The core package lazy-loads this renderer only when a presentation is opened.

## Slideshow

Call `viewer.enterPresentation()` to play a deck. Click or press the right arrow to advance through its animation steps. The left arrow goes back a step.

The player loads on demand when you start a slideshow with effects. It follows slide clicks, object clicks and timed steps. A shape can move along a curve, rotate and resize at the same time. Text can appear by paragraph, word or character.

Charts can reveal a series, a category or a single point when the slide specifies the steps. SmartArt can reveal a node with its label when the file includes the drawing and its links to the data.

Morph can move, resize and rotate objects, interpolate compatible shape outlines, or match words and characters. To pair two objects explicitly, give them the same unique name starting with `!!` on both slides.

Embedded GLB models can rotate, move and resize. For clips set to play automatically, the player follows the selected clip, delay, trim points and repeat count. Morph also interpolates the camera when adjacent slides share a model.

The 3D player ships with the package. You don’t need to install `three`. Slides without models skip the download. When self-hosting, deploy the lazy chunks emitted by your bundler. If WebGL 2, the model or the selected clip is unavailable, the viewer keeps the saved picture. It never fetches external model textures.

On phones with `OffscreenCanvas`, Morph can render a single model in a same-origin worker. If your site blocks this worker, the player draws on the main thread. You can keep your existing content security policy.

Background music can play across multiple slides. It stops when you leave the specified range or exit the slideshow. Your browser may require a click before it plays audio.

Page curls and folds wrap the slide around a moving surface. Honeycomb, Glitter, Vortex and Shred use fragments of both slides. If the browser blocks the textures, playback uses a simpler transition. Timing, particle paths, lighting, individual 3D model animations and custom formulas can differ from PowerPoint.

Embedded audio and video use the browser's codecs and controls. The player follows play, pause, mute and loop settings, including start and stop cues for transition sounds. Browsers may require a click for playback with sound. For missing or external media, the viewer shows the saved poster if available.

Set `playback.animations` or `playback.transitions` to `false` to disable either feature. Set `playback.autoAdvance: true` to follow slide timings. `playback.speed` accepts 0.25 to 4 (default 1) and leaves audio and video playback rates unchanged. Use `engineOptions.mediaProcess: false` for poster-only preview or `lazyMedia: true` to defer media preloading.

With the File Viewer components, pass the same playback settings through `options.presentation.pptxPlayback` and use `options.presentation.pptxMedia: false` for poster-only preview.
