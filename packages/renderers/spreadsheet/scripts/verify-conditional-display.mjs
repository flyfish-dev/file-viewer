// Ordinary two-sheet workbook and small, injected budgets. No external data or network.
import * as parser from '../dist/spreadsheet/worker/sheetjs/index.js';
import { createConditionalDomBudget, prepareConditionalXml } from '../dist/spreadsheet/worker/sheetjs/conditionalXml.js';
import { compareConditionalValues, formulaError } from '../dist/spreadsheet/worker/sheetjs/conditionalFormula.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import * as x from 'styled-exceljs';

async function ordinaryWorkbook() {
  const book = x.utils.book_new();
  const rows = [['Task','Status','Priority'],['Review','Ready',4],['Publish','Hold',7],['Archive','Ready',3]];
  for(const n of ['Operations','Archive']) x.utils.book_append_sheet(book,x.utils.aoa_to_sheet(rows),n);
  const z=await JSZip.loadAsync(x.write(book,{type:'array',bookType:'xlsx'}));
  const styles=await z.file('xl/styles.xml').async('string');
  assert.ok(styles.includes('<dxfs count="0"/>'));
  z.file('xl/styles.xml',styles.replace('<dxfs count="0"/>','<dxfs count="1"><dxf><fill><patternFill patternType="solid"><bgColor rgb="FF238042"/></patternFill></fill></dxf></dxfs>'));
  const cf='<conditionalFormatting sqref="A2:A4"><cfRule type="expression" dxfId="0" priority="1"><formula>B2="ready"</formula></cfRule></conditionalFormatting><conditionalFormatting sqref="C2:C4"><cfRule type="dataBar" priority="2"><dataBar><cfvo type="num" val="0"/><cfvo type="num" val="10"/><color rgb="FF1873C6"/></dataBar></cfRule></conditionalFormatting>';
  for(const n of [1,2]) {
    const p='xl/worksheets/sheet'+n+'.xml', doc=await z.file(p).async('string');
    const changed=doc.replace('</sheetData>','</sheetData>'+cf); assert.notEqual(changed,doc); z.file(p,changed);
  }
  return z.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
async function directRun(impl,bytes){
  const context=impl.createSpreadsheetParserContext();
  const result=await impl.handleSpreadsheetWorkerRequest(context,{type:'parseWorkbook',payload:{workbook:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),filename:'operations.xlsx',fileType:'xlsx'}});
  assert.ok(result.length>0); assert.ok(!result.some(r=>r.type==='error')); assert.equal(context.sheets.length,2);
  const digest=createHash('sha256'); let count=0;
  for(const sheet of context.sheets) {
    const resp=await impl.handleSpreadsheetWorkerRequest(context,{type:'parseSheet',payload:{sheet:sheet.id,startRow:0,pageSize:8}});
    const {data,cell}=resp[0].payload.sheetData;
    assert.equal(data[1][0],'Review'); assert.equal(data[2][1],'Hold'); assert.equal(Number(data[3][2]),3);
    assert.equal(cell['1-0']?.style.backgroundColor?.toUpperCase(),'#238042');
    assert.notEqual(cell['2-0']?.style.backgroundColor?.toUpperCase(),'#238042');
    assert.equal(cell['3-0']?.style.backgroundColor?.toUpperCase(),'#238042');
    assert.equal(cell['1-2'].dataBar.color.toUpperCase(),'#1873C6'); assert.ok(cell['2-2'].dataBar.end>cell['1-2'].dataBar.end);
    digest.update(JSON.stringify({data,cell}));count+=8;
  }
  return {assertions:count,sheets:2,digest:digest.digest('hex')};
}

