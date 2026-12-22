// Independent dBASE / BIFF fixtures; none are written by the implementation under test.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { chromium } from 'playwright'
import { createSpreadsheetParserContext, handleSpreadsheetWorkerRequest as handle } from '../dist/spreadsheet/worker/sheetjs/index.js'
import { utils, write } from 'styled-exceljs'

const word = n => Uint8Array.of(n & 255, n >> 8)
const dword = n => Uint8Array.of(n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24)
const join = (...a) => Uint8Array.from(a.flatMap(x => Array.from(x)))
const rec = (id, data) => join(word(id), word(data.length), data)
const eof = rec(0x000a, [])
const russian = [0x8f, 0xe0, 0xa8, 0xa2, 0xa5, 0xe2]
const latin = new TextEncoder().encode('Hello!')
function dbf(language, payload) {
  const bytes = new Uint8Array(79), v = new DataView(bytes.buffer)
  bytes.set([3, 126, 1, 1]); v.setUint32(4, 2, true); v.setUint16(8, 65, true); v.setUint16(10, 7, true)
  bytes[29] = language; bytes.set([78, 65, 77, 69], 32); bytes[43] = 67; bytes[48] = 6; bytes[64] = 13
  bytes[65] = 32; bytes.set(payload, 66); bytes[72] = 32; bytes.set(latin, 73)
  return bytes
}
function biff(version) {
  const bof = type => rec(({2:0x0009,3:0x0209,4:0x0409,5:0x0809})[version], version===2 ? join(word(2), word(type)) : version===5 ? join(word(0x0500), word(type), word(2412), word(1993)) : join(word(0),word(type),word(0)))
  const label = (r, text) => rec(version===2 ? 4 : 0x204, version===2 ? join(word(r),word(0),[0,0,0,text.length],text) : join(word(r),word(0),word(0),word(text.length),text))
  const cp = rec(0x42, word(866))
  const ws = join(bof(16),cp,label(0,russian),label(1,latin),eof)
  if(version!==5) return ws
  const bounds = offset => rec(0x85, join(dword(offset),[0,0,1,83]))
  const pos = join(bof(5),cp,bounds(0),eof).length
  return join(bof(5),cp,bounds(pos),eof,ws)
}
const book = utils.book_new();utils.book_append_sheet(book, utils.aoa_to_sheet([['Modern']]), 'Modern')
const tests = [
  ['xlsx', Array.from(new Uint8Array(write(book,{type:'array',bookType:'xlsx'}))),['Modern']],
  ['dbf', Array.from(dbf(0x65, russian)), ['NAME','Привет','Hello!']],
  ['dbf', Array.from(dbf(0xc9, [0xcf,0xf0,0xe8,0xe2,0xe5,0xf2])),['NAME','Привет','Hello!']],
  ...[2,3,4,5].map(version=>['xls',Array.from(biff(version)),['Привет','Hello!']])
]
for(const [type, bytes, expected] of tests){
  const c=createSpreadsheetParserContext();const first=await handle(c,{type:'parseWorkbook',payload:{workbook:Uint8Array.from(bytes).buffer,fileType:type}})
  assert.equal(first[0].type,'sheets')
  const [result]=await handle(c,{type:'parseSheet',payload:{sheet:0}})
  assert.deepEqual(result.payload.sheetData.data.map(r=>r[0]),expected)
}
const urls=new Map()
const srv=createServer(async(req,res)=>{
  const u=req.url.split('?')[0];urls.set(u,(urls.get(u)||0)+1)
  if(u==='/')return res.end('<!doctype html>')
  if(!['/sheet.worker.js','/sheet.codepages.js'].includes(u)){res.statusCode=404;return res.end()}
  res.setHeader('content-type','text/javascript');res.end(await readFile(new URL('../dist/worker'+u,import.meta.url)))
})
await new Promise(r=>srv.listen(0,'127.0.0.1',r))
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox','--disable-dev-shm-usage']})
try {const page=await browser.newPage();await page.goto('http://127.0.0.1:'+srv.address().port)
  await page.evaluate(()=>{window.worker=new Worker('/sheet.worker.js',{type:'module'});window.request=msg=>new Promise((resolve,reject)=>{window.worker.onmessage=e=>resolve(e.data);window.worker.onerror=()=>reject(Error('spreadsheet worker failed'));window.worker.postMessage(msg)})})
  for(const [i,[type,bytes,expected]] of tests.entries()){
    const actual=await page.evaluate(async({type,bytes})=>{const first=await window.request({type:'parseWorkbook',payload:{workbook:Uint8Array.from(bytes).buffer,fileType:type}});if(first.type!=='sheets')throw Error('Workbook was not read');const next=await window.request({type:'parseSheet',payload:{sheet:0}});return next.payload.sheetData.data.map(r=>r[0])},{type,bytes})
    assert.deepEqual(actual,expected)
    assert.equal(urls.get('/sheet.codepages.js')||0,i===0?0:1)
  }
  console.log('Direct ESM + real Worker: Unicode XLSX, CP866 and CP1251 DBF and BIFF2–5 passed; codec fetched zero times for XLSX and only once for all legacy opens.')
} finally{await browser.close();await new Promise(r=>srv.close(r))}
