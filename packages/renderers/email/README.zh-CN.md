# @file-viewer/renderer-email

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/email/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/email/README.zh-CN.md)

在浏览器预览 `.eml`、Outlook `.msg` 和 `.mbox` 的首封邮件。传入保留原文件名的 `File` 或 URL。

```ts
import { emailRenderer } from '@file-viewer/renderer-email'

const options = { rendererMode: 'replace', renderers: [emailRenderer] }
```

由宿主提供 `renderNestedBuffer`，按附件格式添加渲染器。下载保留二进制附件原字节，嵌套邮件导出为独立 MSG。

## Outlook 富文本正文

全量预设包含 Word 渲染器和 RTF 能力。

```ts
import allRenderers from '@file-viewer/preset-all'
const options = { preset: allRenderers }
```

按需接入时，同时安装 `@file-viewer/renderer-word` 和 `@file-viewer/capability-rtf`。

```ts
import { emailRenderer } from '@file-viewer/renderer-email'
import { wordRenderer } from '@file-viewer/renderer-word'
import '@file-viewer/capability-rtf'

const options = {
  rendererMode: 'replace',
  renderers: [emailRenderer, wordRenderer],
}
```

预览器在本地解压 RTF，提取内嵌 HTML，普通富文本交给 RTF.js 渲染。仅安装邮件渲染器时仍可阅读提取的纯文本。邮件 RTF 始终禁止外部资源和链接，不继承宿主针对其他文档开启的外链权限。

## 格式与限制

EML/MBOX 使用 `postal-mime`。仅 MSG 按需加载 MAPI 读取器，支持 Unicode、ANSI、HTML、纯文本、RTF、邮件头、收件人和内嵌图片。遇到 CP437 等旧编码才加载码表。HTML 沙箱禁止远程图片和脚本。不提供 S/MIME 或 IRM 解密、签名验证及 OLE 激活。

MSG 文件或单个附件限 128 MiB，HTML、解压后 RTF、内嵌图片总量各限 32 MiB，每封最多 1,024 个附件和 4,096 个收件人。CFB 最多 32,768 个目录项和 24 层存储。MIME 邮件最多 24 层、10,000 个部分，邮件头合计上限 2 MiB。

参见[覆盖范围与验证](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/email/test/fixtures/README.md)。