await directRun(parser,await ordinaryWorkbook());
const budget=()=>({characters:2000,elements:50,attributes:50});
const xml='<w:worksheet xmlns:w="urn:test" xmlns:v="urn:other"><v:sheetData/><s:sheetData xmlns:s="urn:test"><r/></s:sheetData><w:conditionalFormatting/></w:worksheet>';
const output='<w:worksheet xmlns:w="urn:test" xmlns:v="urn:other"><v:sheetData/><w:conditionalFormatting/></w:worksheet>';
const cb=budget();assert.equal(prepareConditionalXml(xml,true,cb),output);assert.equal(cb.elements,47);assert.equal(cb.attributes,48);assert.equal(cb.characters,2000-output.length);
const misc='<worksheet><!-- sheetData --><sheetData/><note value="a > b"><![CDATA[example <sample/>]]></note><conditionalFormatting/></worksheet>';
assert.equal(prepareConditionalXml(misc,true,budget()),misc.replace('<sheetData/>',''));
const small='<styleSheet><dxfs/></styleSheet>',bound={characters:2*small.length,elements:4,attributes:0};
assert.equal(prepareConditionalXml(small,false,bound),small);assert.equal(prepareConditionalXml(small,false,bound),small);assert.equal(prepareConditionalXml(small,false,bound),null);
assert.deepEqual(bound,{characters:0,elements:0,attributes:0});
const tight={characters:19,elements:1,attributes:0};assert.equal(prepareConditionalXml(small,false,tight),null);assert.deepEqual(tight,{characters:19,elements:1,attributes:0});
assert.deepEqual(createConditionalDomBudget(),{characters:4194304,elements:65536,attributes:131072});
const work={remaining:10};assert.equal(compareConditionalValues('=','Ready','ready',work),true);assert.equal(work.remaining,0);assert.equal(compareConditionalValues('=','x','x',work),formulaError);assert.ok(work.remaining<0);
assert.equal(compareConditionalValues('=','straße','STRASSE',{remaining:13}),true);
assert.equal(compareConditionalValues('=',2,2,{remaining:0}),true);
console.log('Conditional display: normal workbook, XML admission and text boundaries passed.');

// Normal handover notes can be longer than the comparison allowance. A later
// undecidable rule must not undo a color or bar decided by an earlier rule.
async function verifyPriority() {
  const memo = [
    'The regional support team reviewed the handover plan and confirmed that existing customers can keep their scheduled deliveries.',
    'Before the following meeting, each owner will check the inventory totals against the last approved purchase order and attach the ordinary reconciliation note.',
    'Reviewers should record any changes to the expected arrival date and the member of staff responsible for the follow-up.',
    'The summary should distinguish the planned warehouse transfer from the completed delivery and include the due date for sending the final confirmation to operations.',
  ].join(' ');
  assert.ok(memo.length > 512 && memo.length < 640);
  const book = x.utils.book_new();
  for (const title of ['Known first', 'Unknown first']) {
    x.utils.book_append_sheet(book, x.utils.aoa_to_sheet([
      ['Task', 'Status', 'Handover note', 'Units'],
      ['Review', 'Ready', memo, 4], ['Publish', 'Ready', 'N/A', 7],
    ]), title);
  }
  const zip = await JSZip.loadAsync(x.write(book, {type:'array',bookType:'xlsx'}));
  const style = await zip.file('xl/styles.xml').async('string');
  zip.file('xl/styles.xml',style.replace('<dxfs count="0"/>','<dxfs count="2"><dxf><fill><patternFill patternType="solid"><bgColor rgb="FF238042"/></patternFill></fill></dxf><dxf><font><b/></font></dxf></dxfs>'));
  for(const [index,known,unknown] of [[1,1,2],[2,2,1]]) {
    const part='xl/worksheets/sheet'+index+'.xml', original=await zip.file(part).async('string');
    const note='<cfRule type="expression" dxfId="1" priority="'+unknown+'"><formula>C2="N/A"</formula></cfRule>';
    const fill='<cfRule type="expression" dxfId="0" priority="'+known+'"><formula>B2="Ready"</formula></cfRule>';
    const bar='<cfRule type="dataBar" priority="'+known+'"><dataBar><cfvo type="num" val="0"/><cfvo type="num" val="10"/><color rgb="FF1873C6"/></dataBar></cfRule>';
    zip.file(part,original.replace('</sheetData>','</sheetData><conditionalFormatting sqref="A2:A3">'+fill+note+'</conditionalFormatting><conditionalFormatting sqref="D2:D3">'+bar+note+'</conditionalFormatting>'));
  }
  const bytes=await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'});
  const ctx=parser.createSpreadsheetParserContext();
  const warn=console.warn; let notices=0;
  console.warn=(message,...args)=>String(message).startsWith('[file-viewer] Some conditional formatting')?void notices++:warn(message,...args);
  try {
    await parser.handleSpreadsheetWorkerRequest(ctx,{type:'parseWorkbook',payload:{fileType:'xlsx',filename:'handover.xlsx',workbook:bytes}});
    assert.equal(ctx.sheets.length,2);
    for(const [i,sheet] of ctx.sheets.entries()) {
      const [result]=await parser.handleSpreadsheetWorkerRequest(ctx,{type:'parseSheet',payload:{sheet:sheet.id,pageSize:3}});
      const {data,cell}=result.payload.sheetData;
      assert.equal(data[1][2],memo);
      assert.equal(cell['1-0']?.style?.backgroundColor?.toUpperCase()==='#238042',i===0);
      assert.equal(Boolean(cell['1-3']?.dataBar),i===0);
      assert.notEqual(cell['1-0']?.style?.fontWeight,'bold');
      assert.equal(cell['2-0']?.style?.backgroundColor?.toUpperCase(),'#238042');
      assert.equal(cell['2-0']?.style?.fontWeight,'bold');
      assert.equal(cell['2-3']?.dataBar?.color?.toUpperCase(),'#1873C6');
    }
    assert.equal(notices,1);
  } finally { console.warn=warn; }
}
await verifyPriority();
console.log('Known higher-priority fill/bar preserved; undecidable earlier rule never enables later effects.');

