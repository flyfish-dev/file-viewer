# @file-viewer/renderer-spreadsheet

[English](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/spreadsheet/README.md) · [简体中文](https://github.com/flyfish-dev/file-viewer/blob/main/packages/renderers/spreadsheet/README.zh-CN.md)

Standalone spreadsheet renderer package for Flyfish File Viewer. It is powered by `styled-exceljs` and `e-virt-table`, previews XLSX, XLSM, XLSB, XLS, CSV, TSV, ODS, FODS, Numbers, and compatible spreadsheet files in the browser, and resolves the optional worker URL through the File Viewer asset manifest for offline enterprise deployments.

## Usage

```ts
import FileViewer from '@file-viewer/vue3'
import { spreadsheetRenderer } from '@file-viewer/renderer-spreadsheet'

const options = {
  rendererMode: 'replace',
  renderers: spreadsheetRenderer,
}
```

You can also compose it with other renderer packages:

```ts
import { pdfRenderer } from '@file-viewer/renderer-pdf'
import { spreadsheetRenderer } from '@file-viewer/renderer-spreadsheet'

const options = {
  rendererMode: 'replace',
  renderers: [pdfRenderer, spreadsheetRenderer],
}
```

## Capabilities

- Supports `.xlsx`, `.xltx`, `.xlsm`, `.xlsb`, `.xls`, `.xlt`, `.xltm`, `.csv`, `.tsv`, `.ods`, `.fods`, and `.numbers`.
- CSV / TSV automatically detects UTF-8 (with or without BOM) and GBK / GB18030. For known inputs, set `options.spreadsheet.textEncoding` to `utf-8`, `gbk`, or `gb18030`.
- Defaults to `options.spreadsheet.worker: 'auto'`: small files keep the main-thread compatibility path, while files at or above `options.spreadsheet.workerAutoThreshold` (1MB by default) automatically try the static worker.
- Can force the static worker with `options.spreadsheet.worker: true`, disable auto worker with `worker: false`, and override custom static paths with `options.spreadsheet.workerUrl`.
- Supports multiple sheets, horizontally scrollable sheet tabs, merged cells, row and column sizing, borders, fills, alignment, text color, Office 365 and WPS in-cell images, workbook drawing images, double-click image previews, the global zoom provider, and optional header drag column resizing.
- TIFF drawings in XLSX files load the MIT-licensed UTIF.js decoder only when needed and are converted to PNG in the browser. Ordinary spreadsheets do not load the TIFF decoder.
- Uses virtual rendering for interaction. Host components usually hide full-document print for spreadsheets to avoid printing only the current viewport.
- XLSX previews keep the rows and columns saved in each worksheet’s frozen panes visible while scrolling.
- Open password-protected Excel files in place. The renderer supports OOXML Agile AES and Standard AES, plus BIFF8 RC4 CryptoAPI and ASCII-password XOR. AES and RC4 CryptoAPI require Web Crypto in a secure browser context.
- XLSX uses saved default and explicit column widths and point-based row heights. CSV/TSV retains content auto-fit and supports large decoded text without creating a second UTF-8 byte array.
- Column units follow the workbook's Normal style. SimSun/NSimSun digit advances are converted from points before rounding; unmeasured custom fonts retain the standard fallback, so exact geometry can depend on the font.

## XLSX display fidelity

The preview preserves each worksheet's saved gridline visibility independently of authored cell borders. Wrapped rich text with explicit line breaks keeps the font sizes and line heights of each run, including in merged cells. Explicit Simplified Chinese weekday formats and the built-in short date in a Simplified Chinese viewer are formatted without changing stored values.

Conditional display supports cell-value comparisons, a bounded subset of conditional expressions (including `AND`, `OR`, `ISBLANK`, `INT` and `WEEKDAY`), differential fills and positive data bars. Unsupported rules are not evaluated as arbitrary JavaScript or treated as a full Excel formula engine. Main-thread and Worker previews share the same logic; no remote resources are needed.

Large or unusually complex conditional-format metadata is deliberately optional in preview. When a rule cannot be evaluated within the preview limits, affected cells keep their values, base formatting and any already-known higher-priority styles; the preview does not guess what later rules would have done. A diagnostic is emitted at most once per workbook for those limits.

## Password-protected Excel files

Enter the workbook password in the preview. A wrong password can be retried, and cancelling offers a way to start again. The file is decrypted in memory in the selected parser, and downloads continue to return the original file. Reopening an encrypted workbook starts a new password request.

Set `options.spreadsheet.password` to supply a first attempt, or use `options.spreadsheet.requestPassword` to supply your own prompt. The callback receives `filename`, `attempt`, `reason` and an optional `error`. Return `null` or `undefined` to cancel. Extensible encryption, classic RC4 and BIFF before version 8 show an unsupported status.

## Fill the viewport for small Excel sheets

`options.spreadsheet.fillViewport` defaults to `true` for spreadsheet formats, including Excel and CSV / TSV. Small and empty sheets show blank column headers (A / B / …), row numbers and grid cells using the worksheet's default sizes. Padding recalculates on resize, zoom and sheet changes, stays virtual, and never stretches existing cells or changes workbook data. Set it to `false` to show only the used range.

```ts
const options = {
  rendererMode: 'replace',
  renderers: spreadsheetRenderer,
  spreadsheet: { fillViewport: false }, // Optional: show only the used range.
}
```

This changes only the display: workbook data, used range, original-file downloads/exports, search results and content counts remain unchanged.

## Row numbers and legacy record ordinals

The gutter now defaults to source row numbers: the header is row 1 and the next row is 2, matching A1 addresses such as `Sales!A2`. Previous versions guessed whether the first row was a field header and could leave its number blank. To keep that display explicitly, set:

```ts
const options = {
  spreadsheet: { rowNumberMode: 'legacy-records' },
}
```

`rowNumberMode: 'source'` is the default. In `legacy-records` mode, the gutter is headed `#` and shows record ordinals, **not source cell addresses**. The original heuristic skips numbering the first row only when there are at least two rows, no merged cells in the initially loaded window, enough nonempty text cells in the first row, and at least two values in the second. It can also treat ordinary all-text data or negative numeric text as a header; this opt-in mode preserves that behavior rather than claiming reliable header detection. Blank and hidden rows are not compacted. Merged cells in the initial window prevent the offset; merges loaded in later windows do not trigger renumbering.

Both modes retain every data row, including the first row. Search labels still use source A1 addresses, and public spreadsheet ranges remain zero-based source coordinates. Window loading, sheet switching, viewport padding and original-file downloads do not change these coordinates. This option changes only gutter display; use `source` when reading cell addresses.

## Offline Assets

The optional worker path is:

- `vendor/xlsx/sheet.worker.js`

For private deployments, override it with `options.spreadsheet.workerUrl`. The official Vite plugin and demo worker build script generate this file from this package's worker entry.

## Migration Note

Spreadsheet preview has moved completely out of `@file-viewer/core`. Core now only keeps the asset manifest, shared types, and a compatibility error message, and it no longer installs `styled-exceljs`, `e-virt-table`, or `tinycolor2` by default. Install this package and pass it through `renderers`, or use `@file-viewer/preset-all` for the complete spreadsheet experience.

## Formulas without saved results

Saved formula results, including zero, remain authoritative. When an exporter omits the saved result, the preview can recover local/cross-sheet references, ranges, arithmetic/comparisons, `IF`, `ROUND`, `ROW` and `SUM` with a bounded offline evaluator. Cell number formats are retained.

This is not a full Excel calculation engine. Cyclic, external, unsupported or over-budget formulas are displayed as their original `=formula` text instead of a fabricated zero. No JavaScript or remote formula resources are evaluated. Main-thread and Worker paths use the same recovery logic.

Self-hosted spreadsheet Workers: copy both `dist/worker/sheet.worker.js` and `dist/worker/sheet.codepages.js` into the same directory. The second file is fetched only for legacy DBF/BIFF workbooks and is not needed for XLSX, ODS or CSV.
