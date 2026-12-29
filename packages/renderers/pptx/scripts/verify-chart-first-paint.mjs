// Exercise a cold controlled embed through the packaged engine and its own
// Worker. The fixture uses original, synthetic data; no customer deck is needed.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { makePresentation } from './chart-fixture.mjs';
import { launchBrowserForTest } from '../../../build-support/browser-test-launch.mjs';

const packageDir = path.resolve(import.meta.dirname, '..');
const dist = process.env.PPTX_TEST_DIST || path.join(packageDir, 'dist');
const chartNS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const relNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const labels = ['A', 'Wide category heading', 'C', 'Longer category annotation'];
const values = [8, 14, 6, 16];
const points = list => '<c:ptCount val="' + list.length + '"/>' + list
  .map((v, i) => '<c:pt idx="' + i + '"><c:v>' + v + '</c:v></c:pt>').join('');

async function makeDeck() {
  const zip = await JSZip.loadAsync(await makePresentation(JSZip));
  const slide = 'ppt/slides/slide3.xml';
  const frame = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
    '<p:xfrm><a:off x="381000" y="285750"/><a:ext cx="5524500" cy="3429000"/></p:xfrm>' +
    '<a:graphic><a:graphicData uri="' + chartNS + '"><c:chart xmlns:c="' + chartNS + '" r:id="rIdChart"/></a:graphicData></a:graphic></p:graphicFrame>';
  zip.file(slide, (await zip.file(slide).async('string')).replace('</p:spTree>', frame + '</p:spTree>'));
  const rels = 'ppt/slides/_rels/slide3.xml.rels';
  zip.file(rels, (await zip.file(rels).async('string')).replace('</Relationships>',
    '<Relationship Id="rIdChart" Type="' + relNS + '/chart" Target="../charts/chart3.xml"/></Relationships>'));
  zip.file('ppt/charts/chart3.xml', '<c:chartSpace xmlns:c="' + chartNS + '"><c:chart><c:plotArea><c:layout/>' +
    '<c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/>' +
    '<c:tx><c:v>Series</c:v></c:tx><c:cat><c:strLit>' + points(labels) + '</c:strLit></c:cat><c:val><c:numLit>' +
    points(values) + '</c:numLit></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart>' +
    '<c:catAx><c:axId val="1"/><c:axPos val="l"/><c:crossAx val="2"/></c:catAx>' +
    '<c:valAx><c:axId val="2"/><c:axPos val="b"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>');
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

const entry = await build({ stdin: { resolveDir: packageDir, contents: `
  import { PptxDocument, PptxViewer, registerPptxChartLibraryLoader } from ${JSON.stringify(path.join(dist, 'index.js'))};
  import * as billboard from 'billboard.js';
  import * as d3Format from 'd3-format';
  registerPptxChartLibraryLoader(async () => ({ billboard, d3Format }));
  window.openDeck = async (base64, workerSource, continuousRedraw = false) => {
    // A supported custom library loader can expose and reuse its chart instance.
    if (continuousRedraw) registerPptxChartLibraryLoader(async () => ({ d3Format, billboard: {
      ...billboard, default: { ...billboard.default, generate(options) {
        const instance = billboard.default.generate(options);
        window.externalChart = instance;
        return instance;
      } },
    } }));
    const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0)).buffer;
    const deck = await PptxDocument.open(bytes, { workerUrl: url });
    const viewer = await PptxViewer.open(deck, document.getElementById('host'), { mode: 'single', initialSlide: 1 });
    return { viewer, close() { viewer.destroy(); deck.destroy(); URL.revokeObjectURL(url); } };
  };` }, bundle: true, format: 'iife', platform: 'browser', write: false, logLevel: 'silent' });
const engine = process.env.PPTX_CHART_BROWSER || 'chromium';
const browser = await launchBrowserForTest(({ chromium, firefox, webkit })[engine], engine);
const errors = [];
// Chromium rejects module Blob Workers created in about:blank's opaque origin.
// Fulfill only the initial navigation in memory and block every subsequent HTTP
// request. No real server, external access or less restrictive Worker is needed.
async function newIsolatedPage() {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  page.on('pageerror', error => errors.push(error.message));
  const url = 'http://127.0.0.1:43893/first-paint';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }), { times: 1 });
  await page.goto(url);
  await page.route(/^https?:/, route => { errors.push('Unexpected network request'); return route.abort(); });
  return page;
}
let referenceGeometry;
try {
  for (const transformedHost of [false, true]) {
    const page = await newIsolatedPage();
    await page.setContent('<!doctype html><style>body{margin:0}#host{position:relative;width:960px;height:540px}' +
      // A stylesheet-only transform hides the pixels without shrinking the layout box.
      '#host-wrapper.collapsed:has(.bb-bar){transform:scale(0)}</style><div id="host-wrapper"' +
      (transformedHost ? ' class="collapsed"' : '') + '><div id="host"></div></div>');
    await page.addScriptTag({ content: entry.outputFiles[0].text });
    const observed = await page.evaluate(async ({ file, worker, transformedHost }) => {
      const session = await window.openDeck(file, worker);
      const frames = [];
      const localBarGeometry = (svg, bars) => {
        const root = svg.getCTM();
        return bars.flatMap(mark => {
          const r = mark.getBBox(), m = root.inverse().multiply(mark.getCTM());
          const points = [r.x, r.x + r.width].flatMap(x => [r.y, r.y + r.height].map(y =>
            [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]));
          const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
          return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
        });
      };
      // Export at the first real SVG insertion, before later animation frames.
      // A static clone can never run the live chart's settlement callback.
      let earlyExport;
      const observe = new MutationObserver(() => {
        if (!document.querySelector('[data-slide-number="3"] .bb-bar')) return;
        observe.disconnect();
        earlyExport = session.viewer.cloneForExport().then(clone => ({
          bars: clone.querySelectorAll('[data-slide-number="3"] .bb-bar').length,
          hidden: !!clone.querySelector('[data-pptx-chart-arranging]'),
        }));
      });
      observe.observe(document.getElementById('host'), { childList: true, subtree: true });
      try {
        if (!session.viewer.goToSlide(3)) throw Error('Cold navigation failed');
        let collapsed;
        if (transformedHost) {
          const until = performance.now() + 5000;
          // Hold the visual scale at zero until the bounded chart layout completes.
          // This must not rely on resize events or a mutation to reveal the chart.
          while (performance.now() < until) {
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
            const surface = document.querySelector('[data-slide-number="3"] .pptx-chart-surface');
            const svg = surface?.querySelector('svg');
            if (!svg || !svg.clientWidth || svg.getBoundingClientRect().width !== 0) continue;
            if (surface.dataset.pptxChartLayoutStatus !== 'contained' || surface.hasAttribute('data-pptx-chart-arranging')) continue;
            const marks = [...svg.querySelectorAll('.bb-bar')];
            if (marks.length !== 4) continue;
            const boxes = localBarGeometry(svg, marks);
            collapsed = { layoutWidth: svg.clientWidth, renderedWidth: svg.getBoundingClientRect().width,
              marks: marks.length, observations: JSON.parse(surface.dataset.pptxChartLayoutDiagnostic).observations, boxes };
            break;
          }
          if (!collapsed) throw Error('Transform-collapsed chart did not settle in its own SVG viewport');
          document.getElementById('host-wrapper').classList.remove('collapsed');
        }
        const until = performance.now() + 5000;
        let settled = 0;
        do {
          // All rAF callbacks for this turn run before the posted task. Observe
          // after the chart's own callbacks instead of counting intermediate DOM writes.
          await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
          const s = document.querySelector('[data-slide-number="3"] .pptx-chart-surface');
          const bars = s ? [...s.querySelectorAll('.bb-bar')] : [];
          if (!s || bars.length !== 4) continue;
          const b = s.getBoundingClientRect();
          if (!b.width || !b.height) continue;
          let visible = true;
          for (let n = bars[0]; n; n = n.parentElement) {
            const css = getComputedStyle(n);
            if (Number(css.opacity) === 0 || css.visibility !== 'visible' || css.display === 'none') visible = false;
          }
          if (!visible) continue;
          const local = localBarGeometry(s.querySelector('svg'), bars);
          frames.push({ local, bars: bars.flatMap(bar => {
            const r = bar.getBoundingClientRect();
            return [r.x - b.x, r.y - b.y, r.width, r.height];
          }), labels: [...s.querySelectorAll('.bb-axis-x .tick text')].map(t => {
            // SVG tspan line breaks are layout, not removal of word separators.
            const lines = [...t.querySelectorAll(':scope > tspan')];
            return lines.length ? lines.map(line => line.textContent).join(' ') : t.textContent;
          }) });
          settled = s.dataset.pptxChartLayoutStatus === 'contained' ? settled + 1 : 0;
        } while (settled < 4 && performance.now() < until);
        return { frames, settled, collapsed, earlyExport: await earlyExport };
      } finally { observe.disconnect(); session.close(); }
    }, { file: (await makeDeck()).toString('base64'), worker: await readFile(path.join(dist, 'worker/pptx.worker.js'), 'utf8'), transformedHost });
    assert.ok(observed.settled >= 4, 'The chart must be visible and completely laid out');
    assert.deepEqual(observed.earlyExport, { bars: values.length, hidden: false }, 'An in-flight export must retain its visible chart');
    const final = observed.frames.at(-1);
    // A horizontal bar axis lists the last category first (top to bottom).
    const displayed = [...labels].reverse();
    assert.deepEqual(final.labels, displayed, 'No category may be dropped or shortened');
    for (const frame of observed.frames) {
      assert.deepEqual(frame.labels, displayed);
      assert.equal(frame.bars.length, values.length * 4);
      assert.ok(frame.bars.every((x, i) => Math.abs(x - final.bars[i]) <= 0.51),
        'First-visible bar geometry must match settled geometry at a fixed viewport');
    }
    if (!transformedHost) referenceGeometry = final.local;
    if (transformedHost) {
      assert.ok(final.local.every((x, i) => Math.abs(x - referenceGeometry[i]) <= 0.51),
        'A transformed host must produce the same logical chart as an ordinary host');
      assert.equal(observed.collapsed.marks, values.length);
      assert.equal(observed.collapsed.renderedWidth, 0);
      assert.ok(observed.collapsed.layoutWidth > 0 && observed.collapsed.observations <= 16);
      assert.ok(observed.collapsed.boxes.every(Number.isFinite));
      assert.ok(observed.collapsed.boxes.length === values.length * 4);
      assert.ok(observed.collapsed.boxes.every((x, i) => Math.abs(x - final.local[i]) <= 0.51),
        'SVG geometry must already be stable while collapsed, without waiting for a resize');
      console.log(engine, 'collapsed transform layout settled in', observed.collapsed.observations, 'observations');
    }
    assert.deepEqual(errors, []);
    console.log(engine, transformedHost ? 'CSS-restored chart: stable geometry in' : 'cold chart: stable geometry in', observed.frames.length, 'visible frames');
    await page.close();
  }
  // A long stream of external redraws may postpone every normal layout callback.
  // The screen gate must have an independent deadline even while flush continues.
  const stressPage = await newIsolatedPage();
  await stressPage.setContent('<div id="host" style="position:relative;width:960px;height:540px"></div>');
  await stressPage.addScriptTag({ content: entry.outputFiles[0].text });
  const stress = await stressPage.evaluate(async ({ file, worker }) => {
    const session = await window.openDeck(file, worker, true);
    let pulse, flushes = 0, firstVisible;
    try {
      if (!session.viewer.goToSlide(3)) throw Error('Cold navigation failed');
      const until = performance.now() + 5000;
      while (!window.externalChart && performance.now() < until) await new Promise(resolve => setTimeout(resolve, 0));
      if (!window.externalChart) throw Error('No chart instance');
      const start = performance.now();
      const read = () => {
        const surface = document.querySelector('[data-slide-number="3"] .pptx-chart-surface');
        const svg = surface.querySelector('svg');
        return { time: Math.round(performance.now() - start), flushes, gate: surface.hasAttribute('data-pptx-chart-arranging'),
          opacity: getComputedStyle(surface).opacity, status: surface.dataset.pptxChartLayoutStatus,
          bars: surface.querySelectorAll('.bb-bar').length, width: svg.getBoundingClientRect().width };
      };
      pulse = setInterval(() => { window.externalChart.flush(); flushes++; }, 8);
      do {
        // The deadline is independent of these measurements and library redraws.
        await new Promise(resolve => setTimeout(resolve, 25));
        const state = read();
        if (state.bars === 4 && state.width > 0 && !state.gate && state.opacity === '1') firstVisible ??= state;
      } while (performance.now() - start < 2200);
      const during = read();
      clearInterval(pulse); pulse = undefined;
      const settleUntil = performance.now() + 5000;
      while (read().status !== 'contained' && performance.now() < settleUntil) await new Promise(resolve => setTimeout(resolve, 25));
      return { firstVisible, during, after: read() };
    } finally { clearInterval(pulse); session.close(); }
  }, { file: (await makeDeck()).toString('base64'), worker: await readFile(path.join(dist, 'worker/pptx.worker.js'), 'utf8') });
  assert.ok(stress.firstVisible && stress.firstVisible.time <= 2000, 'Continuous redraw must not leave the real chart blank');
  assert.ok(stress.during.flushes >= 20, 'Stress input must actually have redrawn the chart repeatedly');
  assert.equal(stress.during.gate, false); assert.equal(stress.during.opacity, '1');
  assert.equal(stress.during.bars, values.length); assert.ok(stress.during.width > 0);
  assert.equal(stress.after.status, 'contained'); assert.equal(stress.after.gate, false);
  assert.equal(await stressPage.locator('#host svg').count(), 0);
  assert.deepEqual(errors, []);
  console.log(engine, 'continuous redraw', JSON.stringify(stress));
  await stressPage.close();
} finally { await browser.close(); }
