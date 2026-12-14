# MSG regression fixture provenance

`msg-fixture.mjs` creates original, deterministic compound files in memory. It is not a renamed EML or a copy of a customer message. All identities use `example.test`; the 24 x 24 PNG is a generated solid-color image. The code and generated samples use this package's Apache-2.0 license.

The writer models the Microsoft MS-CFB and MS-OXMSG structures used by these regressions: v3/v4 sectors, FAT/DIFAT/MiniFAT, directory red-black trees, property streams, Unicode/ANSI strings, recipients, binary attachments and embedded message storages. Its RTF envelope helper models MS-OXRTFCP MELA/LZFu with CRC and end-of-stream reference. It is test-only, not a supported production MSG writer.

`msg.test.mjs` tests structural corruption, codepages, binary HTML, RTF decompression, metadata, exact attachment bytes and resource cleanup. The emitted ESM reader runs by default, including extraction and reparsing of an embedded MSG. The independent `@kenjiuno/msgreader` is a development-only reference. A separate Reader-shaped normalization fixture makes boundary behavior deterministic.

`verify-msg-browser.mjs` deliberately uses Reader/RTF API fixtures with real Chromium and the emitted email renderer. Screenshots show a synthetic UI regression, not an Outlook screenshot or a real-parser end-to-end capture. It verifies binary HTML presentation, CID raster decode, table layout, recipient groups, downloads, narrow layout, sandbox/CSP, body switching, races and disposal. No runtime network server or CDN is needed by this gate.

Required before declaring full integration verified: run `pnpm --filter @file-viewer/renderer-email verify:email` without `MSG_UNIT_ONLY`, build/type-check the actual package against workspace dependencies, and compare representative Outlook-produced messages and real RTF output where fidelity is claimed. Public or privately supplied real messages must retain their actual privacy restrictions; none are included here.

## Verification

```sh
pnpm --filter @file-viewer/renderer-email verify:email
pnpm exec playwright install chromium
pnpm --filter @file-viewer/renderer-email verify:msg:browser
```

The first command includes EML #232. `MSG_UNIT_ONLY=1` runs an offline subset and cannot qualify the parser. The browser fixture writes its report and screenshots to `output/msg-browser/`.

For the built Demo, run `node apps/viewer-demo/scripts/verify-msg-openpgp.mjs chromium` from the workspace root. The script also accepts `webkit` and `firefox`. It opens EML, MSG and synthetic OpenPGP files through the upload control, checks when the decoder tables and Worker load, and switches back to `sample.msg`. The OpenPGP cases check file classification. Use `pnpm --filter @file-viewer/renderer-signature verify:openpgp-runtime` for signature verification.

## Outlook MSG coverage

- Unicode and ANSI properties, Unicode `bodyHtml` and binary `html`. A BOM takes priority over HTML charset hints. RTF groups can switch code pages. The reader only loads single-byte tables for encodings the browser cannot decode directly, such as CP437.
- Subject, From, on-behalf-of Sender, separate To/Cc/Bcc, submission/delivery time, original transport headers and a clearly labeled metadata fallback for drafts.
- Switch between HTML, plain text and RTF. The HTML view preserves tables, authored styles and local CID/Content-Location raster images.
- MIME-aware attachment names, lazy binary extraction, downloads and nested MSG preview. Unknown sizes stay unknown until extraction.
- Body uses the available height until an attachment opens. Closing an attachment restores body space and keyboard focus. Pending views and owned object URLs are cleaned up on replacement, cancellation and unmount.
- Notices follow the viewer locale. Narrow-host layout and light/dark presentation are supported.

EML/MBOX use `postal-mime`. MBOX previews the first message and reports the count.
EML/MBOX parsing limits MIME nesting to 24 levels, combined MIME headers to 2 MiB and MIME parts to 10,000 including the root. The renderer uses postal-mime 4.2.1's bounded part counter and linear HTML-to-text conversion while retaining charset, unfolded-header and first-header semantics.

