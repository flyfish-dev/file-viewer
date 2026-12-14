# @file-viewer/renderer-email

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/email/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/email/README.zh-CN.md)

Preview `.eml`, `.msg` and the first message in `.mbox` in the browser. Pass a `File` or URL with its original filename.

```ts
import { emailRenderer } from '@file-viewer/renderer-email'

const options = { rendererMode: 'replace', renderers: [emailRenderer] }
```

Use the host’s `renderNestedBuffer` and add renderers for the attachment types you preview. Binary downloads preserve the original bytes. Embedded messages are exported as standalone MSG files.

## Rich-text Outlook messages

The full preset includes the Word renderer and RTF capability.

```ts
import allRenderers from '@file-viewer/preset-all'
const options = { preset: allRenderers }
```

For a selective integration, install `@file-viewer/renderer-word` and `@file-viewer/capability-rtf` alongside the email renderer.

```ts
import { emailRenderer } from '@file-viewer/renderer-email'
import { wordRenderer } from '@file-viewer/renderer-word'
import '@file-viewer/capability-rtf'

const options = {
  rendererMode: 'replace',
  renderers: [emailRenderer, wordRenderer],
}
```

Compressed RTF is decompressed locally. The viewer extracts embedded HTML when present and uses the nested RTF.js renderer for ordinary rich text. An email-only installation retains readable plain text with a notice when rich rendering is unavailable. Email RTF always blocks external resources and links, even when the host opts into them for other document types.

## Formats and limits

EML/MBOX use `postal-mime`. Only MSG loads the MAPI reader. It supports Unicode, ANSI, HTML, text, RTF, headers, recipients and inline images. Legacy code pages such as CP437 load on demand. Sandboxed HTML blocks remote images and scripts. No S/MIME or IRM decryption, signature verification or OLE activation.

MSG limits include 128 MiB per file or attachment, 32 MiB for HTML, expanded RTF or total inline images, 1,024 attachments and 4,096 recipients. The reader caps the CFB directory at 32,768 entries and 24 storage levels. MIME messages allow 24 levels, 2 MiB of combined headers and 10,000 parts.

See [coverage and verification](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/email/test/fixtures/README.md).
