# @file-viewer/codec-heif

[English](./README.md) · [简体中文](./README.zh-CN.md)

单独可替换的 libheif 1.23.7 / libde265 1.0.15 WebAssembly 解码器，供 File Viewer 图片渲染器按需预览 HEIC/HEIF。包内包含一份独立 WASM、一份专用 Worker factory 和共用的 module/classic Worker，不内嵌重复二进制。不含预览界面、上传服务或外部 CDN 依赖。

现代构建工具可直接使用 @file-viewer/renderer-image，无需单独配置。旧框架或非打包环境应将 codec 运行文件和适用许可证部署在同源目录，保留相对目录结构。例如 Vue 2.6 + CLI 3 可设置 `image: { heicWorkerUrl: '/file-viewer/vendor/heif/worker/heicWorker.classic.js', heicWorkerType: 'classic' }`。浏览器的 CSP 必须允许 WebAssembly 编译。

低层 C/Embind API 保持类型声明和原生 WASM 字节不变；不再提供上游未声明且本渲染器不使用的 HeifImage、HeifDecoder 便捷封装。支持使用本地兼容解码器重建和替换，相关原文、确切上游版本及步骤见 `THIRD_PARTY_NOTICES.md`、`LICENSE` 和 `LICENSE.file-viewer.txt`。

对应源码采用独立完整归档分发。不可变 HTTPS 下载地址及 SHA-256 已记录在 THIRD_PARTY_NOTICES.md，并与实际发布的源码归档一致。
