<p align="center">
  <a href="https://file-viewer.app/en/"><img src="docs/public/_media/logo.png" width="92" alt="File Viewer logo"></a>
</p>
<h1 align="center">File Viewer</h1>

<p align="center">
  File Viewer provides read-only previews for Office, PDF/OFD, CAD, archives, email and more, in the browser.<br>
  Built-in renderers need no conversion server; Workers, WASM and fonts can be self-hosted.
</p>
<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>
<p align="center">
  <a href="https://demo.file-viewer.app/">Live demo</a> ·
  <a href="https://doc.file-viewer.app/">Documentation</a> ·
  <a href="https://flutter.file-viewer.app/en/">Flutter SDK (preview)</a> ·
  <a href="https://chromewebstore.google.com/detail/bdijnbembndjaoeejnfjiklfganmahne">Chrome extension</a> ·
  <a href="https://doc.file-viewer.app/guide/formats">Format matrix</a> ·
  <a href="https://github.com/flyfish-dev/file-viewer/releases">Releases</a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@file-viewer/core"><img src="https://img.shields.io/npm/v/@file-viewer/core?logo=npm" alt="npm version"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/releases"><img src="https://img.shields.io/github/v/release/flyfish-dev/file-viewer?logo=github" alt="Latest release"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/actions/workflows/public-ci.yml"><img src="https://github.com/flyfish-dev/file-viewer/actions/workflows/public-ci.yml/badge.svg?branch=main" alt="Public CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/source%20license-Apache--2.0-blue" alt="Source license: Apache-2.0"></a>
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@file-viewer/core"><img src="https://img.shields.io/npm/dm/@file-viewer/core?logo=npm&amp;label=core%20downloads%2Fmonth" alt="Core npm downloads per month"></a>
  <a href="https://github.com/flyfish-dev/file-viewer/stargazers"><img src="https://img.shields.io/github/stars/flyfish-dev/file-viewer?style=flat&amp;logo=github" alt="GitHub stars"></a>
  <a href="https://hub.docker.com/r/flyfishdev/file-viewer"><img src="https://img.shields.io/docker/pulls/flyfishdev/file-viewer?logo=docker" alt="Docker pulls"></a>
  <a href="https://github.com/sponsors/wybaby168"><img src="https://img.shields.io/badge/sponsor-GitHub-ea4aaa?logo=githubsponsors" alt="GitHub Sponsors"></a>
</p>
<p align="center">
  <a href="https://demo.file-viewer.app/"><img src="docs/public/_media/file-viewer-demo-v3-en.webp" width="920" alt="File Viewer demo showing a DOCX quarterly report, PPTX slideshow, DWFx drawing zoom, and GLB model rotation"></a>
</p>
<p align="center">⭐ If File Viewer helps you, please <a href="https://github.com/flyfish-dev/file-viewer">star the repo</a>.</p>

For fixes and package versions, see the [changelog](CHANGELOG.md).

## Why File Viewer

- **306 registered extensions** (256 stable, 50 experimental) across 47 preview pipelines: Word, Excel, PowerPoint, PDF, OFD, DWG/DXF, STEP/IFC, archives, email, images, media, code, DICOM and more.
- **No conversion server.** Files are parsed and rendered in the browser; Workers, WASM and fonts can be self-hosted for offline networks.
- **Loads only what a file needs.** Heavy engines (PDF, CAD, Office, 3D) are lazy-loaded per format.
- **One API, every framework.** Web Component, Vue 3, Vue 2.7/2.6, React 16.8–19, Svelte and jQuery share options, events and controller methods.

## Live Demo

