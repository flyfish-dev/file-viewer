// Build ordinary workbooks in memory; assert observed colors, not formula strings.
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { utils, write } from 'styled-exceljs'
import { createSpreadsheetParserContext, parseSpreadsheetWorkbook, parseSpreadsheetSheet } from '../dist/spreadsheet/worker/sheetjs/parser.js'

const first = '#ff0000', fallback = '#00ff00', native = null
const tests = [
  ['numeric text', '"5"*1=5', first],
  ['precision boundary', '0.1+0.2=0.3', native],
  ['INT near a boundary', 'INT(0.58*100)=58', native],
  ['tiny cancelling residual', '1.00000000000001-1>0', native],
  ['conservative text collation', '"Água">"M"', native],
  ['ligature', '"œuf"="oeuf"', first],
  ['German sharp s', '"straße"="STRASSE"', first],
  ['decomposed accent', '"café"="cafe\u0301"', first],
  ['soft hyphen', '"co\u00adop"="coop"', first],
  ['genuine zero', '0=0', first],
  ['genuine formula error', '1/0', fallback],
  ['date just before midnight', 'WEEKDAY(45663.9999999999,2)=1', first],
  ['numeric coercion of empty cell', '$D$1*2=0', first],
  ['blank reference', 'ISBLANK($D$1)', first],
  ['space is not blank', 'ISBLANK(" ")', fallback],
  ['empty text is not blank', 'ISBLANK("")', fallback],
  ['uncached formula', '$B$2=0', native],
  ['unsupported array formula', '$C$2=0', native],
  ['known cached formula', '$B$3=10', first],
  ['no-cache nonblank test', 'ISBLANK($B$2)', native],
  ['known false', '2<1', fallback],
  ['case-insensitive ASCII', '"Ready"="READY"', first],
]
const book = utils.book_new()
utils.book_append_sheet(book, utils.aoa_to_sheet([['Status','Formula','Array'], ...tests.map(([label])=>[label])]), 'Targets')
const zip = await JSZip.loadAsync(write(book,{type:'array',bookType:'xlsx'}))
const sp='xl/styles.xml', wp='xl/worksheets/sheet1.xml'
const styles=await zip.file(sp).async('string')
const fill=c=>'<dxf><fill><patternFill><bgColor rgb="'+c+'"/></patternFill></fill></dxf>'
zip.file(sp,styles.replace('<dxfs count="0"/>','<dxfs count="2">'+fill('FFFF0000')+fill('FF00FF00')+'</dxfs>'))
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function cf(ref, formula) {return '<conditionalFormatting sqref="'+ref+'"><cfRule type="expression" dxfId="0" priority="1"><formula>'+escape(formula)+'</formula></cfRule><cfRule type="expression" dxfId="1" priority="2"><formula>TRUE</formula></cfRule></conditionalFormatting>'}
let sheet=await zip.file(wp).async('string')
sheet=sheet.replace(/(<row r="2"[^>]*>.*?)<\/row>/, '$1<c r="B2"><f>AVERAGE(5,5)</f></c><c r="C2"><f t="array" ref="C2">AVERAGE(5,5)</f></c></row>').replace(/(<row r="3"[^>]*>.*?)<\/row>/,'$1<c r="B3"><f>AVERAGE(5,5)</f><v>10</v></c></row>')
assert.ok(sheet.includes('<c r="C2">'))
zip.file(wp,sheet.replace('</sheetData>','</sheetData>'+tests.map(([,formula],i)=>cf('A'+(i+2),formula)).join('')+cf('E1:E2','A1048576="Status"')).replace(/<dimension ref="[^"]+"\/>/,'<dimension ref="A1:E24"/>'))
const ctx=createSpreadsheetParserContext()
assert.equal((await parseSpreadsheetWorkbook(ctx,await zip.generateAsync({type:'arraybuffer'})))[0].type,'sheets')
const data=parseSpreadsheetSheet(ctx,{sheet:0})[0].payload.sheetData
const color=(r,c)=>data.cell?.[r+'-'+c]?.style?.backgroundColor?.toLowerCase()??null
for(const [i,[label,formula,want]] of tests.entries()) assert.equal(color(i+1,0),want,label+': '+formula)
assert.equal(color(0,4),fallback,'before the last row reference wraps')
assert.equal(color(1,4),first,'relative last row wraps to cell A1 for the second target')
console.log('PASS '+(tests.length+2)+' ordinary OOXML conditional-formatting precision controls')
