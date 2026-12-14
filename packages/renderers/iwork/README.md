# @file-viewer/renderer-iwork

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/iwork/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/iwork/README.zh-CN.md)

Preview Apple Pages, Numbers and Keynote files offline, including modern IWA and iWork ’09 XML/APXL documents. Animations, transitions and Numbers formula recalculation are unsupported. Embedded Quick Look previews are used only while loading or if parsing fails.

Parsing runs in a module Worker by default. To self-host it, serve `dist/iwork.worker.js` with a JavaScript MIME type and set `iwork.workerUrl` to its URL. Set `iwork.useWorker: false` to parse on the main thread on demand. Both modes and `@file-viewer/renderer-iwork/parser` share one parser bundle.

`.pages`, `.numbers`, and `.key` meet the stable high-fidelity code gates. Real '09, 2013+, and current-version fixtures pass structural assertions, real-browser smoke, and fixed-font pixel-diff gates against Apple-native exports. Only the generic IWA fallback is labeled as a limited preview; npm, Release, and production-domain checks remain the authority for public release status.
