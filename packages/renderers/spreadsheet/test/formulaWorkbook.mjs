import JSZip from 'jszip'
import { utils, write } from 'styled-exceljs'

// Independently generated OOXML. No reporter document bytes are embedded.
export async function createFormulaWorkbook() {
  const zip = new JSZip()
  const schema = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const relSchema = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const number = (address, value) => `<c r="${address}"><v>${value}</v></c>`
  const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const formula = (address, value, cached = '') => `<c r="${address}"><f>${escape(value)}</f><v>${cached}</v></c>`
  // Browser checks need the complete formula text, independent of renderer auto-fit.
  const worksheet = (ref, rows) => `<?xml version="1.0"?><worksheet xmlns="${schema}"><dimension ref="${ref}"/><cols><col min="3" max="3" width="24" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`
  const row = (r, cells) => `<row r="${r}">${cells}</row>`
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
  zip.file('_rels/.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relSchema}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  zip.file('xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns="${schema}" xmlns:r="${relSchema}"><sheets><sheet name="功能点计数表" sheetId="1" r:id="rId1"/><sheet name="费用测算表" sheetId="2" r:id="rId2"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`)
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relSchema}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${relSchema}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`)
  zip.file('xl/worksheets/sheet1.xml', worksheet('A1:K211',
    row(1, '<c r="A1" t="inlineStr"><is><t>Synthetic uncached formulas</t></is></c>') +
    row(2, formula('A2', 'ROW()-1') + '<c r="G2" t="inlineStr"><is><t>ILF</t></is></c>' + formula('H2', 'IF(G2="ILF",10,IF(G2="EIF",7,0))')) +
    row(3, number('H3', 1113)) + row(211, formula('H211', 'SUM(H2:H210)') + formula('K211', 'ROUND(H211*2/3,2)'))))
  zip.file('xl/worksheets/sheet2.xml', worksheet('A1:C9',
    row(1, '<c r="A1" t="inlineStr"><is><t>Calculated cross-sheet values</t></is></c>') +
    row(2, formula('C2', '功能点计数表!H211')) + row(3, formula('C3', '功能点计数表!K211')) +
    row(4, formula('C4', 'UNKNOWN()')) + row(5, formula('C5', '999', '0')) +
    row(6, '<c r="B6" t="b"><v>1</v></c>' + formula('C6', '"A"&B6')) +
    row(7, formula('C7', 'IF(TRUE,TRUE,FALSE)&":"&C6')) +
    row(8, '<c r="C8" t="str"><f>FALSE&amp;""</f><v>authored</v></c>') +
    row(9, formula('C9', 'C8&":"&FALSE'))))
  return zip.generateAsync({ type: 'arraybuffer' })
}


// Synthetic #611 formula families. No customer data or saved results copied.
export async function createFormulaFamilyWorkbook(ambiguousRow = false) {
  const book=utils.book_new()
  const inputs=utils.aoa_to_sheet([
    ['Control','Value'],['Date',45663.5],['Close date',45663.500000001],
    ['Text','完成'],['Text','完成'],['Text','Pending'],['Explicit empty',''],['Absent']
  ])
  inputs.B2.z='yyyy-mm-dd hh:mm:ss.000';inputs.B3.z=inputs.B2.z
  utils.book_append_sheet(book,inputs,'Inputs')
  const cases=[
    ['YEAR','YEAR(Inputs!B2)',2025],
    ['MONTH','MONTH(Inputs!B2)',1],
    ['DAY','DAY(Inputs!B2)',6],
    ['COUNTIF','COUNTIF(Inputs!B4:B6,"完成")',2],
    ['Empty result','IF(OR(ISBLANK(Inputs!B8),FALSE),"",999)',''],
    ['Explicit empty nonblank','ISBLANK(Inputs!B7)',false],
    ['Missing cell blank','ISBLANK(Inputs!B8)',true],
    ['Logical range','OR(Inputs!B4,TRUE)',true],
    ['Lazy IF','IF(FALSE,UNKNOWN(),7)',7],
    ['Broken reference','#REF!+1','=#REF!+1'],
    ['Saved zero','999',0,true],
    ['Unsupported wildcard','COUNTIF(Inputs!B4:B6,"*")','=COUNTIF(Inputs!B4:B6,"*")'],
    ['Exact date equality','IF(Inputs!B2=45663.5,"same","different")','same'],
    ['Distinct date equality','IF(Inputs!B2=Inputs!B3,"same","different")','different'],
    ['Direct circular presence','ISBLANK(B16)','=ISBLANK(B16)'],
    ['Indirect circular presence','ISBLANK(B18)','=ISBLANK(B18)'],
    ['Indirect circular reference','B17','=B17'],
    ['Unknown function','UNKNOWN()','=UNKNOWN()'],
    ['Unknown reference presence','ISBLANK(B19)','=ISBLANK(B19)'],
    ['Locale date criterion','COUNTIF(Inputs!B2:B3,"1/6/2025")','=COUNTIF(Inputs!B2:B3,"1/6/2025")'],
    ['Locale grouped number criterion','COUNTIF(Inputs!B2:B3,"45,663.5")','=COUNTIF(Inputs!B2:B3,"45,663.5")'],
    ['Numeric criterion','COUNTIF(Inputs!B2:B3,45663.5)',1],
    ['Known date presence','ISBLANK(Inputs!B2)',false],
    ['Known recovered empty text','ISBLANK(B6)',false],

  ]
  const resultSheet=utils.aoa_to_sheet([['Formula','Result'],...cases.map(([label])=>[label,0])])
  utils.book_append_sheet(book,resultSheet,'Results')
  const zip=await JSZip.loadAsync(write(book,{type:'array',bookType:'xlsx'}))
  const inputPart='xl/worksheets/sheet1.xml',resultPart='xl/worksheets/sheet2.xml'
  let inputXml=await zip.file(inputPart).async('string')
  inputXml=inputXml.replace(/<c r="B7"[^>]*>.*?<\/c>/,'<c r="B7" t="inlineStr"><is><t></t></is></c>')
  if(ambiguousRow) inputXml=inputXml.replace(' r="B3"','').replace(/(<row r="2"[^>]*>.*?)(<\/row>)/,'$1</row >')
  zip.file(inputPart,inputXml)
  let resultXml=await zip.file(resultPart).async('string')
  const escape=x=>x.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  cases.forEach(([,formula,,saved],index)=>{
    const address='B'+(index+2)
    const original=new RegExp('<c r="'+address+'"(?:[^>]*?)><v>0</v></c>')
    if(!original.test(resultXml))throw Error('missing synthetic formula target '+address)
    resultXml=resultXml.replace(original,'<c r="'+address+'"><f>'+escape(formula)+'</f><v>'+(saved?'0':'')+'</v></c>')
  })
  zip.file(resultPart,resultXml)
  const expected=cases.map((x,index)=>ambiguousRow&&([0,1,2,12,13,21].includes(index))?'='+x[1]:x[2])
  return {bytes:await zip.generateAsync({type:'arraybuffer'}),expected}
}
