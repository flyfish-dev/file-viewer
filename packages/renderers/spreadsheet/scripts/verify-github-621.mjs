import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { utils, write } from 'styled-exceljs'
import { createSpreadsheetParserContext, parseSpreadsheetWorkbook, parseSpreadsheetSheet } from '../dist/spreadsheet/worker/sheetjs/parser.js'

// Generate ordinary OOXML rather than checking a binary or customer workbook into the repository.
const red = 'FFFF0000', green = 'FF00FF00', blue = 'FF0000FF'
const solid = color => '<fill><patternFill><bgColor rgb="' + color + '"/></patternFill></fill>'
const font = color => '<font><color rgb="' + color + '"/></font>'
const styles = [
  solid(red), solid(green) + font(blue), font(red),
  '<fill><patternFill><bgColor indexed="10"/></patternFill></fill>',
  '<fill><patternFill patternType="darkGrid"><fgColor rgb="FFFF0000"/><bgColor rgb="FFAA0000"/></patternFill></fill>',
  '<fill><patternFill patternType="none"><bgColor rgb="FFFF0000"/></patternFill></fill>',
  '<fill><gradientFill><stop position="0"><color rgb="FFFF0000"/></stop><stop position="1"><color rgb="FF0000FF"/></stop></gradientFill></fill>',
  '<fill><patternFill patternType="darkGrid"><fgColor rgb="FFFF0000"/></patternFill></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FFFF0000"/></patternFill></fill>',
  '<font><b/><color indexed="10"/></font>',
]
const book = utils.book_new(), rows = [['Value'], ['Late'], ['On time']]
const groups = []
let priority = 0
const rule = (type, dxf, body = '', extra = '') =>
  '<cfRule type="' + type + '" priority="' + (++priority) + '"' +
  (dxf == null ? '' : ' dxfId="' + dxf + '"') + extra + '>' + body + '</cfRule>'
const formula = source => '<formula>' + source + '</formula>'
const expression = (source, dxf, stop = false) => rule('expression', dxf, formula(source), stop ? ' stopIfTrue="1"' : '')
const group = (ref, rules) => '<conditionalFormatting sqref="' + ref + '">' + rules + '</conditionalFormatting>'
groups.push(group('A2:A3', rule('containsText', 0, formula('NOT(ISERROR(SEARCH("Late",A2)))'), ' operator="containsText" text="Late"') + rule('expression', 1, formula('NOT(ISBLANK(A2))'))))
const cases = []
const linkedId = '{01020304-0506-4708-9000-000000000001}'
function add(label, high, background, color, options = {}) {
  rows.push([options.numeric ? 10 : label])
  const row = rows.length
  groups.push(group('A' + row, high + expression('TRUE', 1)))
  cases.push({ label, row, background, color, ...options })
}
const redCSS = '#ff0000', greenCSS = '#00ff00', blueCSS = '#0000ff'
const bar = '<dataBar><cfvo type="num" val="0"/><cfvo type="num" val="20"/><color rgb="FF0000FF"/></dataBar>'
const unknownBar = '<dataBar><cfvo type="formula" val="A1"/><cfvo type="max"/><color rgb="FFFF0000"/></dataBar>'

