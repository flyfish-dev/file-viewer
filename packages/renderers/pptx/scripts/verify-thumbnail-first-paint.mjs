// A real thumbnail consumer is required: the presence of non-chart content can
// make a capture valid even when its plot was still invisible at snapshot time.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const packageDir = process.env.PPTX_TEST_PACKAGE || path.resolve(import.meta.dirname, '..');
const repo = path.resolve(packageDir, '../../..');
const requirePackage = createRequire(path.join(packageDir, 'package.json'));
const JSZip = requirePackage('jszip');
const { build } = requirePackage('esbuild');
const { chromium, firefox, webkit } = requirePackage('playwright');
const { makePresentation } = await import(path.join(packageDir, 'scripts/chart-fixture.mjs'));
const { launchBrowserForTest } = await import(path.join(repo, 'packages/build-support/browser-test-launch.mjs'));
const adapter = process.env.PPTX_THUMBNAIL_ADAPTER || path.join(repo, 'packages/renderers/presentation-pptx/src/index.ts');
const thumbnail = path.join(repo, 'packages/thumbnail/src/index.ts');
const dist = path.join(packageDir, 'dist');
const engine = process.env.PPTX_THUMBNAIL_BROWSER || 'chromium';
const chartNS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const rels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const points = values => '<c:ptCount val="' + values.length + '"/>' +
  values.map((v, i) => '<c:pt idx="' + i + '"><c:v>' + v + '</c:v></c:pt>').join('');

async function makeDeck() {
  const zip = await JSZip.loadAsync(await makePresentation(JSZip));
  const slide = 'ppt/slides/slide1.xml';
  // Independent green rectangle ensures that a chartless thumbnail is not
  // rejected merely as an empty image.
  const shape = '<p:sp><p:nvSpPr><p:cNvPr id="8" name="Control rectangle"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="381000" y="381000"/><a:ext cx="1550000" cy="1050000"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="00B050"/></a:solidFill></p:spPr></p:sp>';
  const frame = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
    '<p:xfrm><a:off x="2200000" y="381000"/><a:ext cx="6250000" cy="4000000"/></p:xfrm>' +
    '<a:graphic><a:graphicData uri="' + chartNS + '"><c:chart xmlns:c="' + chartNS + '" r:id="rIdChart"/></a:graphicData></a:graphic></p:graphicFrame>';
  zip.file(slide, (await zip.file(slide).async('string')).replace('</p:spTree>', shape + frame + '</p:spTree>'));
  const relation = 'ppt/slides/_rels/slide1.xml.rels';
  zip.file(relation, (await zip.file(relation).async('string')).replace('</Relationships>',
    '<Relationship Id="rIdChart" Type="' + rels + '/chart" Target="../charts/chart1.xml"/></Relationships>'));
  zip.file('ppt/charts/chart1.xml', '<c:chartSpace xmlns:c="' + chartNS + '" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:layout/>' +
    '<c:barChart><c:barDir val="bar"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/>' +
    '<c:tx><c:v>Series</c:v></c:tx><c:spPr><a:solidFill><a:srgbClr val="E000C0"/></a:solidFill></c:spPr>' +
    '<c:cat><c:strLit>' + points(['Wide category heading', 'C', 'Another long category']) + '</c:strLit></c:cat><c:val><c:numLit>' +
    points([8, 14, 16]) + '</c:numLit></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart>' +
    '<c:catAx><c:axId val="1"/><c:axPos val="l"/><c:crossAx val="2"/></c:catAx>' +
    '<c:valAx><c:axId val="2"/><c:axPos val="b"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>');
  return zip;
}