## Privacy, limits and compatibility

Email HTML is read-only in an empty-sandbox iframe. Sanitization and a restrictive CSP block scripts, forms, embedded documents, local paths, external stylesheets, fonts, tracking images and remote resource requests. Only owned local image resources and raster image data URLs are allowed. External hyperlinks are not activated. MSG, EML and MBOX use bounded data URLs for inline raster images so that they also work in opaque-origin WebViews.

The renderer allows up to 128 MiB per MSG file or attachment, 32 MiB of HTML or decompressed RTF, 32 MiB of eagerly extracted inline images, 1,024 attachments and 4,096 recipients per message, 32,768 CFB directory entries and 24 storage levels. HTML additionally bounds node count and serialized/inline expansion. Malformed, cyclic, truncated or excessive input fails explicitly. These tests cover selected defensive limits.

The renderer cannot decrypt S/MIME or IRM messages or verify their signatures. For protected messages, the viewer shows a notice and the available content. The preview covers email fields and excludes Outlook contacts, tasks, appointments, OLE activation and other application-specific MAPI properties. RTF fidelity depends on the installed RTF capability. Compare the actual file with Outlook when assessing layout differences.

## MSG 能力

- 支持 Unicode 和 ANSI 属性。二进制 HTML 正文优先识别 BOM，RTF 可在段内切换编码。浏览器无法直接解码 CP437 等旧编码时，才加载对应的单字节编码表。
- 主题、发件人、代发 Sender、独立的 To/Cc/Bcc、提交/投递时间、原始邮件头。草稿缺少邮件头时显示明确标识的元数据摘要。
- HTML、纯文本、RTF 正文切换，保留表格、作者样式和本地 CID/Content-Location 栅格图片。
- MIME、附件安全文件名、惰性二进制提取、原字节下载和内嵌 MSG 预览。未知大小在提取前显示未知，不误报为零字节。
- 未打开附件时正文占满可用高度。关闭附件恢复正文空间和键盘焦点。切换、取消、卸载会清理过期预览和资源 URL。
- 提示跟随预览器的语言设置，适配窄容器和明暗主题。

EML/MBOX 使用 `postal-mime`。MBOX 预览第一封邮件并提示邮件数量。
EML/MBOX 解析最多允许 24 层 MIME 嵌套、合计 2 MiB MIME 头和含根节点在内的 10,000 个 MIME part。使用 postal-mime 4.2.1 的 part 计数上限和线性 HTML 转文本处理，同时保留字符集、折叠邮件头和重复头取首值的语义。

## 隐私、限制与兼容性

HTML 正文位于空 sandbox iframe 内，通过净化和严格 CSP 禁止脚本、表单操作、嵌入文档、本地路径、外部样式、字体、追踪图片及远程资源请求。只允许本地持有的图片资源和栅格图片 data URL，外部超链接不激活。MSG、EML 和 MBOX 均使用有大小限制的 data URL 展示内嵌栅格图片，兼容不透明来源的 WebView。

MSG 原文件或单个附件上限为 128 MiB，HTML 或解压后的 RTF 32 MiB，提前解码的内嵌图片合计 32 MiB，每封邮件最多 1,024 个附件、4,096 个收件人，CFB 最多 32,768 个目录项、24 层存储。HTML 另有节点数量和序列化/内嵌资源膨胀上限。损坏、循环、截断或超限输入明确失败。这些防御性限制不代表完成了全面对抗性解析器审计。

**不实现 S/MIME/IRM 解密或签名验证。** 对受保护/签名邮件类型显示提示，仅展示可获得的内容。联系人、任务、日程、OLE 激活和全部 Outlook 专有 MAPI 属性不属于完整 Outlook 替代范围。富文本还原度受已安装 RTF 能力限制，未经真实文件对照不承诺与 Outlook 像素一致。
