# @file-viewer/renderer-word

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/word/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/word/README.zh-CN.md)

Word and OpenDocument renderer package for Flyfish File Viewer. Standard/full includes DOCX/DOCM/DOTX/DOTM, legacy DOC/DOT, ODT, and ODP. RTF is enabled explicitly by `@file-viewer/capability-rtf`.

## Usage

```ts
import FileViewer from '@file-viewer/vue3'
import { wordRenderer } from '@file-viewer/renderer-word'

const options = {
  rendererMode: 'replace',
  renderers: wordRenderer,
}
```

You can compose it with other renderers:

```ts
import { wordRenderer } from '@file-viewer/renderer-word'
import { pdfRenderer } from '@file-viewer/renderer-pdf'
import { presentationRenderer } from '@file-viewer/renderer-presentation'

const options = {
  rendererMode: 'replace',
  renderers: [wordRenderer, pdfRenderer, presentationRenderer],
}
```

Use `@file-viewer/preset-all` when you want the same complete matrix as the official demo.

## Capabilities

- DOCX / DOCM / DOTX / DOTM use the self-maintained `@file-viewer/docx` engine with Worker parsing, continuous reading layout, cached TOC fields, async batched rendering, and a dark document surface that follows the viewer theme.
- Binary DOC / DOT files use `@file-viewer/doc`. Page navigation, zoom, print and HTML export use the section size, margins and content measured in the browser. Read `page` and `pageCount` from `viewer.getViewState()` or jump with `await viewer.applyViewState({ page: 3 })`. Page numbers start at 1. Set `options.docx.visualPagination` to `false` to split only at explicit breaks. Font differences can change line breaks and page counts compared with Word.
- With the RTF capability installed, RTF uses `rtf.js`; without it the viewer shows the exact CLI enablement command. ODT provides a structural text preview. ODP also renders text frames, master page backgrounds, common shapes and embedded images. Animation is not played.
- Use `options.onDocumentProperties(properties, source)` to read the title, author, timestamps and saved page and word counts for DOCX, DOCM, DOTX and DOTM, including files opened inside archives. Missing fields are omitted.
- The renderer reuses core search, zoom, print, export, lifecycle, and operation APIs.

The `docxjs` engine owns DOCX parsing, pagination, tab stops, drawing anchors,
VML text coordinates, merged-cell borders, page backgrounds and revision styles.
This package handles container fitting, interaction and output integration;
it does not rewrite generated document nodes to repair rendering or export.

Word 2003 XML detection checks the document root and its complete namespace;
HTML comments, embedded examples and namespace substrings do not change the
container type. DOCX Workers without bundled JSZip use same-origin HTTP(S) or
Blob library URLs and reject cross-origin URLs or URL credentials.

## Text Revisions

`options.docx.reviewMode` applies to DOC and DOCX: `all` (default) shows actual
insertions underlined and deletions struck through; `final` shows revised text,
and `original` shows text before those edits. Changing this option updates the
current preview without replacing the file. It does not accept/reject revisions
or rewrite the original bytes. Text revisions are not a claim of complete
Word review-history, formatting-change, or move-tracking support.

In DOCX preview, select a comment marker in `all` review mode to read its
contents. The `final` and `original` modes hide comment markers. Printing
and HTML export omit the comment overlays.

## Offline Assets

DOCX Worker defaults to viewer assets:

- `vendor/docx/docx.worker.js`
- `vendor/docx/jszip.min.js`

Override them for private deployments:

```ts
const options = {
  docx: {
    workerUrl: '/file-viewer/vendor/docx/docx.worker.js',
    workerJsZipUrl: '/file-viewer/vendor/docx/jszip.min.js',
  },
}
```

DOCX dark rendering follows `options.theme` by default: `dark` enables it, `light` disables it, and `system` follows the browser color scheme. Pass `options.docx.darkMode: true / false` when the host app needs a fixed result.

DOC, DOCX, and RTF external links and HTTP(S) image relationships are blocked by default. Enable them explicitly with `options.docx.externalLinkPolicy: 'allow'` and `options.docx.externalResourcePolicy: 'allow'`; links are still limited to HTTP(S), `mailto:`, `tel:`, and safe relative addresses. Unknown and protocol-relative schemes are always rejected. Embedded images, internal bookmarks, and local `data:`/`blob:` image resources remain available.

The standard renderer sanitizes the DOM produced by `rtf.js` before mounting it. Custom RTF integrations that consume HTML directly should first call `sanitizeFileViewerRtfHtml(document, markup, options)`; it uses the same link policy and DOMPurify boundary as the standard mount path. A strict Trusted Types CSP should allow the `file-viewer-document-sanitizer` policy name.

## Embedded HTML

Set `options.docx.renderAltChunks: false` to omit embedded HTML parts in DOCX. Normal document text and embedded images remain available. Omitting the option or setting it to `true` preserves the engine sandbox; it does not enable scripts or same-origin access, or relax external link/resource policies. The option applies to both Worker and main-thread parsing, not to binary DOC.

## Migration

`@file-viewer/core` no longer depends on `@file-viewer/docx`, `@file-viewer/doc`, `rtf.js`, `linkedom`, or `@xmldom/xmldom` directly. Install and pass this renderer for full Word preview, or use `@file-viewer/preset-all`.

## Print layout

Fixed-page DOCX output preserves each page's authored paper size, including
landscape sections and mixed A4/Letter documents. Preview zoom is not applied to
physical print dimensions. The browser receives named CSS page rules and zero
additional outer margins; the document's own margins remain intact. Flow mode
continues to use browser pagination rather than fixed-page clipping. Printer
drivers and print-dialog overrides can still change the final paper selection.