const bundle = await build({ stdin: {
  resolveDir: packageDir,
  contents: `
    import { createFileViewerThumbnailGenerator } from ${JSON.stringify(thumbnail)};
    import { pptxRenderer } from ${JSON.stringify(adapter)};
    import { registerPptxChartLibraryLoader } from ${JSON.stringify(path.join(dist, 'index.js'))};
    import * as billboard from 'billboard.js';
    import * as d3Format from 'd3-format';
    window.makeGenerator = () => createFileViewerThumbnailGenerator({ concurrency:1, viewerOptions:{
      styleIsolation:'none', locale:'en-US', preset:{id:'thumbnail-pptx',renderers:[pptxRenderer]},
      presentation:{workerUrl:'/worker/pptx.worker.js',workerType:'module'}
    } });
    window.chartStats = { gates:0, redraws:0, destroyed:0 };
    window.chartObserver = null;
    window.setChartMode = mode => {
      registerPptxChartLibraryLoader(async () => ({d3Format,billboard:{
        ...billboard, default:{ ...billboard.default, generate(options){
          const instance = billboard.default.generate(options);
          const stats=window.chartStats;
          // Real chart redraws keep its first-layout pass pending. Stop well
          // within the chart's 1500ms fail-open deadline.
          const interval=setInterval(()=>{
            if (!document.querySelector('[data-pptx-chart-arranging]')) return;
            stats.redraws++;instance.flush();
            if(mode==='cancel') return;
            if(stats.redraws>=32) clearInterval(interval);
          },8);
          const destroy=instance.destroy.bind(instance);
          instance.destroy=()=>{ clearInterval(interval);stats.destroyed++;return destroy(); };
          return instance;
        } }
      }}));
    };
  `}, platform:'browser', bundle:true, format:'iife', write:false, logLevel:'silent' });
const worker = await readFile(path.join(dist, 'worker/pptx.worker.js'));
const deck = await makeDeck();
const source = (await deck.generateAsync({type:'nodebuffer'})).toString('base64');
const browserType = ({ chromium, firefox, webkit })[engine];
const browser = await launchBrowserForTest(browserType, engine,
  engine === 'chromium' ? {chromiumSandbox:true} : {});
