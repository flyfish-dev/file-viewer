# @file-viewer/capability-text-tools

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/capabilities/text-tools/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/capabilities/text-tools/README.zh-CN.md)

导入后可左右比对 `.patch` 文件，查看 Git `.bundle` 和 `.bdl` 中的提交、文件树和文件内容。解压器只在打开 Git 包时加载。

预览会读取前 2,500 个对象，解压和还原增量对象的总量上限为 256 MiB。支持 SHA-1 和 SHA-256 仓库。缺少外部基础对象的增量包只能显示包内可还原的内容。
