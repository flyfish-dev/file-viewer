# Docs Home

<div class="doc-kicker">Start From The Right Door</div>

<p class="doc-lead">
  File Viewer by Flyfish is an offline-first frontend file preview system for web applications.
  It is designed for attachment centers, workflow tools, knowledge bases, support portals, and self-hosted intranet products that need broad file coverage without running a document conversion backend.
  The canonical catalog registers 275 file extensions across 47 preview pipelines: 225 stable and 50 experimental.
</p>

## What To Read First

| Goal | Page |
| --- | --- |
| Run the viewer in a project | [Quickstart](/guide/quickstart) |
| Pick the right npm package | [Ecosystem packages](/guide/ecosystem) |
| Embed the official demo without npm packages | [Quickstart: Zero-dependency integration](/guide/quickstart#zero-dependency-integration-official-demo-iframe) |
| Embed file preview in my own system (no backend) | [Embed file preview](/guide/embed-file-preview) |
| Preview docx / xlsx / pptx / pdf in the browser | [Browser Office preview](/guide/browser-office-preview) |
| Compare with kkFileView and server-side conversion | [kkFileView alternative](/guide/kkfileview-alternative) |
| Preview DWG / DXF drawings in the browser | [Browser CAD preview](/guide/browser-cad-preview) |
| Attachment preview for OA / ERP systems | [OA / ERP attachment preview](/guide/oa-erp-attachment-preview) |
| Choose minimal imports or composed presets | [2.1.0 modular import paths](/guide/ecosystem#_2-1-0-modular-import-paths) |
| Keep host CSS from leaking into the viewer | [Style isolation and customization](/guide/style-isolation) |
| Check format coverage | [Supported formats](/guide/formats) |
| Understand npm, GitHub, releases, and self-hosted assets | [Distribution](/guide/distribution) |

## Main Links

- Live demo: [demo.file-viewer.app](https://demo.file-viewer.app)
- iframe demo entry: [demo.file-viewer.app/iframe.html?url=/example/en/calibre-demo.docx](https://demo.file-viewer.app/iframe.html?url=/example/en/calibre-demo.docx)
- Document comparison demo: [demo.file-viewer.app/compare.html](https://demo.file-viewer.app/compare.html)
- GitHub repository: [github.com/flyfish-dev/file-viewer](https://github.com/flyfish-dev/file-viewer)
- npm scope: [`@file-viewer`](https://www.npmjs.com/search?q=%40file-viewer)
- GitHub Sponsors: [github.com/sponsors/wybaby168](https://github.com/sponsors/wybaby168)
- WeChat / Alipay: [dev.flyfish.group/sponsor?source=github](https://dev.flyfish.group/sponsor?source=github)
- Enterprise support: [dev.flyfish.group/shop](https://dev.flyfish.group/shop)

## Positioning

File Viewer by Flyfish is not trying to replace specialist editors. It gives business products a practical, embedded preview layer for common and uncommon attachments: documents, spreadsheets, slides, PDFs, archives, email, diagrams, CAD drawings, 3D assets, code, logs, media, and data files.

The project keeps a pure TypeScript core under `@file-viewer/core`, split renderer packages for heavier formats, native component packages for Web Components, Vue, React, jQuery, and Svelte, and product-shaped presets for common capability sets.

The 2.1.0 architecture is modular by default: use minimal renderer imports when you need one exact format, or choose `preset-lite`, `preset-office`, `preset-engineering`, or `preset-all` when your product needs a composed capability set. In Vite projects, `@file-viewer/vite-plugin` auto-discovers installed presets and injects the capability layer, so most teams do not hand-write renderer imports.

Every standard component defaults to Shadow DOM so uncontrolled global CSS cannot break the viewer. Theme customization should use `--file-viewer-*` tokens and stable `::part()` surfaces; use `options.styleIsolation:'none'` only for legacy deep overrides.

For heavy users that need everything immediately, use the native Full package. It already includes `preset-all`; do not install or pass another preset:

```bash
npm install @file-viewer/vue3-full
npm install -D @file-viewer/vite-plugin # Vite
```

```ts
fileViewerRenderers({ copyAssets: true })
```

Vite publishes complete assets in both dev and build. Webpack, Vue CLI, Rspack, Rollup, Umi, and other non-Vite projects run the same-version CLI included by the Full package:

```bash
npx --no-install file-viewer-copy-assets ./public/file-viewer
```

Script-tag deployments can publish the complete `@file-viewer/web-full/dist/` directory without a copy step.
