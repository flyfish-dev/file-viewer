import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { utils, write } from 'styled-exceljs'
import JSZip from 'jszip'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchBrowserForTest } from '../../../build-support/browser-test-launch.mjs'

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = await mkdtemp(join(tmpdir(), 'spreadsheet-611-gridlines-'))
const output = resolve(process.env.FILE_VIEWER_611_GRID_EVIDENCE || join(packageDir, '../../../output/issue-611-gridlines'))
await mkdir(output, { recursive: true })

const book = utils.book_new()
const names = ['Hidden grid', 'Visible grid']
for (const name of names) {
  const sheet = utils.aoa_to_sheet([[name], ['', 'Explicit border'], ['Keep cell content']])
  sheet['!cols'] = [{ wpx: 128 }, { wpx: 128 }]
  utils.book_append_sheet(book, sheet, name)
}
const zip = await JSZip.loadAsync(write(book, { type: 'array', bookType: 'xlsx' }))
const styles = await zip.file('xl/styles.xml').async('string')
assert.match(styles, /<borders count="1">/)
assert.match(styles, /<cellXfs count="1">/)
zip.file('xl/styles.xml', styles
  .replace('<borders count="1">', '<borders count="2">')
  .replace('</borders>', '<border><bottom style="medium"><color rgb="FFFF0000"/></bottom></border></borders>')
  .replace('<cellXfs count="1">', '<cellXfs count="2">')
  .replace('</cellXfs>', '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/></cellXfs>'))

for (const [index, name] of names.entries()) {
  const path = `xl/worksheets/sheet${index + 1}.xml`
  const xml = await zip.file(path).async('string')
  const sheetViews = `<sheetViews><sheetView workbookViewId="0" showGridLines="${index ? 1 : 0}"/></sheetViews>`
  assert.match(xml, /<sheetViews>[\s\S]*?<\/sheetViews>/, name)
  zip.file(path, xml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, sheetViews).replace('<c r="B2"', '<c r="B2" s="1"'))
}
await writeFile(join(root, 'gridlines.xlsx'), await zip.generateAsync({ type: 'nodebuffer' }))
await copyFile(join(packageDir, 'dist/worker/sheet.worker.js'), join(root, 'sheet.worker.js'))
await copyFile(join(packageDir, 'dist/worker/sheet.codepages.js'), join(root, 'sheet.codepages.js'))
await writeFile(join(root, 'index.html'), '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body,#app{height:100%;margin:0}#app{height:500px}</style><div id="app"></div><script type="module" src="/main.js"></script>')
await build({
  stdin: { contents: `
import { renderFileViewerSpreadsheet } from ${JSON.stringify(join(packageDir, 'dist/index.js'))};
window.openSample=async worker=>{
  window.viewer?.unmount();
  const host=document.getElementById('app');host.replaceChildren();
  const bytes=await(await fetch('/gridlines.xlsx')).arrayBuffer();
  window.viewer=await renderFileViewerSpreadsheet(bytes,host,'xlsx',{filename:'gridlines.xlsx',options:{theme:'light',spreadsheet:{worker,workerUrl:'/sheet.worker.js',fillViewport:true}}});
};
window.ready=true;
`, resolveDir: packageDir }, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', outfile: join(root, 'main.js'), logLevel: 'warning'
})
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://localhost').pathname
    const asset = path === '/' ? 'index.html' : path.slice(1)
    if (!['index.html','main.js','gridlines.xlsx','sheet.worker.js'].includes(asset)) throw new Error('Unknown asset')
    response.setHeader('Content-Type', ({ '.html':'text/html', '.js':'text/javascript', '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })[extname(asset)])
    response.end(await readFile(join(root,asset)))
  } catch { response.writeHead(404); response.end() }
})
const countPixels = (image, x1, y1, x2, y2, color) => {
  let total=0
  for (let y=y1;y<y2;y++) for (let x=x1;x<x2;x++) {
    const i=(y*image.width+x)*4
    const [r,g,b]=image.data.subarray(i,i+3)
    if (color==='red' ? r>170&&g<120&&b<120 : Math.min(r,g,b)<245&&Math.max(r,g,b)-Math.min(r,g,b)<55) total++
  }
  return total
}
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base=`http://127.0.0.1:${server.address().port}`
  const browser=await launchBrowserForTest(chromium,'chromium',{args:['--no-sandbox','--disable-dev-shm-usage']})
  try {
    for (const worker of [false,true]) {
      const page=await browser.newPage({viewport:{width:1000,height:560},deviceScaleFactor:1})
      const errors=[],external=[]
      page.on('pageerror',error=>errors.push(error.message))
      page.on('request',request=>{if(!request.url().startsWith(base)&&!request.url().startsWith('data:'))external.push(request.url())})
      await page.goto(base);await page.waitForFunction(()=>window.ready)
      await page.evaluate(worker=>window.openSample(worker),worker)
      await page.waitForFunction(()=>!!document.querySelector('.excel-wrapper .loading.hidden'),undefined,{timeout:20000})
      const results=[]
      for (const [index,name] of ['Hidden grid','Visible grid','Hidden grid'].entries()) {
        await page.getByRole('button',{name,exact:true}).click()
        await page.waitForTimeout(500)
        await page.waitForFunction(()=>!!document.querySelector('.excel-wrapper .loading.hidden'))
        const bytes=await page.locator('.excel-wrapper .table-host').screenshot()
        const png=PNG.sync.read(bytes)
        results.push({
          grid:countPixels(png,400,160,800,300,'grid'),
          header:countPixels(png,400,0,800,22,'grid'),
          authored:countPixels(png,100,30,350,125,'red')
        })
        await writeFile(join(output,`${worker?'worker':'main'}-${index}.png`),bytes)
      }
      console.log(worker?'worker':'main',results)
      assert.ok(results[0].grid<100&&results[1].grid>500&&results[2].grid<100,JSON.stringify(results))
      for (const result of results) {
        assert.ok(result.header>1000,JSON.stringify(result))
        assert.ok(result.authored>20,JSON.stringify(result))
      }
      assert.deepEqual(errors,[]);assert.deepEqual(external,[])
      await page.close()
    }
  } finally { await browser.close() }
} finally { await new Promise(resolve=>server.close(resolve));await rm(root,{recursive:true,force:true}) }
console.log('[spreadsheet] #611 per-sheet gridline visibility, authored borders, headings and offline Worker/main-thread paths passed.')
