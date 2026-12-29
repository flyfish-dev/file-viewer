// Public, real 25-slide sample. The final slide has body text but no slide title.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { launchBrowserForTest } from '../../../build-support/browser-test-launch.mjs';

const source = path.resolve(import.meta.dirname, '..');
const entry = process.env.PPT_TEST_ENTRY || path.join(source, 'dist/index.js');
const core = path.resolve(source, '../../core/dist/features/document');
const fixture = path.resolve(source, '../../../apps/viewer-demo/public/example/office-demo.ppt');
const require = createRequire(import.meta.url);
const expected = ['智慧工厂安防整体解决方案', '目录', '问题及挑战', '问题及挑战', '问题及挑战',
  '物流车辆门禁管理需求', '智慧安防愿景', '核心价值', '目录', '解决方案', '车辆物流出入管理', '车辆物流出入口管理',
  '设备管理', '监控管理中心', '信息发布', '高级门禁管理', '摩托车通道管理', '摩托车通道管理', '访客管理', '访客管理',
  '安防信息化管理平台', '目录', '选择格美特', '案例', '25'];
const bundle = await build({ stdin: { contents: `
  import renderPpt from ${JSON.stringify(entry)};
  import { registerFileViewerGenericViewStateProvider } from ${JSON.stringify(path.join(core, 'viewState.js'))};
  import { renderedPageSource } from ${JSON.stringify(path.join(core, 'pageNavigation.js'))};
  Object.assign(window, { renderPpt, registerFileViewerGenericViewStateProvider, renderedPageSource });
`, resolveDir: source }, platform: 'browser', format: 'iife', bundle: true, write: false, logLevel: 'silent' });
const engine = process.env.PPT_TEST_BROWSER || 'chromium';
const browser = await launchBrowserForTest(({ chromium, firefox, webkit })[engine], engine);
try {
  const page = await browser.newPage();
  const url = 'http://127.0.0.1:43845/';
  const errors = [];
  await page.route(/^https?:/, async route => {
    switch (route.request().url()) {
      case url: return route.fulfill({ contentType: 'text/html', body:
        '<!doctype html><div id="host" style="width:760px;height:320px;overflow:auto"></div>' });
      case url + 'sample.ppt': return route.fulfill({ contentType: 'application/vnd.ms-powerpoint', body: await readFile(fixture) });
      case url + 'worker.js': return route.fulfill({ contentType: 'text/javascript', body: await readFile(require.resolve('@file-viewer/ppt/worker.mjs')) });
      default: errors.push('Unexpected HTTP request'); return route.abort();
    }
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const worker of [false, true]) {
    const result = await page.evaluate(async ({ url, worker }) => {
      const host = document.getElementById('host');
      const file = await (await fetch(url + 'sample.ppt')).arrayBuffer();
      const view = await window.renderPpt(file, host, 'ppt', { options: { presentation: {
        pptWorker: worker, pptWorkerUrl: url + 'worker.js' } } });
      const reg = window.registerFileViewerGenericViewStateProvider({ host, renderer: 'office-presentation-binary',
        pages: window.renderedPageSource('ppt') });
      try {
        const before = reg.provider.getState();
        const after = await reg.provider.applyState({ page: 8 });
        return { mode: view.$el.dataset.pptRuntimeMode, ready: before.pageReady, kind: before.pageKind,
          labels: after.pageTitles, count: after.pageCount, selected: after.page, canvases: host.querySelectorAll('canvas').length };
      } finally { reg.destroy(); view.unmount(); }
    }, { url, worker });
    assert.deepEqual(result, { mode: worker ? 'worker' : 'direct', ready: true, kind: 'slide',
      labels: expected, count: 25, selected: 8, canvases: 25 });
  }
  assert.deepEqual(errors, []);
  console.log(`${engine} ${browser.version()}: 25 true .ppt titles/fallback labels, 25 canvas hosts, page 8 in direct and Worker modes`);
} finally { await browser.close(); }
