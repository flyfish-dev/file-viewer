// No private sample: author the two original scrolling geometries directly.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import JSZip from 'jszip'
import {utils,write} from 'styled-exceljs'

const book=utils.book_new();utils.book_append_sheet(book,utils.aoa_to_sheet([['x']]),'Borders')
const zip=await JSZip.loadAsync(write(book,{type:'array',bookType:'xlsx'}))
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
zip.file('xl/styles.xml','<styleSheet xmlns="'+ns+'"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="2"><border/><border>'+['left','right','top','bottom'].map(k=>'<'+k+' style="thin"><color rgb="FF000000"/></'+k+'>').join('')+'</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="1"/></cellXfs></styleSheet>')
const ranges=['A1:AN1','A2:AD2','A3:T3','A4:J4','A5:A44','B5:B34','C5:C24','D5:D14']
const rows=Array.from({length:64},(_,r)=>'<row r="'+(r+1)+'">'+Array.from({length:45},(_,c)=>{const marked=r<4||c<4;return '<c r="'+utils.encode_col(c)+(r+1)+'"'+(marked?' s="1"':'')+'><v>1</v></c>'}).join('')+'</row>').join('')
zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+ns+'"><dimension ref="A1:AS64"/><sheetFormatPr defaultRowHeight="15" defaultColWidth="10"/><sheetData>'+rows+'</sheetData><mergeCells count="'+ranges.length+'">'+ranges.map(ref=>'<mergeCell ref="'+ref+'"/>').join('')+'</mergeCells></worksheet>')
const bytes=process.env.SPREADSHEET_592_SAMPLE?await readFile(process.env.SPREADSHEET_592_SAMPLE):await zip.generateAsync({type:'nodebuffer'})
const app=await build({stdin:{contents:`import {renderFileViewerSpreadsheet} from './dist/index.js';import {findFileViewerViewStateProvider} from '@file-viewer/core';const bytes=await fetch('/table.xlsx').then(r=>r.arrayBuffer());const instance=await renderFileViewerSpreadsheet(bytes,document.querySelector('#app'),'xlsx',{filename:'borders.xlsx',options:{fit:'none',spreadsheet:{worker:false}}});window.provider=findFileViewerViewStateProvider(instance.$el);`,resolveDir:new URL('..',import.meta.url).pathname},bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',logLevel:'silent'})
const srv=createServer((req,res)=>{switch(req.url){case '/':res.setHeader('content-type','text/html');return res.end('<!doctype html><style>html,body,#app{margin:0;width:760px;height:586px}</style><div id="app"></div><script type="module" src="/app.js"></script>');case '/app.js':res.setHeader('content-type','text/javascript');return res.end(app.outputFiles[0].contents);case '/table.xlsx':return res.end(bytes);default:res.statusCode=404;res.end()}})
await new Promise(r=>srv.listen(0,'127.0.0.1',r))
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined})
try {
  const page=await browser.newPage({viewport:{width:800,height:620},deviceScaleFactor:1})
  await page.goto('http://127.0.0.1:'+srv.address().port)
  await page.waitForFunction(()=>document.querySelector('.sheet-tab.active')&&document.querySelector('.e-virt-table-overlayer-body span[style*="border-top"]'))
  await page.evaluate(()=>window.provider.applyState({scale:1,scroll:{left:0,top:0}}))
  const geom=await page.evaluate(()=>{
    const lines=Array.from(document.querySelectorAll('.e-virt-table-overlayer-body span')).map(el=>({box:el.getBoundingClientRect(),v:!!el.style.borderLeft,h:!!el.style.borderTop}))
    const hs=[...new Set(lines.filter(l=>l.h && l.box.width>550).map(l=>Math.round(l.box.y)))].sort((a,b)=>a-b)
    const vs=lines.filter(l=>l.v&&l.box.height>250).map(l=>Math.round(l.box.x))
    const xs=[...new Set(vs)].sort((a,b)=>a-b)
    return {y:hs[3],xs:xs.slice(1,3),start:Math.min(...lines.filter(l=>l.v&&l.box.height>250).map(l=>Math.round(l.box.y)))+115}
  })
  assert.ok(Number.isFinite(geom.y)&&geom.xs.length===2)
  async function pixels(which,dy=0) {
    const data=(await page.screenshot()).toString('base64')
    return page.evaluate(async({data,which,dy,g})=>{
      const img=await createImageBitmap(await fetch('data:image/png;base64,'+data).then(r=>r.blob()))
      const canvas=new OffscreenCanvas(img.width,img.height),ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0);const rgba=ctx.getImageData(0,0,img.width,img.height).data
      const dark=(x,y)=>Math.max(...rgba.subarray((y*img.width+x)*4,(y*img.width+x)*4+3))<55
      const count=(f,n=100)=>Array.from({length:n},(_,i)=>f(i)).filter(Boolean).length
      return which==='h'?[count(i=>[-1,0,1].some(o=>dark(150+i,g.y+o)),380)]:g.xs.map(x=>count(i=>[-1,0,1].some(o=>dark(x+o,g.start+i-dy))))
    },{data,which,dy,g:geom})
  }
  const initialH=await pixels('h'),initialV=await pixels('v');assert.ok(initialH[0]>370 && initialV.every(v=>v>97))
  await page.mouse.move(400,300);await page.mouse.wheel(90,0)
  await page.waitForFunction(()=>window.provider.getState().scroll.left>60)
  assert.deepEqual(await pixels('h'),initialH)
  await page.mouse.wheel(-90,0);await page.waitForFunction(()=>window.provider.getState().scroll.left===0)
  await page.mouse.wheel(0,100);await page.waitForFunction(()=>window.provider.getState().scroll.top>=90)
  const dy=await page.evaluate(()=>Math.round(window.provider.getState().scroll.top))
  assert.deepEqual(await pixels('v',dy),initialV)
  await page.mouse.wheel(0,-100);await page.waitForFunction(()=>window.provider.getState().scroll.top===0)
  assert.deepEqual(await pixels('h'),initialH);assert.deepEqual(await pixels('v'),initialV)
  console.log('Merged perimeter pixels stayed present after horizontal/vertical scrolling and return.')
} finally {await browser.close();await new Promise(r=>srv.close(r))}