// The same bounded ordinary note is read by two kinds of rules. They share
// the preview text allowance; evaluating one does not restart the allowance.
async function verifySharedTextAllowance() {
  const note = 'After the Tuesday review, the dispatch team updates the delivery schedule. Confirm the inventory counts and review the supplier notes before the weekly meeting. The project owner should record outstanding orders, responsible colleagues and the proposed milestone in the standard register.';
  assert.ok(note.length > 256 && note.length < 384);
  const book=x.utils.book_new();
  x.utils.book_append_sheet(book,x.utils.aoa_to_sheet([['Task','Status'],[note,'Ready'],['Review','Ready']]),'Operations');
  const zip=await JSZip.loadAsync(x.write(book,{type:'array',bookType:'xlsx'}));
  const theme=await zip.file('xl/styles.xml').async('string');
  zip.file('xl/styles.xml',theme.replace('<dxfs count="0"/>','<dxfs count="2"><dxf><fill><patternFill patternType="solid"><bgColor rgb="FF238042"/></patternFill></fill></dxf><dxf><font><b/></font></dxf></dxfs>'));
  const part='xl/worksheets/sheet1.xml', doc=await zip.file(part).async('string');
  zip.file(part,doc.replace('</sheetData>','</sheetData><conditionalFormatting sqref="A2:A3"><cfRule type="containsText" dxfId="0" text="review" operator="containsText" priority="1"><formula>NOT(ISERROR(SEARCH("review",A2)))</formula></cfRule><cfRule type="expression" dxfId="1" priority="2"><formula>A2="Completed"</formula></cfRule><cfRule type="expression" dxfId="1" priority="3"><formula>TRUE</formula></cfRule></conditionalFormatting>'));
  const bytes=await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'});
  const ctx=parser.createSpreadsheetParserContext();
  const warn=console.warn; let notices=0;
  console.warn=(message,...args)=>String(message).startsWith('[file-viewer] Some conditional formatting')?void notices++:warn(message,...args);
  try {
    await parser.handleSpreadsheetWorkerRequest(ctx,{type:'parseWorkbook',payload:{fileType:'xlsx',filename:'operations.xlsx',workbook:bytes}});
    const [result]=await parser.handleSpreadsheetWorkerRequest(ctx,{type:'parseSheet',payload:{sheet:ctx.sheets[0].id,pageSize:3}});
    const {data,cell}=result.payload.sheetData;
    assert.equal(data[1][0],note);
    assert.equal(cell['1-0']?.style?.backgroundColor?.toUpperCase(),'#238042');
    assert.notEqual(cell['1-0']?.style?.fontWeight,'bold');
    assert.equal(cell['2-0']?.style?.backgroundColor?.toUpperCase(),'#238042');
    assert.equal(cell['2-0']?.style?.fontWeight,'bold');
    assert.equal(notices,1);
  }finally{console.warn=warn}
}
await verifySharedTextAllowance();
console.log('Shared text allowance across SEARCH and formula comparisons passed.');