const page = await browser.newPage({viewport:{width:1200,height:900},serviceWorkers:'block'});
const failures = [], requests=[];
page.on('pageerror', err => failures.push(err.message));
const origin = 'http://127.0.0.1:43562';
await page.context().route('**/*', route => {
  const url = new URL(route.request().url());
  if(url.origin===origin && url.pathname==='/' && route.request().isNavigationRequest())
    return route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="UTF-8"><main></main>'});
  if(url.origin===origin && url.pathname==='/worker/pptx.worker.js') {
    requests.push(url.pathname);return route.fulfill({contentType:'text/javascript',body:worker});
  }
  failures.push('Unexpected request scheme: '+url.protocol+' path '+url.pathname);
  return route.abort();
});
try {
  await page.goto(origin);await page.addScriptTag({content:bundle.outputFiles[0].text});
  const embedded = await page.evaluate(() => {
    const c=document.createElement('canvas');c.width=48;c.height=36;
    const ctx=c.getContext('2d');ctx.fillStyle='#2166ED';ctx.fillRect(0,0,48,36);
    return c.toDataURL('image/png').split(',')[1];
  });
  const embeddedDeck=await JSZip.loadAsync(Buffer.from(source,'base64'));
  embeddedDeck.file('docProps/thumbnail.png',Buffer.from(embedded,'base64'));
  const fast=(await embeddedDeck.generateAsync({type:'nodebuffer'})).toString('base64');
  const observed=await page.evaluate(async({source,fast})=>{
    const file=encoded=>({filename:'synthetic.pptx',buffer:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)).buffer});
    const opts={width:960,height:540,format:'png',timeoutMs:12000};
    const pixels=async blob=>{
      const bitmap=await createImageBitmap(blob);const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;
      const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(bitmap,0,0);
      let green=0,magenta=0,blue=0;
      for(let i=0,a=ctx.getImageData(0,0,c.width,c.height).data;i<a.length;i+=4){
        const [r,g,b]=[a[i],a[i+1],a[i+2]];
        if(r<80&&g>110&&b<150)green++;
        if(r>140&&g<90&&b>130)magenta++;
        if(r<90&&g>70&&g<180&&b>180)blue++;
      }
      bitmap.close();return {green,magenta,blue};
    };
    const readResult=async r=>({strategy:r.strategy,width:r.width,height:r.height,pixels:await pixels(r.blob)});
    const start=performance.now();const first=window.makeGenerator();
    window.setChartMode('settle');
    let gateSeen=false,paintSeen=false,gateAt=0,visibleAt=0;
    const inspect=setInterval(()=>{
      const c=document.querySelector('.pptx-chart-surface');
      if(c?.hasAttribute('data-pptx-chart-arranging')&&getComputedStyle(c).opacity==='0'&&!gateSeen){gateSeen=true;gateAt=performance.now()-start;}
      if(gateSeen&&c&&!c.hasAttribute('data-pptx-chart-arranging')&&getComputedStyle(c).opacity==='1'&&!paintSeen){paintSeen=true;visibleAt=performance.now()-start;}
    },3);
    let fallback,normal;
    try {fallback=await readResult(await first.generate(file(source),opts));
      normal={gateSeen,paintSeen,gateAt,visibleAt,redraws:window.chartStats.redraws};
    } finally {clearInterval(inspect);await first.destroy();}
    const fastGenerator=window.makeGenerator();let direct;
    const before=window.chartStats.destroyed;
    try{direct=await readResult(await fastGenerator.generate(file(fast),opts));}
    finally{await fastGenerator.destroy();}
    const fastNewCharts=window.chartStats.destroyed-before;
    window.setChartMode('cancel');
    const abortedGenerator=window.makeGenerator(), controller=new AbortController();
    let abortSeen=false;
    const pending=setInterval(()=>{if(document.querySelector('[data-pptx-chart-arranging]')){abortSeen=true;controller.abort();}},4);
    let aborted;
    try {await abortedGenerator.generate(file(source),{...opts,signal:controller.signal});aborted='unexpected-success';}
    catch(err){aborted=err.code;}
    finally{clearInterval(pending);await abortedGenerator.destroy();}
    // The generator's original request deadline must still end a pending
    // adapter wait. Keep real redraws in flight until that deadline expires.
    const deadlineGenerator=window.makeGenerator();
    let deadlineGateSeen=false, deadlineResult;
    const deadlineProbe=setInterval(()=>{
      if(document.querySelector('[data-pptx-chart-arranging]')) deadlineGateSeen=true;
    },4);
    const deadlineStart=performance.now();
    try {
      await deadlineGenerator.generate(file(source),{...opts,timeoutMs:1100});
      deadlineResult='unexpected-success';
    } catch(err) { deadlineResult=err.code; }
    finally { clearInterval(deadlineProbe);await deadlineGenerator.destroy(); }
    return {fallback,normal,direct,fastNewCharts,abortSeen,aborted,deadlineGateSeen,deadlineResult,
      deadlineMs:Math.round(performance.now()-deadlineStart),
      remainingSlots:document.querySelectorAll('[data-file-viewer-thumbnail-slot]').length};
  },{source,fast});
  console.log(engine,JSON.stringify(observed),JSON.stringify({requests,failures}));
  assert.equal(observed.fallback.strategy,'provider-dom');
  assert.equal(observed.fallback.width,960);assert.equal(observed.fallback.height,540);
  assert.ok(observed.normal.gateSeen,'The actual chart gate must have been observed');
  assert.ok(observed.fallback.pixels.green>80,'The independent non-chart shape must survive');
  assert.ok(observed.fallback.pixels.magenta>80,'The first-chart plot must be present in the thumbnail');
  assert.ok(observed.normal.redraws>=8);
  assert.ok(observed.normal.paintSeen);
  assert.equal(observed.direct.strategy,'embedded');assert.ok(observed.direct.pixels.blue>10000);
  assert.equal(observed.fastNewCharts,0);assert.equal(observed.abortSeen,true);
  assert.equal(observed.aborted,'aborted');
  assert.equal(observed.deadlineGateSeen,true,'The deadline control must reach the real chart');
  assert.equal(observed.deadlineResult,'timeout');
  assert.ok(observed.deadlineMs<2500,'The request deadline must not wait for chart convergence');
  assert.equal(observed.remainingSlots,0);
  assert.equal(requests.length,3,'The embedded image must not open an additional Worker');
  assert.deepEqual(failures,[]);
} finally {await browser.close();}
