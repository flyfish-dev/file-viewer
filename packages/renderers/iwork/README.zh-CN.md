# @file-viewer/renderer-iwork

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/iwork/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/iwork/README.zh-CN.md)

支持离线预览 Apple Pages、Numbers 和 Keynote 的现代 IWA 文件及 iWork ’09 XML/APXL 文件。暂不播放动画和转场，也不重新计算 Numbers 公式。内嵌的 Quick Look 预览仅用于加载中或解析失败时的回退。

默认在模块 Worker 中解析。自托管时，将 `dist/iwork.worker.js` 作为 JavaScript 文件提供，通过 `iwork.workerUrl` 指定地址。设置 `iwork.useWorker: false` 可在主线程按需解析。两种模式和 `@file-viewer/renderer-iwork/parser` 共用同一份解析代码。

`.pages`、`.numbers`、`.key` 已达到 stable 高保真代码门禁：’09、2013+ 与当前版本真实 fixture 均通过结构断言、真实浏览器 smoke 和 Apple 原生导出的固定字体像素差门禁。只有 typed 场景解析失败并进入通用 IWA 兜底时才标记为有限预览；实际公开发布状态以 npm、Release 和生产域名验收为准。
