// Exercise the public controls against the real packaged viewer, Worker and authored OOXML.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { launchBrowserForTest } from '../../../build-support/browser-test-launch.mjs';
import { makeEmbeddedPresentation } from './embedded-fixture.mjs';

const dist = process.env.PPTX_TEST_DIST || path.resolve(import.meta.dirname, '../dist');
const engine = process.env.PPTX_STEP_BROWSER || 'chromium';
const browser = await launchBrowserForTest(({ chromium, firefox, webkit })[engine], engine);
const errors = [];
const state = (slideNumber, stepIndex, stepCount, canPrevStep, canNextStep) =>
  ({ slideNumber, stepIndex, stepCount, canPrevStep, canNextStep });

try {
  const zip = await JSZip.loadAsync(await makeEmbeddedPresentation(JSZip));
  const first = await zip.file('ppt/slides/slide1.xml').async('string');
  // Add one genuine click animation to the final slide as well as the first.
  const sequence = first.match(/<p:timing>[\s\S]+?<\/p:timing>/)?.[0];
  assert.ok(sequence, 'The fixture must contain an authored click sequence');
  const lastPath = 'ppt/slides/slide3.xml';
  const last = await zip.file(lastPath).async('string');
  zip.file(lastPath, last.replace('</p:sld>', sequence.replaceAll('spid="3"', 'spid="2"') + '</p:sld>'));
  const input = await zip.generateAsync({ type: 'nodebuffer' });
  const entry = await build({ stdin: { contents:
    `import { PptxDocument, PptxViewer } from ${JSON.stringify(path.join(dist, 'index.js'))};
     Object.assign(window, { PptxDocument, PptxViewer });`,
    resolveDir: path.dirname(dist) }, platform: 'browser', format: 'iife', bundle: true, write: false, logLevel: 'silent' });
  const page = await browser.newPage({ viewport: { width: 1050, height: 650 } });
  const url = 'http://127.0.0.1:43893/step-state';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body:
    '<!doctype html><button id="prev" disabled>Previous</button><button id="next" disabled>Next</button>' +
    '<div id="left" style="width:480px;height:270px"></div><div id="right" style="width:480px;height:270px"></div>'
  }), { times: 1 });
  await page.goto(url);
  await page.route(/^https?:/, route => { errors.push('Unexpected HTTP request'); return route.abort(); });
  page.on('pageerror', error => errors.push(error.message));
  await page.addScriptTag({ content: entry.outputFiles[0].text });
  const got = await page.evaluate(async ({ file, source }) => {
    const worker = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const doc = await window.PptxDocument.open(Uint8Array.from(atob(file), c => c.charCodeAt(0)).buffer, { workerUrl: worker });
    const [leftHost, rightHost] = ['left','right'].map(id => document.getElementById(id));
    const [prev, next] = ['prev','next'].map(id => document.getElementById(id));
    const events = [], sourcePages = [], sequence = [], normalEvents = [];
    let v, other, cover, normal;
    const snap = () => sequence.push({ state: v.stepState, buttons: [!prev.disabled,!next.disabled],
      direct: [v.canPrevStep,v.canNextStep], mirror: other.slideNumber });
    try {
      // Choose a sparse sequence so source page 3 is visible as the final selected page 2.
      other = await window.PptxViewer.open(doc, rightHost, { mode:'single', slides:[1,3] });
      v = await window.PptxViewer.open(doc, leftHost, { mode:'single', slides:[1,3],
        onSlideChange(n) { sourcePages.push(n); other.goToSlide(n); },
        onStepChange(s) { events.push({ ...s }); prev.disabled=!s.canPrevStep; next.disabled=!s.canNextStep; },
      });
      prev.onclick = () => v.prevStep(); next.onclick = () => v.nextStep(); snap();
      prev.click(); v.prevStep(); snap();  // Hard first boundary: no spurious event.
      next.click(); snap();                 // First click plays on page 1; undo becomes available.
      v.goToSlide(1); snap();               // Idempotent mirroring preserves the consumed step.
      prev.click(); snap();
      next.click(); snap();
      next.click(); snap();                 // Last page still has an unplayed manual step.
      next.click(); snap();                 // Last step consumed; forward button now disabled.
      next.click(); v.nextStep(); snap();   // Hard last boundary: no spurious event.
      prev.click(); snap();                 // Undo the last step without leaving the last page.
      prev.click(); snap();                 // Returning to page 1 resets its own playback.
      const singleEvents=[];
      cover=await window.PptxViewer.open(doc,rightHost,{mode:'single',slides:[1],interactive:false,mediaProcess:false,
        onStepChange(s){singleEvents.push({...s})}});
      cover.nextStep(); cover.prevStep();
      const fixed = { state:cover.stepState, events:singleEvents, inert:cover.content.inert };
      cover.destroy(); cover=undefined;
      normal=await window.PptxViewer.open(doc,rightHost,{ slides:[1,3], onStepChange(s){normalEvents.push({...s})} });
      await normal.ready;
      const normalStates=[normal.stepState]; normal.nextStep(); normalStates.push(normal.stepState);
      normal.prevStep(); normalStates.push(normal.stepState);
      const before=events.length;v.destroy();const disposed=[v.canPrevStep,v.canNextStep,events.length===before];v=undefined;
      return { sequence, events, sourcePages, fixed, normalStates, normalEvents, disposed };
    } finally { prev.onclick=next.onclick=null;normal?.destroy();cover?.destroy();v?.destroy();other?.destroy();doc.destroy();URL.revokeObjectURL(worker); }
  }, { file: input.toString('base64'), source: await readFile(path.join(dist,'worker/pptx.worker.js'),'utf8') });
  const a=state(1,0,1,false,true), b=state(1,1,1,true,true);
  const c=state(3,0,1,true,true), d=state(3,1,1,true,false);
  assert.deepEqual(got.sequence.map(x=>x.state),[a,a,b,b,a,b,c,d,d,c,a]);
  for(const obs of got.sequence) {
    assert.deepEqual(obs.buttons,[obs.state.canPrevStep,obs.state.canNextStep]);
    assert.deepEqual(obs.direct,obs.buttons);assert.equal(obs.mirror,obs.state.slideNumber);
  }
  assert.deepEqual(got.events,[a,b,a,b,c,d,c,a]);
  assert.deepEqual(got.sourcePages,[1,3,1], 'animation steps must not generate page-change callbacks');
  const fixed=state(1,0,0,false,false);
  assert.deepEqual(got.fixed,{state:fixed,events:[fixed],inert:true});
  const list=[state(1,0,0,false,true),state(3,0,0,true,false),state(1,0,0,false,true)];
  assert.deepEqual(got.normalStates,list);assert.deepEqual(got.normalEvents,list);
  assert.deepEqual(got.disposed,[false,false,true]);assert.deepEqual(errors,[]);
  console.log(`${engine}: 11 toolbar snapshots, 8 step notifications, sparse dual panes, static cover, normal list and destruction passed`);
} finally { await browser.close(); }
