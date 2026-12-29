// Real OOXML -> packaged Worker -> viewer -> the same page provider used by File Viewer.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { launchBrowserForTest } from '../../../build-support/browser-test-launch.mjs';
import { makePresentation } from './chart-fixture.mjs';

const dist = process.env.PPTX_TEST_DIST || path.resolve(import.meta.dirname, '../dist');
const core = path.resolve(import.meta.dirname, '../../../core/dist/features/document');
const engine = process.env.PPTX_STEP_BROWSER || 'chromium';
const zip = await JSZip.loadAsync(await makePresentation(JSZip));
const shape = (id, placeholder, lines, hidden = false) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape${id}" hidden="${Number(hidden)}"/>` +
  `<p:cNvSpPr/><p:nvPr>${placeholder}</p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>` +
  lines.map(line => `<a:p><a:r><a:t>${line}</a:t></a:r></a:p>`).join('') + '</p:txBody></p:sp>';
async function amend(file, run) {
  const xml = await zip.file(file).async('string');
  zip.file(file, run(xml));
}
const centered = '<p:ph type="ctrTitle" idx="7"/>';
await amend('ppt/slideLayouts/slideLayout1.xml', x =>
  x.replace('</p:spTree>', shape(2, centered, []) + '</p:spTree>'));
await amend('ppt/slides/slide1.xml', x => x.replace('<p:cSld>', '<p:cSld name="R&amp;D &lt;2027&gt;">')
  .replace('</p:spTree>', shape(2, '<p:ph type="title"/>', ['Title, not the slide name']) + '</p:spTree>'));
await amend('ppt/slides/slide2.xml', x => x.replace('</p:spTree>',
  shape(2, '<p:ph type="title"/>', ['Hidden title'], true) +
  shape(3, '<p:ph idx="7"/>', ['真实标题', 'A &amp; B']) + '</p:spTree>'));
await amend('ppt/slides/slide3.xml', x => x.replace('</p:spTree>',
  shape(2, '', ['Body copy is not a slide title']) + '</p:spTree>'));
const samples = [];
async function remember(middleTitle) {
  samples.push({ file: await zip.generateAsync({ type: 'base64' }), titles: ['R&D <2027>', middleTitle, '3'] });
}
await remember('真实标题 A & B');
// Both spellings of index zero must match an unnumbered slide placeholder;
// plain body text on slide 3, which has no placeholder, must still be ignored.
await amend('ppt/slideLayouts/slideLayout1.xml', x => x.replace(centered, '<p:ph type="ctrTitle" idx="0"/>'));
await amend('ppt/slides/slide2.xml', x => x.replace('<p:ph idx="7"/>', '<p:ph/>').replace(
  '真实标题</a:t></a:r>', '真实标题</a:t></a:r><a:br/><a:r><a:t>第二行</a:t></a:r>'));
await remember('真实标题 第二行 A & B');
await amend('ppt/slideLayouts/slideLayout1.xml', x => x.replace('<p:ph type="ctrTitle" idx="0"/>', '<p:ph type="ctrTitle"/>'));
await remember('真实标题 第二行 A & B');
const js = await build({ stdin: { contents: `
  import { PptxDocument, PptxViewer } from ${JSON.stringify(path.join(dist, 'index.js'))};
  import { registerFileViewerGenericViewStateProvider } from ${JSON.stringify(path.join(core, 'viewState.js'))};
  import { renderedPageSource } from ${JSON.stringify(path.join(core, 'pageNavigation.js'))};
  Object.assign(window, { PptxDocument, PptxViewer, registerFileViewerGenericViewStateProvider, renderedPageSource });
`, resolveDir: path.dirname(dist) }, platform: 'browser', format: 'iife', bundle: true, write: false, logLevel: 'silent' });
const browser = await launchBrowserForTest(({ chromium, firefox, webkit })[engine], engine);
try {
  const page = await browser.newPage();
  const url = 'http://127.0.0.1:43845/titles';
  const errors = [];
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><main style="width:500px;height:240px;overflow:auto"></main>' }), { times: 1 });
  await page.goto(url);
  await page.route(/^https?:/, route => { errors.push('Unexpected HTTP request'); return route.abort(); });
  page.on('pageerror', e => errors.push(e.message));
  await page.addScriptTag({ content: js.outputFiles[0].text });
  const workerSource = await readFile(path.join(dist, 'worker/pptx.worker.js'), 'utf8');
  for (const { file, titles } of samples) {
    const results = await page.evaluate(async ({ file, source }) => {
      const worker = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      const doc = await window.PptxDocument.open(Uint8Array.from(atob(file), c => c.charCodeAt(0)).buffer, { workerUrl: worker });
      const out = [];
      try {
        for (const mode of ['normal', 'windowed', 'single']) {
          const target = document.querySelector('main');
          const viewer = await window.PptxViewer.open(doc, target, {
            mode: mode === 'single' ? 'single' : 'list', lazySlides: mode === 'windowed',
            listOptions: { windowed: mode === 'windowed', initialSlides: 1 },
          });
          let registration;
          try {
            await viewer.ready;
            registration = window.registerFileViewerGenericViewStateProvider({ host: target, renderer: 'office-presentation',
              pages: { ...window.renderedPageSource('pptx'), root: viewer.content,
                current: () => viewer.presenting ? viewer.slideNumber : undefined,
                select: page => viewer.goToSlide(page) } });
            const before = registration.provider.getState();
            const after = await registration.provider.applyState({ page: 2 });
            const source = window.renderedPageSource('pptx');
            const nodes = Array.from(viewer.content.querySelectorAll(source.selector));
            out.push({ mode, ready: before.pageReady, kind: before.pageKind, count: before.pageCount,
              beforeTitles: before.pageTitles, selected: after.page, afterTitles: after.pageTitles,
              windowed: nodes.every(node => node.matches('.flyfish-pptx-slide-slot')) });
          } finally { registration?.destroy(); viewer.destroy(); }
        }
        return out;
      } finally { doc.destroy(); URL.revokeObjectURL(worker); }
    }, { file, source: workerSource });
    for (const result of results) {
      const { mode } = result;
      assert.deepEqual(result, { mode, ready: true, kind: 'slide', count: 3, beforeTitles: titles,
        selected: 2, afterTitles: titles, windowed: mode !== 'normal' });
    }
  }
  assert.deepEqual(errors, []);
  console.log(`${engine} ${browser.version()}: authored name, inherited visible title, numeric fallback, navigation; 3 fixtures × 3 modes passed`);
} finally { await browser.close(); }
