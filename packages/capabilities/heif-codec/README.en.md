# @file-viewer/codec-heif

[English](./README.md) · [简体中文](./README.zh-CN.md)

A separately replaceable distribution of the libheif 1.23.7/libde265 1.0.15 WebAssembly decoder (native WASM unchanged, deterministic dedicated browser Worker script projection) used by the optional File Viewer image renderer. No embedded second binary or unused JavaScript-only decoder is shipped. It contains no application integration, viewer UI, public CDN dependency, or sample images.

See **THIRD_PARTY_NOTICES.md** for complete original notices, fixed source, reproducible upstream build and user replacement instructions. The factory is intended for dedicated browser Workers rather than Node or the main window; module and classic entries share identical codec/runtime assets. It exposes the declared low-level C/Embind interface; unused, untyped HeifImage and HeifDecoder convenience classes from upstream post.js are not part of this codec package. The application must ship the Worker and separate WASM as same-origin assets, and authorize WASM compilation in its CSP.

For legacy or non-bundled hosts, install the relative asset tree (including LICENSE, LICENSE.file-viewer.txt and THIRD_PARTY_NOTICES.md) under one same-origin directory. Configure `image: { heicWorkerUrl: '/file-viewer/vendor/heif/worker/heicWorker.classic.js', heicWorkerType: 'classic' }` for the self-hosted classic entry; an installed module entry uses heicWorker.js and type module. Modern bundlers can use the default image renderer without additional configuration.

Corresponding source: see the immutable public archive URL and SHA-256 in THIRD_PARTY_NOTICES.md. The corresponding source is distributed separately from this runtime package.