Open the [live demo](https://demo.file-viewer.app/) to try a sample, open a local file, or paste a file URL.

[Fox model credits and license](https://demo.file-viewer.app/example/licenses/fox/NOTICE.txt).

## Browser Compatibility

| Browser | Minimum supported version |
| --- | --- |
| Chrome | 113.0.5672.63 |
| Edge | 111.0.1661.62 |
| Firefox | 114.0.2 |
| Safari | 27.0.1 |
| Mobile Safari (iPhone / iPad) | 18.4 |

**Pending** — Brave, Opera, Vivaldi, Android browsers, and embedded WebViews.

**Unsupported** — Internet Explorer 11 and EdgeHTML 12–18.

[Browser compatibility guide](https://doc.file-viewer.app/guide/demo?no_lang_redirect=1#browser-compatibility)

## Browser extension

[File Viewer — Local Office, PDF & CAD](https://chromewebstore.google.com/detail/bdijnbembndjaoeejnfjiklfganmahne) is the Chrome Web Store extension, currently v1.2.0 and bundling File Viewer 3.4.0. Click the extension icon, then select or drag in files from your computer to preview Office, PDF, CAD, archives, design files and more in a Chrome tab. Files are processed on your device, preview works offline, documents are not uploaded, and your originals are not changed. The extension includes a free 7-day trial; after the trial, access is a one-time lifetime license, with no subscription.

## Quick start

The Web Component works without a framework:

```bash
npm install @file-viewer/web-full
```

```js
import { mountViewer } from '@file-viewer/web-full'

mountViewer(document.querySelector('#viewer'), {
  url: '/documents/handbook.pdf',
  filename: 'handbook.pdf'
})
```

Give `#viewer` a height. The URL must be reachable by the browser; cross-origin files need the appropriate CORS headers. You can also pass a `File` instead of a URL.

For a new project, `npm create file-viewer@latest my-viewer` sets up a runnable example. To add File Viewer to an existing project, use `npx file-viewer-cli@latest add .`. The [CLI guide](https://doc.file-viewer.app/guide/cli) describes the packages and assets each choice installs.

| Application | Light component | Full compatibility package | Guide |
| --- | --- | --- | --- |
| Vanilla JS / Web Component | `@file-viewer/web` | `@file-viewer/web-full` | [Web](https://doc.file-viewer.app/guide/quickstart-web) |
| Vue 3 | `@file-viewer/vue3` | `@file-viewer/vue3-full` | [Vue 3](https://doc.file-viewer.app/guide/quickstart-vue3) |
| Vue 2.7 / 2.6 | `@file-viewer/vue2.7` / `@file-viewer/vue2.6` | matching `-full` package | [Vue 2](https://doc.file-viewer.app/guide/quickstart-vue2) |
| React 18 / 19 | `@file-viewer/react` | `@file-viewer/react-full` | [React](https://doc.file-viewer.app/guide/quickstart-react) |
| React 16.8 / 17 | `@file-viewer/react-legacy` | `@file-viewer/react-legacy-full` | [React Legacy](https://doc.file-viewer.app/guide/ecosystem#react-legacy) |
| Svelte | `@file-viewer/svelte` | `@file-viewer/svelte-full` | [Svelte](https://doc.file-viewer.app/guide/quickstart-svelte) |
| jQuery | `@file-viewer/jquery` | `@file-viewer/jquery-full` | [jQuery](https://doc.file-viewer.app/guide/ecosystem#jquery) |

For formats beyond a light component's built-in baseline, add a preset or individual renderers. For example:

```ts
import officePreset from '@file-viewer/preset-office'
import { FileViewer } from '@file-viewer/vue3'

const options = { preset: officePreset }
```

`options.preset` also accepts an array. See [presets and renderers](https://doc.file-viewer.app/guide/on-demand-renderers) for the available combinations.

The current source bundles seven offline UI languages across every framework and Full package: `zh-CN`, `en-US`, `ja-JP`, `zh-TW`, `zh-HK`, `de-DE` and `ru-RU`. Update `options.locale` to switch UI copy while retaining the current file and reading state. See the [internationalization guide](docs/guide/i18n.md) for language matching, custom messages and formatting. Consult the [changelog](CHANGELOG.md) for availability in published packages.

## Flutter development preview

The independent [File Viewer Flutter](https://flutter.file-viewer.app/en/) SDK is available on [pub.dev](https://pub.dev/packages/file_viewer_flutter) as development preview `0.1.0-dev.2`. It provides bundled offline assets, application-scoped warm-up and reusable viewer sessions. Start with the [Flutter quick start](docs/guide/quickstart-flutter.md), or read the [complete integration guides](https://flutter.file-viewer.app/en/docs/quickstart/).

Android, iOS, Web, Windows, macOS and Linux are the delivery targets. Follow the [platform guide](https://flutter.file-viewer.app/en/docs/platforms/) for measured support and remaining qualification. Sessions stay within the application process; operating systems can suspend or terminate it. The [Flutter repository](https://github.com/flyfish-dev/file-viewer-flutter) contains the SDK source and runnable example.

## Formats and limits

The [format matrix](https://doc.file-viewer.app/guide/formats) lists extensions, renderer packages, support levels and evidence. It covers common documents and media as well as specialist formats such as engineering drawings, 3D models and design files. The engineering preset also previews Gerber layers, Excellon drill holes and G-code toolpaths. Use these views for inspection only. An extension in the matrix does not mean every file of that type has identical fidelity.

The eight `*-full` packages preserve the published v2.4 `preset-all` compatibility baseline: 221 extensions across 32 preview pipelines. New specialist renderers, including Adobe design files, DICOM and binary inspection, are installed explicitly; they are not silently added to existing Full packages. For a smaller installation, choose a light component with `@file-viewer/preset-lite`, `@file-viewer/preset-office`, `@file-viewer/preset-engineering` or individual renderers.

File Viewer is a viewer, not an editor. Fonts, vendor-specific features, encrypted files and very large inputs can affect fidelity or memory use. Check the format matrix before relying on a specialist format in production, and test with representative files from your own workflow.

Opt-in [BPMN diagrams](docs/guide/bpmn.md) (`@file-viewer/renderer-drawing/bpmn`) and [XML validation/transformation profiles](docs/guide/xml-profiles.md) (`@file-viewer/renderer-text/xml-profiles`) ship on npm since 3.1.2; they are not added to Full packages.

## Runtime assets

Full packages include version-matched Workers, WASM, fonts and vendor assets, but those files must be served alongside your application. The default asset path is `<deployment-base>/file-viewer/`.

| Build or delivery | Asset step |
| --- | --- |
| Vite | Install `@file-viewer/vite-plugin` and configure `fileViewerRenderers({ copyAssets: true })`. |
| Webpack, Rspack, Rollup, Vue CLI or Umi | Run `npx --no-install file-viewer-copy-assets ./public/file-viewer` with the matching Full package installed. |
| Web Full IIFE / CDN | Use the CDN or the complete offline release. For npm self-hosting, run the asset command above and copy the entry scripts and the entire `dist/renderers/` folder to the same directory. |

For nonstandard paths and offline deployments, see the [asset and distribution guide](https://doc.file-viewer.app/guide/distribution). A missing Worker or WASM file can leave a format unavailable even when its JavaScript package is installed.

<!-- FILE_VIEWER_PUBLIC_GENERATED:START -->

## Work from source

This repository contains the public source for the core, renderers, presets, components, CLI, demo and documentation. Released archives and npm tarballs are available from [GitHub Releases](https://github.com/flyfish-dev/file-viewer/releases), rather than tracked in Git.

```bash
pnpm install --frozen-lockfile
pnpm type-check
pnpm test
pnpm build
pnpm docs:build
pnpm verify:browser-smoke
```

<!-- FILE_VIEWER_PUBLIC_GENERATED:END -->

## Contributing and support

If a documented format fails, please include a sanitized sample or a public reproduction link, the browser version and the expected result. A screenshot alone rarely identifies a parser or rendering bug. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request; report security issues through [SECURITY.md](SECURITY.md).

New contributors: [local development](docs/guide/development.md), [international collaboration](docs/guide/collaboration.md), and [translations](docs/guide/translations.md). English and Chinese are welcome; other languages can include a short English summary.

Maintenance is supported through [GitHub Sponsors](https://github.com/sponsors/wybaby168). For private deployment or work requiring a response commitment, see [enterprise support](https://dev.flyfish.group/shop).

### Thanks to Our Sponsors

<p align="center">
  <img src="docs/public/_media/sponsors/sponsors.svg?v=0f5d5653294e" width="320" alt="Project sponsors @p4535992 and monkeys.im">
  <br>
  <sub><a href="https://github.com/p4535992">@p4535992</a> · <a href="https://monkeys.im">monkeys.im</a></sub>
</p>

## Star History

<a href="https://www.star-history.com/?type=date&repos=flyfish-dev%2Ffile-viewer">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=flyfish-dev/file-viewer&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=flyfish-dev/file-viewer&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=flyfish-dev/file-viewer&type=date&legend=top-left" />
 </picture>
</a>

## License

File Viewer's own source is Apache-2.0. The DWG/DWF/DWFX runtime (`@flyfish-dev/cad-viewer` and `dwf-viewer`) is **AGPL-3.0-only**; using or distributing CAD support requires complying with that license. See [LICENSE](LICENSE) and the runtime package notices.

## PDF URL loading

Standard component PDF URLs stream on the same origin by default. Use `pdf.streaming: true` plus an explicit filename/type for CORS-enabled signed URLs, or `false` to buffer once. For demanded Range reads set both `pdf.disableStream` and `pdf.disableAutoFetch` to `true`; server Range/CORS support is required. Explicit bytes and caller-owned fetch hooks retain precedence.