add('known high fill', expression('TRUE', 0), redCSS, blueCSS)
add('unknown fill only', rule('duplicateValues', 0), null, blueCSS)
add('bottom three', rule('top10', 0, '', ' rank="3" bottom="1"'), null, blueCSS)
add('unsupported cellIs between', rule('cellIs', 0, formula('1') + formula('3'), ' operator="between"'), null, blueCSS)
add('unsupported TODAY', expression('TODAY()&gt;0', 0), null, blueCSS)
add('color scale claims only fill', rule('colorScale', null, '<colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFFF0000"/><color rgb="FF00FF00"/></colorScale>'), null, blueCSS)
for (const [index, name] of [[3,'indexed'],[4,'hatch'],[5,'none'],[6,'gradient']]) {
  add('unrenderable high ' + name + ' background', expression('TRUE', index), null, blueCSS)
}
for (const [index, name] of [[7,'hatch'],[8,'solid']]) {
  add(name + ' foreground alone does not set background', expression('TRUE', index), greenCSS, blueCSS)
}
add('partial font', expression('TRUE', 9), greenCSS, null, { bold: true })
add('unknown font only', rule('duplicateValues', 2), greenCSS, null)
add('known false stop', expression('FALSE', 0, true), greenCSS, blueCSS)
add('known true stop', expression('TRUE', 0, true), redCSS, null)
add('undecidable stop', rule('duplicateValues', 0, '', ' stopIfTrue="1"'), null, null)
add('preserve proven high fill', expression('TRUE', 0) + rule('duplicateValues', 0), redCSS, blueCSS)
add('unreadable style on false condition', expression('FALSE', 3), greenCSS, blueCSS)
add('non-stop icon plus known bar plus fill/font', rule('iconSet',null,'<iconSet><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="66"/></iconSet>') + rule('dataBar', null, bar), greenCSS, blueCSS, { numeric: true, bar: true })
add('unsupported bar does not replace fill or display a lower bar', rule('dataBar',null,unknownBar) + rule('dataBar',null,bar), greenCSS, blueCSS, { numeric: true })
add('unknown stop preserves proven higher fill', expression('TRUE',0) + rule('duplicateValues',2,'',' stopIfTrue="1"'), redCSS, null)
const link = '<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:id>' + linkedId + '</x14:id></ext></extLst>'
add('linked x14 bar refines the same base rule', rule('dataBar',null,bar + link), greenCSS, blueCSS, { numeric: true, bar: true, refined: true })
const linkedAddress = 'A' + rows.length
const extension = '<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:conditionalFormattings><x14:conditionalFormatting><x14:cfRule type="dataBar" id="' + linkedId + '"><x14:dataBar gradient="0"><x14:cfvo type="num"><xm:f>0</xm:f></x14:cfvo><x14:cfvo type="num"><xm:f>20</xm:f></x14:cfvo><x14:fillColor rgb="FFFF8800"/></x14:dataBar></x14:cfRule><xm:sqref>' + linkedAddress + '</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>'
rows.push(['Native control'])
utils.book_append_sheet(book, utils.aoa_to_sheet(rows), 'Statuses')
const sparseRows = Array.from({length: 140}, (_, i) => ['Status ' + i, 'B ' + i])
utils.book_append_sheet(book, utils.aoa_to_sheet(sparseRows), 'Sparse 65')
utils.book_append_sheet(book, utils.aoa_to_sheet(sparseRows), 'Overflow envelope')
const days = [['Serial','Expected','Mode']]
const weekGroups = []
for (let mode = 11; mode <= 17; mode++) {
  const start = days.length + 1
  for (let i = 0; i < 7; i++) days.push([45663 + i, (1+i+7-(mode-10)%7)%7+1, mode])
  const area = 'A' + start + ':A' + (start+6)
  weekGroups.push(group(area, expression('WEEKDAY(A'+start+',C'+start+')=B'+start,0) + expression('TRUE',1)))
}
days.push([45663,1,10])
weekGroups.push(group('A'+days.length, expression('WEEKDAY(45663,10)&gt;0',0) + expression('TRUE',1)))
utils.book_append_sheet(book,utils.aoa_to_sheet(days),'Weekdays')
const longNote = 'Late ' + 'x'.repeat(496)
const longFormula = 'NOT(' + ' '.repeat(243) + 'FALSE)'
utils.book_append_sheet(book,utils.aoa_to_sheet([['Note'],[longNote],[longNote],[10]]),'Known high effect')
const budgetRules = (ref, includeFirst) => group(ref, (includeFirst ? expression('TRUE',0) : '') + rule('containsText',0,formula('NOT(ISERROR(SEARCH("Late",'+ref+')))'),' text="Late" operator="containsText"') + expression('NOT(ISBLANK('+ref+'))',1))
const noteGroups = [budgetRules('A2',true),budgetRules('A3',false),group('A4',rule('dataBar',null,bar)+expression('TRUE',0)+expression(longFormula,null)+expression(longFormula,null)+expression(longFormula,null)+expression('TRUE',1))]
const zip = await JSZip.loadAsync(write(book, { type:'array', bookType:'xlsx' }))
const stylePart = 'xl/styles.xml', sheetPart = 'xl/worksheets/sheet1.xml'
const styleXml = await zip.file(stylePart).async('string')
const dxfs = '<dxfs count="' + styles.length + '">' + styles.map(style => '<dxf>' + style + '</dxf>').join('') + '</dxfs>'
assert.ok(!/<dxf[ >]/.test(styleXml), 'unexpected nonempty differential styles in writer output')
zip.file(stylePart, /<dxfs\b[^>]*\/>/.test(styleXml) ? styleXml.replace(/<dxfs\b[^>]*\/>/, dxfs) : styleXml.replace('</styleSheet>', dxfs + '</styleSheet>'))
const sheetXml = await zip.file(sheetPart).async('string')
zip.file(sheetPart, sheetXml.replace('</sheetData>', '</sheetData>' + groups.join('')).replace('</worksheet>', extension + '</worksheet>'))
const addSparseRules = async (part, areas) => {
  const original = await zip.file(part).async('string')
  const upper = group(areas.join(' '), expression('TRUE', 0))
  const lower = group('A2:A140', expression('TRUE', 1))
  zip.file(part, original.replace('</sheetData>', '</sheetData>' + upper + lower + group('B2', expression('TRUE',1))))
}
await addSparseRules('xl/worksheets/sheet2.xml', [...Array.from({length:64}, (_,i)=>'A'+(4+i*2)), 'A2'])
await addSparseRules('xl/worksheets/sheet3.xml', [...Array.from({length:64}, (_,i)=>'A'+(10+i*2)), 'A2','A6'])
for (const [part,rules] of [['xl/worksheets/sheet4.xml',weekGroups],['xl/worksheets/sheet5.xml',noteGroups]]) {
  const original = await zip.file(part).async('string')
  zip.file(part,original.replace('</sheetData>','</sheetData>'+rules.join('')))
}
const context = createSpreadsheetParserContext()
const loaded = await parseSpreadsheetWorkbook(context, await zip.generateAsync({ type: 'arraybuffer' }))
assert.equal(loaded[0].type, 'sheets')
const data = parseSpreadsheetSheet(context, { sheet: 0 })[0].payload.sheetData
const cell = row => data.cell?.[(row - 1) + '-0'] || {}
const css = value => value?.toLowerCase() ?? null
assert.equal(css(cell(2).style?.backgroundColor), redCSS, 'Late must not be green')
assert.equal(css(cell(3).style?.backgroundColor), greenCSS, 'On time must still be green')
const native = css(cell(rows.length).style?.color)
for (const { label, row, background, color, bar: hasBar, bold, refined } of cases) {
  const { style, dataBar } = cell(row)
  assert.equal(css(style?.backgroundColor), background, label + ': fill')
  assert.equal(css(style?.color), color ?? native, label + ': font')
  assert.equal(style?.fontWeight === 'bold', !!bold, label + ': bold')
  assert.equal(!!dataBar, !!hasBar, label + ': data bar')
  if (hasBar) {
    assert.equal(dataBar.end, 50, label + ': bar width')
    assert.equal(css(dataBar.color), refined ? '#ff8800' : blueCSS, label + ': base/extension color')
    assert.equal(dataBar.gradient, !refined, label + ': base/extension gradient')
  }
}
for (const [index, expected] of [
  [1, { '1-0':redCSS, '2-0':greenCSS, '3-0':redCSS, '1-1':greenCSS }],
  [2, { '1-0':null, '3-0':null, '6-0':greenCSS, '9-0':redCSS, '1-1':greenCSS }],
]) {
  const cells = parseSpreadsheetSheet(context,{sheet:index})[0].payload.sheetData.cell || {}
  for (const [address, fill] of Object.entries(expected)) {
    assert.equal(css(cells[address]?.style?.backgroundColor), fill, 'bounded range handling, sheet ' + index + ' cell ' + address)
  }
}
const weekCells = parseSpreadsheetSheet(context,{sheet:3})[0].payload.sheetData.cell || {}
for (let i = 1; i < days.length; i++) {
  assert.equal(css(weekCells[i+'-0']?.style?.backgroundColor), i===days.length-1 ? greenCSS : redCSS, 'weekday row '+i)
}
const notes = parseSpreadsheetSheet(context,{sheet:4})[0].payload.sheetData.cell || {}
for (const address of ['1-0','2-0','3-0']) {
  assert.equal(css(notes[address]?.style?.backgroundColor), redCSS, 'exhausted lower priority budget must preserve proven red: '+address)
}
assert.equal(notes['3-0']?.dataBar?.end,50,'proven higher data bar survives a lower evaluation budget')
console.log('Passed: red/green minimal example, '+cases.length+' style controls, 9 range checks, 50 weekday checks, 4 budget controls')
