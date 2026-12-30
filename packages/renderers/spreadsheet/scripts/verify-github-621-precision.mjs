// Build ordinary workbooks in memory; assert observed colors, not formula strings.
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { utils, write, read } from 'styled-exceljs'
import { createSpreadsheetParserContext, parseSpreadsheetWorkbook, parseSpreadsheetSheet } from '../dist/spreadsheet/worker/sheetjs/parser.js'
import { createConditionalDomBudget, prepareConditionalXml } from '../dist/spreadsheet/worker/sheetjs/conditionalXml.js'
import { readConditionalFormatting, getConditionalCellMetadata } from '../dist/spreadsheet/worker/sheetjs/conditionalFormatting.js'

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
  ['ambiguous date at midnight rollover', 'WEEKDAY(45663.9999999999,2)=2', native],
  ['no false prior day at rollover', 'WEEKDAY(45663.9999999999,2)=1', native],
  ['date before rollover tolerance', 'WEEKDAY(45663.99999999,2)=1', first],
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
zip.file(wp,sheet.replace('</sheetData>','</sheetData>'+tests.map(([,formula],i)=>cf('A'+(i+2),formula)).join('')+cf('E1:E2','A1048576="Status"')).replace(/<dimension ref="[^"]+"\/>/,'<dimension ref="A1:E'+(tests.length+1)+'"/>'))
const ctx=createSpreadsheetParserContext()
assert.equal((await parseSpreadsheetWorkbook(ctx,await zip.generateAsync({type:'arraybuffer'})))[0].type,'sheets')
const data=parseSpreadsheetSheet(ctx,{sheet:0})[0].payload.sheetData
const color=(r,c)=>data.cell?.[r+'-'+c]?.style?.backgroundColor?.toLowerCase()??null
for(const [i,[label,formula,want]] of tests.entries()) assert.equal(color(i+1,0),want,label+': '+formula)
assert.equal(color(0,4),fallback,'before the last row reference wraps')
assert.equal(color(1,4),first,'relative last row wraps to cell A1 for the second target')
console.log('PASS '+(tests.length+2)+' ordinary OOXML conditional-formatting precision controls')


// Direct reporter examples: Excel cellIs compares an absent limit with zero,
// while actual distinct cached date serials must not become equal when their
// displayed date values share one JavaScript millisecond.
for (const date1904 of [false, true]) {
  const sourceBook = utils.book_new()
  sourceBook.Workbook = { WBProps: { date1904 } }
  utils.book_append_sheet(sourceBook, utils.aoa_to_sheet([
    ['Value', 'Missing limit', 'Control'],
    ['', null, 'empty text'], [0, null, 'zero'], [-1, null, 'negative'],
    [1, null, 'positive'], ['text', null, 'text'], ['5', null, 'numeric text']
  ]), 'Blank limit')
  const epoch = date1904 ? 1462 : 0
  const dateSheet = utils.aoa_to_sheet([
    ['First date', 'Second date'],
    [45663.5 - epoch, 45663.500000001 - epoch],
    [45663.5 - epoch, 45663.5 - epoch],
    [45663.5 - epoch, 45663.5001 - epoch]
  ])
  for (const cell of ['A2', 'B2', 'A3', 'B3', 'A4', 'B4']) dateSheet[cell].z = 'yyyy-mm-dd hh:mm:ss.000'
  utils.book_append_sheet(sourceBook, dateSheet, 'Date serials')
  const archive = await JSZip.loadAsync(write(sourceBook, {type:'array',bookType:'xlsx'}))
  const styleXml = await archive.file(sp).async('string')
  const stylesWithFills = '<dxfs count="2">'+fill('FFFF0000')+fill('FF00FF00')+'</dxfs>'
  assert.match(styleXml, /<dxfs count="0"\/>/)
  archive.file(sp, styleXml.replace('<dxfs count="0"/>', stylesWithFills))
  const blankPart = 'xl/worksheets/sheet1.xml'
  const blankXml = (await archive.file(blankPart).async('string'))
    .replace(/<c r="A2"[^>]*>.*?<\/c>/, '<c r="A2" t="inlineStr"><is><t></t></is></c>')
  assert.ok(blankXml.includes('<c r="A2" t="inlineStr"><is><t></t></is></c>'))
  assert.doesNotMatch(blankXml, /<c r="B2"(?:[ >])/)
  archive.file(blankPart, blankXml.replace('</sheetData>', '</sheetData>'+
    '<conditionalFormatting sqref="A2:A7"><cfRule type="cellIs" operator="lessThanOrEqual" dxfId="0" priority="1"><formula>$B2</formula></cfRule>'+
    '<cfRule type="expression" dxfId="1" priority="2"><formula>TRUE</formula></cfRule></conditionalFormatting>'))
  const datePart = 'xl/worksheets/sheet2.xml'
  const dateXml = (await archive.file(datePart).async('string'))
    .replace(/<c r="([AB][234])"([^>]*)><v>([^<]*)<\/v><\/c>/g,
      (_match,address,attributes,value)=>'<c r="'+address+'"'+attributes+'><f>NOW()</f><v>'+value+'</v></c>')
  assert.ok(dateXml.includes(String(45663.500000001 - epoch)))
  archive.file(datePart, dateXml.replace('</sheetData>', '</sheetData>'+cf('A2:A4','A2=B2')))
  const sourceContext=createSpreadsheetParserContext()
  assert.equal((await parseSpreadsheetWorkbook(sourceContext,await archive.generateAsync({type:'arraybuffer'})))[0].type,'sheets')
  const cellColors=(sheet,count)=>{
    const data=parseSpreadsheetSheet(sourceContext,{sheet})[0].payload.sheetData
    return Array.from({length:count},(_,index)=>data.cell?.[(index+1)+'-0']?.style?.backgroundColor?.toLowerCase()??null)
  }
  assert.deepEqual(cellColors(0,6),[fallback,first,first,fallback,fallback,fallback],'blank limit and empty text remain distinct')
  assert.deepEqual(cellColors(1,3),[fallback,first,fallback],'numeric date precision and genuinely equal date control; epoch '+date1904)
}

// Only direct, unambiguous worksheet date cells may supply raw serials.
// No extra DOM is created for sheetData; nested, duplicated or shadowed
// value elements cannot fabricate a conditional numeric comparison.
const worksheetNamespace='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const observed=[]
const dates={isDateCell: address=>address==='A2',record:(...record)=>observed.push(record),invalidateAll:()=>{observed.length=0}}
const prepare=grid=>prepareConditionalXml('<x:worksheet xmlns:x="'+worksheetNamespace+'"><x:sheetData>'+grid+'</x:sheetData><x:conditionalFormatting sqref="A2"/></x:worksheet>',true,createConditionalDomBudget(),dates)
const row=cell=>'<x:row r="2">'+cell+'</x:row>'
const cell=value=>'<x:c r="A2">'+value+'</x:c>'
assert.match(prepare(row(cell('<x:v>45663.500000001</x:v>'))), /conditionalFormatting/)
assert.deepEqual(observed,[['A2','n','45663.500000001']])
for (const invalid of [
  row(cell('<x:v>1</x:v><x:v>2</x:v>')),
  row(cell('<x:v>1<!--not a literal-->2</x:v>')),
  row(cell('<x:v><x:other>1</x:other></x:v>')),
  '<x:row xmlns:x="urn:foreign">'+cell('<x:v>1</x:v>')+'</x:row>',
  row('<x:c r="A2" xmlns:x="urn:foreign"><x:v>1</x:v></x:c>'),
  row('<x:c r="B2"><x:v>1</x:v></x:c>'),
  row('<x:c r="A2" t="s"><x:v>1</x:v></x:c>')
]) {
  observed.length=0
  assert.ok(prepare(invalid))
  assert.deepEqual(observed,[],'do not admit ambiguous or unrelated cell data')
}
console.log('PASS 18 reporter value/date controls across 1900/1904 and 8 lexical admission controls')


// The cell reader accepts legal omitted coordinates, character references and
// ISO dates, and is permissive about duplicate/foreign/nested XML. Prove
// date presence separately from precision; an older serial must never color
// a later cell, even when both serials become the very same Date.
const reviewBook=utils.book_new(), reviewSheet=utils.aoa_to_sheet([['Value','Date'],[1,45663.5]])
reviewSheet.B2.z='yyyy-mm-dd hh:mm:ss'
utils.book_append_sheet(reviewBook,reviewSheet,'Case')
const reviewZip=await JSZip.loadAsync(write(reviewBook,{bookType:'xlsx',type:'array'}))
reviewZip.file(sp,(await reviewZip.file(sp).async('string')).replace('<dxfs count="0"/>','<dxfs count="2">'+fill('FFFF0000')+fill('FF00FF00')+'</dxfs>'))
const reviewBase=await reviewZip.file(wp).async('string')
const reviewDate=reviewBase.match(/<c r="B2"[^>]*>.*?<\/c>/)[0]
const reviewOther=reviewBase.match(/<c r="A2"[^>]*>.*?<\/c>/)[0]
const reviewVariants=[
  ['explicit',reviewBase,first],
  ['implicit coordinate',reviewBase.replace(' r="B2"',''),first],
  ['ISO fractional milliseconds',reviewBase.replace(reviewDate,reviewDate.replace(/><v>[^<]+<\/v>/,' t="d"><v>2025-01-06T12:00:00.1234Z</v>')),native],
  ['numeric character reference',reviewBase.replace(reviewDate,reviewDate.replace('45663.5','&#52;5663.5')),first],
  ['ordinary duplicate',reviewBase.replace(reviewDate,reviewDate+reviewDate.replace('45663.5','45664.5')),native],
  ['same-millisecond duplicate',reviewBase.replace(reviewDate,reviewDate+reviewDate.replace('45663.5','45663.500000001')),native],
  ['foreign duplicate cell',reviewBase.replace(reviewDate,reviewDate+reviewDate.replace('><v>',' xmlns="urn:foreign"><v>').replace('45663.5','45664.5')),native],
  ['foreign duplicate row',reviewBase.replace(/(<row r="2"[^>]*>.*?<\/row>)/,'$1<row r="2" xmlns="urn:foreign">'+reviewDate.replace('45663.5','45664.5')+'</row>'),native],
  ['nested value',reviewBase.replace(reviewDate,reviewDate.replace('><v>','><extLst><v>45664.5</v></extLst><v>')),native],
  ['implicit duplicate',reviewBase.replace(reviewDate,reviewDate+reviewOther+reviewDate.replace(' r="B2"','').replace('45663.5','45664.5')),native],
]
const parseReview=async (archive,name)=>{
  const bytes=await archive.generateAsync({type:'arraybuffer'})
  const wb=read(bytes,{type:'array',dense:true,cellDates:true,cellStyles:true})
  await readConditionalFormatting(bytes,wb)
  return wb.Sheets[name]
}
for(const [name,grid,want] of reviewVariants) {
  for(const [expression,color] of [['ISBLANK(B2)',fallback],['NOT(ISBLANK(B2))',first],['B2=45663.5',want]]) {
    reviewZip.file(wp, grid.replace('</sheetData>','</sheetData>'+cf('A2',expression)))
    const parsed=await parseReview(reviewZip,'Case')
    assert.ok(parsed['!data'][1][1].v instanceof Date,name)
    assert.equal(getConditionalCellMetadata(parsed,1,0)?.style?.backgroundColor?.toLowerCase()??null,color,name+': '+expression)
  }
}
const barBook=utils.book_new(),barSheet=utils.aoa_to_sheet([['Number or date'],[10],[45663.5]])
barSheet.A3.z='yyyy-mm-dd hh:mm:ss'
utils.book_append_sheet(barBook,barSheet,'DataBar')
const barZip=await JSZip.loadAsync(write(barBook,{type:'array',bookType:'xlsx'})),barBase=await barZip.file(wp).async('string')
const barDate=barBase.match(/<c r="A3"[^>]*>.*?<\/c>/)[0]
const unknownBarDate=barBase.replace(barDate,barDate.replace(/><v>[^<]+<\/v>/,' t="d"><v>2025-01-06T12:00:00.1234Z</v>'))
const barRule=limits=>'<conditionalFormatting sqref="A2:A3"><cfRule type="dataBar" priority="1"><dataBar minLength="10" maxLength="90">'+limits+'<color rgb="FFFF0000"/></dataBar></cfRule></conditionalFormatting>'
const autoLimits='<cfvo type="min"/><cfvo type="max"/>'
const fixedLimits='<cfvo type="num" val="0"/><cfvo type="num" val="20"/>'
for(const [name,grid,limits,want] of [
  ['bar explicit',barBase,autoLimits,[10,90]],
  ['bar implicit',barBase.replace(' r="A3"',''),autoLimits,[10,90]],
  ['bar unknown date and sampled limits',unknownBarDate,autoLimits,[null,null]],
  ['bar unknown date and fixed limits',unknownBarDate,fixedLimits,[50,null]]
]) {
  barZip.file(wp, grid.replace('</sheetData>','</sheetData>'+barRule(limits)))
  const parsed=await parseReview(barZip,'DataBar')
  assert.deepEqual([1,2].map(row=>getConditionalCellMetadata(parsed,row,0)?.dataBar?.end??null),want,name)
}
console.log('PASS 30 date existence/precision controls and 4 data-bar controls')

// The reader's literal row delimiter does not recognize </row >, although
// it is valid XML. An implicit next-row cell can overwrite the preceding
// coordinate with a distinct serial at the very same displayed millisecond.
const lexicalBook=utils.book_new(),lexicalSheet=utils.aoa_to_sheet([['Value','Date'],[1,45663.5],[2,45663.500000001]])
lexicalSheet.B2.z='yyyy-mm-dd hh:mm:ss.000'
lexicalSheet.B3.z='yyyy-mm-dd hh:mm:ss.000'
utils.book_append_sheet(lexicalBook,lexicalSheet,'Lexical dates')
const lexicalZip=await JSZip.loadAsync(write(lexicalBook,{type:'array',bookType:'xlsx'}))
lexicalZip.file(sp,(await lexicalZip.file(sp).async('string')).replace('<dxfs count="0"/>','<dxfs count="2">'+fill('FFFF0000')+fill('FF00FF00')+'</dxfs>'))
const lexicalBase=(await lexicalZip.file(wp).async('string')).replace(' r="B3"','')
for(const [label,grid,rawExpected,want] of [
  ['normal row',lexicalBase,[45663.5,45663.500000001],first],
  ['legal row closing whitespace',lexicalBase.replace(/(<row r="2"[^>]*>.*?)(<\/row>)/,'$1</row >'),[45663.500000001,null],native]
]){
  lexicalZip.file(wp,grid.replace('</sheetData>','</sheetData>'+cf('A2','B2=45663.5')))
  const bytes=await lexicalZip.generateAsync({type:'arraybuffer'})
  const raw=read(bytes,{type:'array',dense:true,cellDates:false}).Sheets['Lexical dates']['!data']
  assert.deepEqual([raw[1]?.[1]?.v??null,raw[2]?.[1]?.v??null],rawExpected,label)
  const parsed=await parseReview(lexicalZip,'Lexical dates')
  assert.equal(getConditionalCellMetadata(parsed,1,0)?.style?.backgroundColor?.toLowerCase()??null,want,label)
}
console.log('PASS 2 actual reader lexical row/implicit coordinate controls')
