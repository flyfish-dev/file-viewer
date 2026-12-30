# Changelog

<div class="doc-kicker">Release history</div>

<p class="doc-lead">
  The notable user-facing changes shipped from the current File Viewer mainline. GitHub Releases remains the source for downloadable artifacts and immutable release notes.
</p>

## File Viewer v3.4.5

Source build 3.4.5. The independent Word engine `@file-viewer/docx@0.3.50` is available; File Viewer release assets are verified separately.

- Legacy DOC preserves authored sections and their running headers/footers even when measured pagination is explicitly disabled, without inventing page breaks for continuous, column, or malformed section records (#620).
- DOCX supports automatic measured page layout for documents whose referenced running stories contain page-sensitive fields, while honoring explicit pagination options. The next DOCX engine also improves table pagination refresh and paragraph-mark color handling (#620, #622, #629, #632).
- Spreadsheet previews distinguish a missing cell from explicit empty text, preserve date precision when the original numeric value can be proven, and recover supported uncached formulas with bounded evaluation. This is not a full Excel recalculation engine or a guarantee of large-workbook performance (#611, #621).
- ODP exposes authored slide titles and page navigation through the host's existing view-state contract (#603).
- Recover missing MSG code-page information using bounded, independent evidence for the corresponding property; explicit code pages remain authoritative. The original Office 2021 customer file is still needed to confirm the report (#600, #623).
- Add plain configuration files with `.cfg` and `.config` extensions to the existing source-text renderer (#633).
- Separate the HEIC/HEIF decoder into a locally loaded, replaceable codec with dedicated Worker/WASM boundaries. Preserve the existing bundle-size limits and corresponding-source obligations (#631).
- Simplify fabrication layer classification without changing its output, based on [@uriva's contribution in PR #635](https://github.com/flyfish-dev/file-viewer/pull/635).

Native CAD PRT remains unsupported; exact Office rendering depends on the native document, fonts and viewer environment. Publication and individual issue closure require separate evidence.

## File Viewer v3.4.4

See [GitHub Releases](https://github.com/flyfish-dev/file-viewer/releases/tag/v3.4.4) for the official packages and release assets. The independently released Word engine is `@file-viewer/docx@0.3.48`.

- Word: preserve page headers, footers and repeated table headings; improve section pagination and the large-table path. Restore supported legacy DOC header and footer content and positioned objects (#620, #622, #629).
- Excel: choose readable default text on dark backgrounds while retaining authored colors, respect conditional-format priority, and reduce unnecessary repaint work on large worksheets (#611, #621). Saved spreadsheet values and formulas still use the existing preview model, not a full Excel recalculation engine.
- Host navigation: expose authored PPT and PPTX slide titles and keep page/slide controls separate from animation stepping. Restore page count and navigation for the supported multi-page formats without changing the host's preview API (#603).
- PowerPoint: preserve embed/animation-step state, improve cover and chart first paint, and keep authored chart geometry and axes.
- Email: recover missing ANSI MSG code-page information only when lossless decoding is supported by corroborating RTF metadata; preserve explicit code-page precedence. Thanks to [@yuga-hashimoto's tests in PR #630](https://github.com/flyfish-dev/file-viewer/pull/630). The original customer MSG for #623 is still required to verify the report.
- Update the DOMPurify dependency cohort to 3.5.2. Keep the public source projection free of temporary review evidence and retain the CAD corresponding source needed for the current release, without removing historical release records.

Native CAD PRT and newer iPhone HDR HEIC support are not introduced by this update (#593, #631). Exact native Office pagination can also depend on the original application and font availability.

## File Viewer v3.4.3

File Viewer 3.4.3 is available. See the [release notes and downloads](https://github.com/flyfish-dev/file-viewer/releases/tag/v3.4.3).

- Spreadsheet previews respect each worksheet's saved gridline setting. Wrapped rich text keeps its run-level sizing in merged cells, and supported conditional formats include positive data bars. This is not a full Excel formula engine.
- A host toolbar can read the ready page, slide or sheet and set a one-based page number. In a PowerPoint presentation, moving to another slide remains separate from advancing an animation on the current slide.
- Legacy Word previews restore supported floating pictures at their saved page position, including pictures placed behind document text.
- Improve DOCX grouped drawings, fonts, and layered positioning with the same 0.3.47 engine in the main thread and a smaller offline Worker.
- Preserve authored PowerPoint chart axes, visibility, data labels, and plot geometry.
- Include registered preview formats in the Demo file picker and preserve literal local filenames.
- The upstream DOCX, CAD and DWF projects have released `@file-viewer/docx@0.3.47`, `@flyfish-dev/cad-viewer@0.8.6` and `dwf-viewer@0.6.9`, respectively. Those are separate package releases.

## File Viewer v3.4.2

- Embed a single PowerPoint slide in your own layout. Control slides and animation steps from your toolbar, keep two views in sync and decide which links can open.
- Reuse one PPTX document for the cover, outline and presentation. Static previews can skip audio and video.
- Restore regular text weight, Chinese font fallbacks, bullet points and vertical alignment in merged table cells. Internal slide links stay in the viewer.
- Show radar charts and pass radar, bubble, stock and 3D chart data to custom renderers. The built-in renderer projects 3D charts onto a flat view.
- Paginate legacy Word documents when the file has no saved page layout. Use the page controls to jump through long documents.

## File Viewer v3.4.1

- Step through animations, play embedded media and switch slides with transitions in PPTX presentation mode. Charts and 3D scenes load on demand. Complex 3D, particle and Morph effects can still differ from PowerPoint (#555).
- Keep text upright on rotated and flipped PowerPoint shapes (#569, #570). Restore master layouts in ODP slides and keep DOC text between table rows (#568).
- Read the title, author, page count and other properties saved in Word files with `onDocumentProperties` and `@file-viewer/docx@0.3.45` (#553).
- Restore embedded images and their positions in older XLS workbooks with `styled-exceljs@0.21.7`.
- Distinguish hidden CAD layers in light and dark themes (#572). Align complex SHX line patterns in Canvas and WebGL with `@flyfish-dev/cad-viewer@0.8.5`.
- Read OFD elements with a default XML namespace as well as a prefix (#567). Open MSG previews in Vite and Webpack without a CommonJS global (#563).
- Stop image fitting from oscillating when the container differs by one pixel (#554). Document a separate WebView entry for uni-app Android builds (#552).
- Preview Gerber layers, Excellon drill files and G-code toolpaths for visual inspection (#571). Let custom renderers inspect ZIP entry names before loading. Cancel pending choices when switching files or archive entries.
- Restore point clouds on Firefox when the GPU cannot link the scalar color lookup shader.
- Load PDF and Mermaid only when needed in Web Full. Render Mermaid blocks in Markdown and allow a failed lazy load to retry. Keep existing CAD asset paths without packing duplicate binaries in the copy tool.
- Remove duplicate Typst compiler downloads at install time. Keep each preview on its own asset URLs and report readiness only after the pages appear.

## File Viewer v3.4.0

- Choose an installed renderer for each document, including nested previews. Listen for readiness and later rendering errors. Strict TypeScript applications can use the official renderer plugins without a cast (#534, #545, #546).
- Correct DOCX list numbering and character spacing with `@file-viewer/docx@0.3.44` (#537, #538).
- Keep merged XLSX cells, comments, and borders aligned when a merged range crosses hidden columns or a frozen pane (#539, #540).
- Show sanitized inline SVG in HTML previews and recognize local filenames that contain `#`, `?`, or `%` (#541, #542).
- Update DOMPurify and review the dependency updates while preserving the Vue 2.6, Vue 2.7, and Vue 3 compatibility checks (#531–#533, #547).

## File Viewer v3.3.7

- Reuse Vite dependency lookups during configuration so large workspaces start faster with the same preview dependencies (#516).
- Keep Excel headers visible while scrolling in frozen panes, and open supported password-protected Excel sheets (#514, #518).
- Keep OFD files loaded in the demo iframe and preserve MathType formula layout in PPTX previews (#517, #519).
- Use `@file-viewer/docx@0.3.43` for the verified Word preview fixes (#520).

## File Viewer v3.3.4 — Unreleased

Release preparation; npm publication and deployment are pending.

- Update UI labels in place across seven supported languages in the shared viewer and nested previews. Preserve document content, reading position, selection and media state, release retired label subscriptions, and ignore late asynchronous results.
- Complete bundled PDF and PPT assets when Full imperative `load` or `update` receives partial options, preserving source-only delegation and asynchronous errors.
- Restore matching PDF.js annotation-layer styles for links, form widgets and comment popups.
- Improve PPTX chart axis-label height and measure text using loaded fonts, retaining authored styles and discarding stale chart work.
- Keep signature details within the host viewer, preserve focus and reading position, and bound long certificate and validation-detail lists.
- Preserve meaningful spreadsheet source ranges and drawing anchors, size wrapped rows, and provide comment/thread previews with keyboard navigation and localized timestamps.
- Respect inherited OFD drawing parameters and explicit text fill/stroke flags. Track the active page through nested scrolling containers.
- Add bounded optional textbox, anchor and section metadata to legacy DOC parsing while retaining the existing linear content view.

Planned cohort: 88 mainline packages at `3.3.4` and `msdoc-viewer@0.2.16` (89 targets). Vue 2.6/2.7 and existing Full package compatibility remain supported.

Known limits: DOCX [#459](https://github.com/flyfish-dev/file-viewer/issues/459) remains unresolved. [#461](https://github.com/flyfish-dev/file-viewer/issues/461) adds metadata only; floating textbox placement, wrap exclusion and Word-compatible pagination remain unsupported.

## File Viewer v3.3.3 — 2026-10-31

- Upgrade binary PPT/POT to the compiled Apache-2.0 `@file-viewer/ppt@1.0.2` TypeScript engine. Full packages, Vite and the copy-assets CLI ship its matching local module and parsing Worker, without native WASM or bundled fonts. The engine source remains private; prior native releases retain their own terms.
- Strip trailing NUL padding in metadata, headers, WordArt and vector text with a linear scan, avoiding quadratic processing of malformed strings while preserving existing text and rendering results.
- Align all 89 release targets and their offline assets, retaining the published PDF 3.3.2 fixes and existing Vue 2.6/2.7 support.

Version composition: 88 mainline packages at `3.3.3` and `msdoc-viewer@0.2.15`.

## File Viewer v3.3.1

- Fix large CSV/TSV parsing without allocating a second UTF-8 array (#426). The reporter's 155 MB CSV passes real Worker and main-thread previews.
- Preserve worksheet default widths and convert saved row heights from points to CSS pixels. Merged notes no longer stretch the first column (#203).
- Preserve PPTX chart sizes through slideshow zoom, apply authored text styles, measure CJK labels independently of CSS scaling, support all five legend positions and clear old chart queues between documents (#385).
- Show feedback while downloading URL sources across standard component entries (#423), retain isolated email inline images, and keep spreadsheet point sizes correct.
- Clarify npm setup and support links, and include the Flutter preview documentation. Vue 2.6/2.7 remain supported.

Version composition: 88 mainline packages at `3.3.1` and `msdoc-viewer@0.2.14` (89 targets).

## File Viewer v3.3.0 — 2026-10-27

- Respect shared PDF URL streaming policy across standard component entries, including signed URLs, same-URL option changes and buffered single downloads (#418). Expose PDF.js stream/auto-fetch controls for demanded ranges.
- Adopt the published `@file-viewer/docx@0.3.39` engine for DrawingML source-rectangle cropping and bounded inline-picture pagination (#413). Normal pictures keep their dimensions when continuous sections move onto a fresh page. Main-thread and offline Worker assets use the same engine.
- Ignore ghost spreadsheet formatting without discarding distant real cells, formulas, merges or drawings (#405). Recover supported formulas without cached results using a bounded offline evaluator (#414); errors and unsupported formulas remain unavailable rather than becoming fabricated values. Preserve cached values, Excel boolean concatenation and error-domain behavior.
- Restore visible native PDF text selection after pointer release (#416), and keep zoom buttons in place at their limits (#398). `pdf.zoomToolbar: false` hides only the PDF zoom group. This does not establish the cause of the separate, unavailable Chinese-PDF report.
- Add opt-in `image.handTool` panning with pointer cancellation and cleanup (#392). Keep the default image behavior and keyboard controls.
- Read authoritative LAS GeoKey/WKT metadata and support explicit `giro3d.sources.las.sourceCrs` for files with ambiguous citation-only metadata (#406). The original Palac_Moszna LAZ renders with explicit CRS; automatic inference from its citation text is not claimed.
- Retain the white DOCX paper fix (#415), Vue 2.6/2.7 compatibility, complete public source, contributor credit and the existing Full-package capabilities. Asset staging checks continue to require matching Worker bytes and retained license notices.

Release composition: 88 mainline packages at `3.3.0` and `msdoc-viewer@0.2.13` (89 targets). The independently versioned engines are `@file-viewer/docx@0.3.39` and `styled-exceljs@0.21.6`. The separate supporter PDF report remains unverified without its original file and exact old/new versions.

## v3.1.2 - EPUB and Patch fixes, opt-in BPMN and XML views

- Fixed #300: EPUB orientation follows the stable reader viewport instead of transient toolbar measurements, preventing repeated layout changes. Verified with the reporter's file and browser regression.
- Fixed #304: side-by-side Patch previews keep matched rows aligned and compact, with a fixture that preserves valid patch syntax.
- Added opt-in BPMN diagrams (#297) and XML XSD validation and XSLT document views (#305). Ordinary XML stays on the text path; existing Full packages do not acquire the optional engines. The Demo includes working samples.
- Carried forward ZIP security fixes, IDML runtime assets, and dependency updates while keeping Vue 2.6/2.7 and existing Full behavior available.

This release contains 89 npm targets: 88 mainline packages at `3.1.2` and `msdoc-viewer` at `0.2.9`. DOCX remains at `0.3.32` and styled-exceljs at `0.21.6`. Issues #227, #248, and #269 still lack their reporter files and are not claimed as verified fixes.

## v3.0.3 - Word revisions, browser integration, and mobile PDF fixes

- MapLibre 6.4.1 fixes the attribution HTML sanitizer bypass. Its worker stays bundled locally and survives map recreation. Update js-yaml, sharp and Vitest security versions; replace the unused Browserify toolchain with the specific build shims it supplied.
- Standard preview packages pin JSZip 3.10.2 for cross-realm binary inputs and consistent build/cold-install behavior.
- Core and renderers pin DOMPurify 3.4.15 for its XML sanitization hardening, avoiding duplicate cold-install versions without increasing size budgets.
- Demo toolbar hover no longer changes the document inset or CAD export dimensions.
- DOC preserves insertion/deletion records, paragraph marks and soft breaks. Word review modes switch without selecting the file again. Correct DOC line-spacing units and font slots restore the supplied sales contract without inventing revision marks.
- Resized spreadsheet columns now scale and survive sheet changes. Offscreen search covers real XLS input, distant columns and merged cells. CFB recovery skips only unused broken MiniFAT chains; required workbook data is still validated.
- iPhone Safari PDF navigation recovers after search and keyboard dismissal. Canceled PDF startup no longer leaves an unhandled Worker rejection.
- Vue CLI/Webpack, Angular and nested Vite integrations use the correct browser entries and local PPTX Workers. Explicit asset paths retain priority. New AMD entries support RequireJS without changing the host's `define` or relying on a CDN.
- HTML offers static preview and exact source views without running scripts or external requests. OFD resolves declared resources and namespaces and rejects invalid required pages without hanging. CAD adds permission-aware, watermarked PNG/JPEG view downloads and corrects DXF LINE and DWF/DWFx contrast.
- PDF runtime patches carry verifiable source hashes; CHM, Adobe and Illustrator security fixes are reflected in distributed Workers. Independent component source builds include their required inputs, and publication resumes by dependency layer with integrity checks.

The mainline target is `3.0.3` for 87 packages; `msdoc-viewer` advances to `0.2.6`. Upstream engines are DOCX `0.3.31`, styled-exceljs `0.21.6`, CAD `0.8.2` and DWF `0.6.7`. Vue 2.6/2.7 and existing Full capabilities remain supported; pako 3 stays deferred. This patch also includes the HTML views, AMD entry and CAD image-download features.

The private XLS from #227, the deletion-revision file behind the #236 screenshot and the historical #57 OFD remain unavailable. Constructed fixtures and the supplied contract do not establish those originals as fixed.

## v3.0.2 — Corrected patch release for spreadsheet search, DOCX shapes, and CAD monochrome output

This release supersedes 3.0.1. npm does not allow replacing packages that already have dependents, so the published 3.0.1 line cannot be completely retracted; affected 3.0.1 packages are deprecated after 3.0.2 is published.

### Issue fixes and regression coverage

- Fixed #247: spreadsheet search now searches parsed workbook cells outside the current virtual window, loads the target window, and jumps to the matching cell. The real `apps/viewer-demo/public/example/excel.xls` sample passes the browser regression.
- Fixed #250 by upgrading `@file-viewer/docx` to `0.3.29`, which corrects page-relative positioning for floating shapes. The reporter's `test.docx` was rendered locally with the shape content in the expected positions.
- Completed #213/#245: the CAD monochrome policy is preserved from DWF through the CAD renderer and HTML/Print output without mutating source data. The real DWF regression passes.
- Re-ran the #242 Vite/PDF CJK asset boundary, the #232 `postal-mime@3.0.0` EML parser cases, and the Vue 2.6 CLI 3 Office sample. Vue 2 remains in the release gate.

### Safe dependency updates

- Adopted the safe Dependabot subset: `pako@2.2.0`, `proj4@2.22.0`, `vite-plugin-dts@5.1.0`, `cnfast@0.2.0`, and `prettier@3.9.6`.
- pako 3 remains deferred because DICOM `Inflate` error/message semantics are consumed by `packages/renderers/dicom/src/inspect.ts`. Next 16.3.4 remains excluded because its `sharp-libvips` dependency fails the repository's LGPL license gate.

### Release composition

The frozen release contains 88 npm targets from one commit: 87 mainline packages at `3.0.2` and the historical `msdoc-viewer` alias at `0.2.5`. External engines remain `@file-viewer/docx@0.3.29` and `styled-exceljs@0.21.4`.

## v3.0.1 — Host peer frameworks, PDF CJK fallback, and EML header correctness

### Readable text previews

- Added opt-in readable text previews (#235): logical-line wrapping works in regular and bounded virtual views, while structured files can use lazily loaded Prettier parser chunks with an explicit formatted-preview badge and original-source switch. The formatting byte limit is independent from large-text rendering, and original download bytes remain authoritative.

### CLI reliability and interaction

- Replaced free-form format/capability entry in the interactive create/add wizard with checkbox-style renderer and format-family rows. Capabilities included by the selected profile are visibly preselected and retained, while optional rows support individual numbers, ranges, select-all, and clear-extra commands.
- Generated Vite 8 projects now declare and preflight Node `^20.19.0 || >=22.12.0` before `dev` or `build`, producing an actionable upgrade message on unsupported runtimes. Web Component events are created from the element's owning document realm with a compatibility fallback when global `CustomEvent` is unavailable.

### New format renderers

- Added `@file-viewer/renderer-chm`: offline in-browser CHM help reading with a Rust/WASM unpacker and a sandboxed reader for table of contents, articles, and images. Nothing leaves the browser.
- Added `@file-viewer/renderer-design`: offline Adobe design preview covering PSD/PSB layers, Illustrator native PGF and PDF-compatible surfaces, IDML/ICML/INX, INDD/XD, modern XFL animation, and swatch, brush, and resource files. It ships as an explicit opt-in package whose Worker, WASM, and font assets can be self-hosted.

### PDF

- Fixed the 3.0 packaging failure reported in #242 (Vite 8 + pnpm 11 + Node 22): `@file-viewer/vite-plugin` has treated pdf assets as required since 2.4, and 2.4 passed because `@fontsource-variable/noto-sans-sc` was then a runtime dependency of `@file-viewer/renderer-pdf`. 3.0.0 moved that font to devDependencies, so an installed app had no font source to copy and the missing required asset aborted `vite build`, which made rolling back to 2.4 look like the fix. In 3.0.1 the presets that activate the pdf renderer own the font source (`preset-office` and `preset-all` declare the font package, `preset-standard` takes it from `@file-viewer/assets-standard`), the published `@file-viewer/renderer-pdf` tarball carries no font copy, and when no font source resolves the asset is optional, so the build logs a warning instead of failing and PDF rendering keeps relying on the fonts embedded in each document. The #242 and profile gates keep that ownership and optionality from drifting back.

### Email

- Raised the EML parsing baseline to postal-mime `3.0.0` (#232): parts without a declared charset fall back to the header encoding, folded RFC 5322 headers unfold completely, repeated headers resolve first-wins, and `to`/`cc`/`bcc` keep their original order.

### Ecosystem package installation

- `@file-viewer/vue3` no longer installs the host framework: `vue` moved to `peerDependencies: ">=3.3 <4"`, matching the Vue 2.6, Vue 2.7, React, React Legacy, Svelte, and jQuery packages, and the build-time icon library moved to devDependencies so the only runtime dependency is `@file-viewer/core`. Applications pinned to a Vue version outside the old `^3.5.35` range previously received a second Vue copy and crashed on mount with `Cannot read properties of null (reading 'refs')`.
- Added a host runtime contract gate: ecosystem components may only install File Viewer packages at runtime, must declare their host framework as a peer, and must keep the three Vue release lines disjoint. A cold-install check now compares resolved host framework paths immediately after install and fails with the duplicated copies listed instead of surfacing as a browser timeout.
- The `msdoc-viewer` compatibility alias moved to `0.2.5` so it follows the 3.0.1 `@file-viewer/doc` line: the alias ships the Word renderer version it resolves to, and a frozen alias could no longer be published twice. This release freezes 88 npm targets: 87 mainline packages on `3.0.1` and the `msdoc-viewer` alias on `0.2.5`.

### Dependency security

- The XMind parsing path no longer resolves `@xmldom/xmldom` 0.9.10, whose six advisories are reachable from `DOMParser.parseFromString` while previewing an untrusted file; a dependency override keeps the whole graph on 0.9.12, and the public boundary check verifies the override really lands (#246).

## v3.0.0 — Modular CLI, opt-in specialist formats, and security gates

Released August 27, 2026.

- Added `@file-viewer/cli`, `file-viewer-cli`, and `create-file-viewer` for new projects and existing `package.json` applications. It detects frameworks and build systems, selects framework versions, formats, presets, and assets, and supports npm, pnpm, Yarn, Bun, credential-free private registries, and integrity-checked offline tgz preparation.
- Made `standard` the recommended common-format profile without changing the eight published Full contracts. Existing `*-full` packages keep their `preset-all` format matrix, APIs, and same-version offline assets. Explicit CLI `full` selection adds later specialist capabilities after showing their size, runtime, and license boundaries.
- Kept DICOM and digital-signature containers out of unchanged Full dependencies. The optional DICOM renderer covers bounded local single-file, single-frame, and multi-frame preview for uncompressed, JPEG Lossless, JPEG-LS, and JPEG 2000 Lossless fixtures; it is not a diagnostic, PACS/DICOMweb, or multi-file-series viewer (#210).
- Added an optional signature and evidence-container renderer for bounded CMS/CAdES, RFC 3161/5544, ASiC-S/E, RFC 4998, JWS, and public OpenPGP material. It uses a permissively licensed rPGP Worker/WASM path, contains no LGPL source, and reports parsing, digest/signature checks, trust, and legal validity as separate concepts (#206).
- Fixed the reporter's five-slide PPTX layout sample, including DrawingML table bounds and insets, horizontal SmartArt text, complex shape geometry, and the PPTX Worker in Chromium, Firefox, and WebKit (#200).
- Restored the reporter's Excel table theme, header, and alternating-row styles, and kept resized column widths across sheet switches. Invalid merge metadata and stable Office width handling received matching regressions (#211/#203).
- Added nested email-attachment preview across React, React Full, React Legacy, and React Legacy Full, with malicious filename, buffer replacement, unmount, Worker, and Object URL cleanup coverage (#212).
- Re-ran the #178 Office 365/WPS in-cell image, floating drawing, TIFF, Worker transfer, double-click lightbox, and optional column-resizing suite.
- Hardened document-generated HTML/DOM boundaries for DOC, RTF, PPTX, Markdown, Mermaid, Drawing, PlantUML, and Typst. External links remain blocked by default; CSP and Trusted Types gates pass in Chromium, Firefox, and WebKit.
- Froze 84 npm targets: 83 mainline packages use 3.0.0, while the historical `msdoc-viewer` compatibility package uses 0.2.4. The external maintained engines are pinned to `@file-viewer/docx@0.3.28` and `styled-exceljs@0.21.4`.
- The release promotes only the exact tarballs produced by the frozen commit after builds, tests, security gates, cold installs, browser matrices, and `npm publish --dry-run`. Publishing does not rebuild or invent another stable version.

## v2.4.0 — Unified versions and frozen release candidates

Released August 25, 2026.

- Unified the root, GitHub Release, and 56 regular npm packages at 2.4.0. The historical `msdoc-viewer` compatibility package uses 0.2.3.
- Updated the Spreadsheet and iWork paths to `styled-exceljs@0.21.3`, including prototype-safe worksheet maps, bounded XML/tag handling, and safe serialization of document-provided HTML, CSS, links, images, and attributes.
- Re-ran the #178 Office 365/WPS in-cell image, floating drawing, TIFF, Worker transfer, double-click lightbox, and optional column-resizing regressions. Version unification does not remove Excel column resizing.
- Stable publishing now promotes the exact tarballs that passed the full build, cold-install, and npm dry-run rehearsal. A receipt pins the source commit, package set, byte sizes, and SHA-512 hashes; the publish command never rebuilds them.

## v2.3.2 — Multipage TIFF and Vite 8 chunking

Released August 24, 2026.

- Added a TIFF-only lazy UTIF.js path for CCITT Group 4 and bounded multipage rendering, with shared zoom, rotation, fit width, page state, and double-click or keyboard lightbox access (#208).
- Limited encoded bytes, page count, dimensions, per-page pixels, and cumulative decoded pixels; progressive page conversion releases RGBA data and Object URLs without changing native PNG/JPEG/WEBP loading.
- Switched Vite 8 projects to Rolldown `codeSplitting.groups` while retaining Rollup `manualChunks` on Vite 5–7 and preserving user groups, priorities, array outputs, and disabled code splitting (#209).
- Re-ran the original #178 Office 365/WPS in-cell-image workbook through main-thread, Worker, TIFF drawing, and lightbox paths without removing Excel column resizing.
- Published `@file-viewer/renderer-image@2.3.1`, `@file-viewer/vite-plugin@2.3.3`, `@file-viewer/preset-lite@2.3.1`, and the unified 2.3.6 All/Full/copy-assets line. This release includes every v2.3.1 security correction.

## v2.3.1 — Legacy DOC rendering security

Released August 24, 2026.

- Encoded document-provided font names and generated attributes in the legacy DOC HTML API.
- Blocked external DOC links by default. Internal bookmarks remain available; explicit opt-in permits only HTTP(S), email, telephone, and safe relative links.
- Sanitized DOC markup again at the mount boundary with DOMPurify 3.4.13 and inserted renderer CSS through `textContent`.
- Kept the sanitizer in the DOC lazy path. Its minified gzip size is 10,923 bytes and a 15 KiB release gate prevents unbounded growth.
- Published `@file-viewer/doc@2.3.1`, `msdoc-viewer@0.2.2`, `@file-viewer/renderer-word@2.3.2`, and the 2.3.4 Office/Full/copy-assets patch line.

## v2.3.0 — Office/iWork coverage and verified file fixes

Released August 20, 2026.

- Added stable Pages, Numbers, Keynote, WordPerfect, Hangul, DBF, FB2, XLA/XLAM, and POT routes to the generated 221-extension, 32-pipeline matrix.
- Fully released the fixes tracked by #174, #178, #179, #195, #198, and #201-#204. #200 remains open because the original PPTX is still missing.
- Fixed Excel Office 365 and WPS in-cell images, workbook drawings, saved column widths, Shadow DOM column resizing, and double-click image preview. A reporter-provided TIFF drawing is now decoded on demand in the browser across main-thread, Worker, and lightbox paths.
- Updated the DOCX engine to `@file-viewer/docx@0.3.27` for complex frames, sections, positioned pages, and anchored content; the Worker cache key now matches the runtime.
- Hardened PPTX Worker output, rendered Markdown, archive filename decoding, package dependencies, and offline Worker/WASM delivery.
- Kept PPT-only CJK fonts and native WASM out of PPTX-only builds, and made Vite 5–8 resolve the `renderer-presentation/pptx` export subpath correctly (#205).
- The source and GitHub release are v2.3.0. Immutable npm corrections use `@file-viewer/renderer-spreadsheet@2.3.2`, `@file-viewer/renderer-iwork@2.3.1`, `@file-viewer/renderer-word@2.3.1`, `@file-viewer/renderer-presentation@2.3.1`, `@file-viewer/vite-plugin@2.3.2`, and the 2.3.3 Office/Full/copy-assets line. TIFF drawing metadata is supplied by `styled-exceljs@0.21.2`.

## v2.2.9 — PPTX and Markdown rendering security

The npm packages were published August 13, 2026; the GitHub Release was finalized August 17, 2026.

- Sanitized PPTX Worker HTML, SVG, inline styles, URLs, event attributes, scripts, and unsafe global CSS before they enter the preview DOM.
- Sanitized Marked output with DOMPurify and hardened links opened in a new window with `noopener noreferrer`.
- Added browser gates for malicious Markdown, synthetic PPTX Worker output, and real malicious PPTX files across normal and virtualized rendering paths.
- Kept the published capability matrix at 54 npm targets, 208 extensions, and 25 preview pipelines.

## v2.2.8 — Large spreadsheets, OFD first paint, and PPT watermark polish

Released August 11, 2026.

- Bounded spreadsheet auto-width sampling so large workbooks no longer require a complete row scan during every fit operation.
- Disabled OFD transform transitions until initial layout stabilizes, removing the first-frame jump while preserving reduced-motion behavior.
- Reduced the open-source binary PPT watermark to a single bottom-right mark while preserving the engine's mandatory licensing boundary.
- Hardened release automation around npm timeouts, uncertain registry state, and interrupted uploads.

## v2.2.7 — PDF zoom anchoring and legacy Word tolerance

Released August 11, 2026.

- Kept PDF zoom anchored to the current visible area instead of allowing the document to drift behind navigation.
- Improved tolerance for HTML-in-WordDocument legacy DOC files.
- Shipped the fixes consistently across npm, GitHub Releases, component repositories, the demo, documentation, website, and Docker images.

## Complete history

- [Browse all GitHub Releases](https://github.com/flyfish-dev/file-viewer/releases)
- [Read the complete Chinese changelog](/zh/changelog)
- [Verify the current format matrix](/guide/formats)
