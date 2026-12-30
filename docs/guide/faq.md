---
description: "Troubleshoot File Viewer packages, runtime assets, Worker and WASM paths, supported formats, licensing, mobile layout, and deployment behavior."
---

# FAQ

## The viewer is blank

Confirm the host container has a stable height and the file has a recognizable extension or explicit `type`.

## Does a Full package require a manual asset copy?

Not with Vite, and not when the complete `web-full/dist/` directory is deployed. Full packages include `preset-all`, but complete format support also requires their matching Worker, WASM, font, and vendor files to be published. Version `2.1.30` gives every Full package one supported delivery path:

- Vite: enable `fileViewerRenderers({ copyAssets: true })`; dev and build publish matching full-package assets under `<deployment-base>/file-viewer/`.
- Webpack, Vue CLI, and other tools: run the same-version binary included by the full package:

```bash
npx --no-install file-viewer-copy-assets ./public/file-viewer
```

- Custom static prefix: call the full package's `setDefaultFullAssetBaseUrl()` during startup.
- CDN/IIFE: deploying the complete `@file-viewer/web-full/dist/` directory needs no extra copy. An entry-only build can run the included CLI.

Do not install another `preset-all` or asset copier version beside a full package. Then confirm your server returns the correct MIME type for `.wasm`, `.js`, fonts, and JSON manifests. Strict CSP deployments should serve all viewer assets from the same trusted origin.

If a Worker or WASM still fails, inspect its URL: the response must be the real asset, not an SPA HTML fallback with status 200.

## How can I verify the deployed DOCX engine and offline Worker?

This source build pins the Word renderer to `@file-viewer/docx@0.3.50` in both the main thread and offline Worker. For an installed File Viewer release, first check the DOCX dependency declared by your installed `@file-viewer/renderer-word` and its resolved version (for example, run `npm ls @file-viewer/docx`). The engine applies document-defined East Asian fonts and includes the Japanese text, VML text box, Apache POI `w:hMerge`, multi-section floating-shape, complex frame, section, positioned-page, revision, paragraph-mark, and soft-break fixes; it blocks external document resources by default.

Redeploy the viewer assets for your installed release. For a renderer pinned to 0.3.50, the browser's network panel should show `vendor/docx/docx.worker.js?file-viewer-docx=0.3.50` (possibly below your custom `file-viewer/` base). Confirm a genuine JavaScript response that matches the assets from the deployed package, not an HTML fallback or an old cached Worker. For another pin, use its matching version. Installing only the upstream DOCX package does not upgrade the renderer or its deployed assets; if the old layout remains, purge the CDN or service-worker cache and reload the document.

## Why does a full package still say the libarchive Worker did not load?

Every full package points Archive, PDF, DOCX, Excel, PPTX, CAD, Typst, Draw.io, SQLite, and related offline assets to `file-viewer/` under the deployment base by default. For a root deployment, confirm these example URLs return the real JavaScript/WASM files instead of a 404 page or an SPA HTML fallback:

- `/file-viewer/vendor/libarchive/worker-bundle.js`
- `/file-viewer/vendor/libarchive/libarchive.wasm`

If assets do not live at `file-viewer/` under the deployment base, set their location once during startup:

```ts
import { setDefaultFullAssetBaseUrl } from '@file-viewer/react-full'

setDefaultFullAssetBaseUrl('/your-static-prefix/')
```

The compatibility-mode notice does not mean ZIP/TAR/GZIP are unusable. It means the libarchive Worker could not start, so RAR, 7z, encrypted archives, and other libarchive-only formats still need the Worker/WASM assets. ZIP, TAR, and GZIP continue through the compatibility path, and legacy GBK/GB18030 Chinese ZIP entry names stay readable there.

## npm 11 fails with `Cannot read properties of null (reading 'matches')`

This is usually not a `@file-viewer/*` version mismatch. We verify npm 11.17.0 against a clean registry install and a local tgz dependency-closure install for `@file-viewer/vue3 + @file-viewer/preset-office`.

The message is an npm Arborist crash while building the dependency tree. The most common trigger is a project directory whose `node_modules` was created by pnpm, bun, vlt, or another package manager, followed by `npm install` in the same directory. npm may hit a store-style symlink with a null target and throw this internal `matches` TypeError.

Use one package manager per project and reset the install directory:

```bash
# If the project uses npm
rm -rf node_modules package-lock.json npm-shrinkwrap.json
npm cache verify
npm install
```

```bash
# If the project uses pnpm, keep using pnpm
rm -rf node_modules package-lock.json
pnpm install
```

For offline tgz installs, the top-level tgz still needs all runtime dependencies to resolve from npm, a private registry, or sibling local tarballs. In intranet environments, publish the same-version `@file-viewer/vue3`, the selected preset, its renderer packages, and `@file-viewer/core` to a private registry, or declare the local tgz dependency closure together.

After reinstalling, run your application's build to check its dependency graph. The repository's [cold-consumer workflow](https://github.com/flyfish-dev/file-viewer/blob/main/.github/workflows/public-ci.yml) tests the fixed release archives separately.

## What plays in a PowerPoint slide show?

Open a PPTX file and start the slide show. Click or press the right arrow to advance one animation step. Click a shape to play its trigger. Embedded audio and video use the browser’s codecs and may need a click to start.

The player supports motion paths, chart builds, transitions and Morph between matching objects, words or characters. GLB models use WebGL 2. Browsers without WebGL 2 show the saved picture. Lighting, particle effects and complex transitions can differ from PowerPoint. Test your deck on the devices you’ll use.

## Can I open a PTC Creo or Siemens NX part?

File Viewer does not currently read native Creo or NX parts. Both programs use the `.prt` extension; Creo files may also end in a version number, such as `.prt.1`. To preview the geometry, export the part as STEP in the CAD program that created it, then open the exported `.step` or `.stp` file in File Viewer. Renaming the original file does not convert it.

## Can I deploy without public CDNs?

Yes. Runtime assets are designed to be self-hosted. Full packages publish Draw.io, Typst, CAD, Archive, PDF, DOCX, Spreadsheet, SQLite, and other heavy assets through the Vite plugin or their included same-version `file-viewer-copy-assets` binary; `web-full` can instead deploy its complete `dist/`.

## Why does every format not expose every toolbar action?

Each renderer reports operation availability. Download is usually available, but print, HTML export, search, zoom, page navigation, and text anchors depend on the active renderer.

## Should I use an iframe?

No for standard package integrations. Use the native package for your stack. iframe-style demos can still be useful for embedding the full hosted demo, but the core product path is native and debuggable.
