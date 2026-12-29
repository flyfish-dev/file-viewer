// Dense, generated OOXML only. No customer files, network, screenshots or Office installation needed.
import assert from 'node:assert/strict'
import { read, write, utils } from 'styled-exceljs'
import JSZip from 'jszip'
import { createSpreadsheetParserContext, parseSpreadsheetWorkbook, parseSpreadsheetSheet } from '../dist/spreadsheet/worker/sheetjs/parser.js'
import { prepareRepeatedBlankStyles } from '../dist/spreadsheet/worker/sheetjs/repeatedBlankStyles.js'
import { largestWorksheetPart, STYLE_COMPACTION_MIN } from '../dist/spreadsheet/worksheetSize.js'

const book=utils.book_new()
const sheet=utils.aoa_to_sheet([['fixture']])
sheet.B1={t:'n',v:0,s:{fill:{patternType:'solid',fgColor:{rgb:'FFCC3366'}},border:{left:{style:'thin',color:{rgb:'FF112233'}}}}}
sheet.C1={t:'n',v:0,s:{numFmt:'0.00',alignment:{wrapText:true}}}; sheet['!ref']='A1:C1'
utils.book_append_sheet(book,sheet,'Synthetic')
const source=await JSZip.loadAsync(write(book,{type:'array',bookType:'xlsx',cellStyles:true}))
// Author a small, explicit XF table instead of depending on how a writer
// interprets its optional styling API. The reference reads exactly these bytes.
const styles = '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><name val="Calibri"/><sz val="11"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFCC3366"/></patternFill></fill></fills><borders count="2"><border/><border><left style="thin"><color rgb="FF112233"/></left></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1"/></xf></cellXfs></styleSheet>'
source.file('xl/styles.xml',styles)
const part='xl/worksheets/sheet1.xml'
const original=(await source.file(part).async('string')).replace(/<c r="([BC])1"[^>]*>/g,(_,col)=>'<c r="'+col+'1" s="'+(col==='B'?1:2)+'">')
const ids=['B','C'].map(col=>Number(original.match(new RegExp('<c r="'+col+'1" s="(\\d+)"'))?.[1]));assert.ok(ids.every(Number.isInteger));assert.notEqual(ids[0],ids[1])
const rows=[];const width=88,height=102
for(let r=2;r<=height;r++){
  let cells='';for(let c=0;c<width;c++)cells+='<c r="'+utils.encode_col(c)+r+'" s="'+ids[c<width/2?0:1]+'"/>'
  rows.push('<row r="'+r+'">'+cells+'</row>')
}
const filled=original.replace(/<dimension ref="[^"]*"/,'<dimension ref="A1:CJ102"').replace('</sheetData>',rows.join('')+'</sheetData>')
// Producer-preserved whitespace pads bytes without allocating a 380k-cell fixture.
const large=filled+'\n'.repeat(STYLE_COMPACTION_MIN)
source.file(part,large)
const bytes=await source.generateAsync({type:'arraybuffer',compression:'DEFLATE'})
assert.ok(largestWorksheetPart(bytes)>STYLE_COMPACTION_MIN)
const opts={type:'array',dense:true,cellStyles:true,browserPixels:true,cellDates:true,drawings:true}
const stable=read(bytes,opts),plan=await prepareRepeatedBlankStyles(bytes);assert.ok(plan)
const optimized=read(plan.data,opts);assert.equal(plan.restore(optimized),true)
const {['!data']: expectedCells, ...expectedInfo} = stable.Sheets.Synthetic
const {['!data']: actualCells, ...actualInfo} = optimized.Sheets.Synthetic
assert.deepEqual(actualInfo, expectedInfo)
assert.equal(actualCells.length, expectedCells.length)
for (const [r,row] of expectedCells.entries()) {
  assert.equal(actualCells[r].length, row.length)
  for (const [c, expected] of row.entries()) {
    // Compare each *entire* CellObject independently to avoid allocating a huge
    // diagnostic on failure. Includes property presence, s, z and w.
    assert.deepEqual(actualCells[r][c], expected, utils.encode_cell({r,c}))
  }
}
assert.equal(actualCells[2][50].z, '0.00')
// Repeated blank XF objects may be shared inside the reader. The writable
// display metadata that the public sheet API returns must never alias.
const context = createSpreadsheetParserContext()
assert.equal((await parseSpreadsheetWorkbook(context, bytes))[0].type, 'sheets')
const window = () => parseSpreadsheetSheet(context, {sheet: 0, startRow: 1, pageSize: 3})[0].payload.sheetData
const shown = window()
const left = shown.cell['0-0'].style, right = shown.cell['0-1'].style
assert.deepEqual(left, right)
assert.notEqual(left, right)
assert.equal(left.backgroundColor.toUpperCase(), '#CC3366')
assert.equal(right.borderLeft, left.borderLeft)
left.backgroundColor = '#ED9900'
assert.equal(right.backgroundColor.toUpperCase(), '#CC3366')
assert.equal(window().cell['0-0'].style.backgroundColor.toUpperCase(), '#CC3366')
source.file(part,large.replace('<sheetData>','<sheetData><row r="103"><c r="A103"><f t="array" ref="A103:A104">1</f><v>1</v></c></row>'))
assert.equal(await prepareRepeatedBlankStyles(await source.generateAsync({type:'arraybuffer'})), undefined)
source.file(part,large.replace('</sheetData>','<row r="102"><c r="B102" s="1"/></row></sheetData>'))
assert.equal(await prepareRepeatedBlankStyles(await source.generateAsync({type:'arraybuffer'})), undefined)
assert.equal(largestWorksheetPart(Uint8Array.of(0,1,2).buffer),0)
console.log('Dense blank style runs: every stored address, XF and value matches the reference; array formulas remain on the ordinary read path.')
