import { describe, expect, it } from 'vitest'
import type { WorkBook, WorkSheet } from 'styled-exceljs'
import { recoverUncachedFormulaValues } from '../packages/renderers/spreadsheet/src/spreadsheet/worker/sheetjs/formulaValues'

const workbook = (sheets: Record<string, any>): WorkBook => ({
  SheetNames: Object.keys(sheets),
  Sheets: sheets
})
const formula = (f: string) => ({ t: 'z', v: 0, w: '0', f })
const number = (v: number) => ({ t: 'n', v })

describe('uncached spreadsheet formula preview (#414)', () => {
  it.each(['sparse', 'array', 'data'])(
    'converts logical values to Excel text during concatenation in %s storage',
    (shape) => {
      // Microsoft calculation operators: ="A"&TRUE yields ATRUE, not Atrue.
      const flags = { A1: { t: 'b', v: true }, A2: { t: 'b', v: false } }
      const cells = {
        A1: formula('"A"&TRUE'),
        A2: formula('FALSE&""'),
        A3: formula('Flags!A1&""'),
        A4: formula('Flags!A2&""'),
        A5: formula('IF(Flags!A1,TRUE,FALSE)&"X"'),
        A6: formula('IF(Flags!A2,TRUE,FALSE)&""'),
        A7: formula('A1&":"&A4'),
        A8: formula('"true"&FALSE'),
        A9: { t: 's', f: 'TRUE&""', v: 'authored', w: 'authored' },
        A10: formula('A9&Flags!A1'),
        A11: formula('IF(TRUE,"lower",UNKNOWN())&FALSE'),
        A12: formula('0&":"&Z1')
      }
      const deps = {
        A1: formula('Values!A7&Flags!A2'),
        A2: formula('IF(Values!A3="TRUE","yes","no")')
      }
      const storage = (source: Record<string, any>) => {
        const rows = [] as any[][]
        for (const [address, cell] of Object.entries(source))
          rows[Number(address.slice(1)) - 1] = [cell]
        return shape === 'sparse' ? source : shape === 'array' ? rows : { '!data': rows }
      }
      const cached = structuredClone(cells.A9),
        originalFlags = structuredClone(flags)
      expect(
        recoverUncachedFormulaValues(
          workbook({ Flags: storage(flags), Values: storage(cells), Deps: storage(deps) })
        )
      ).toEqual({ calculated: 13, unavailable: 0 })
      expect(Object.values(cells).map((cell) => cell.v)).toEqual([
        'ATRUE',
        'FALSE',
        'TRUE',
        'FALSE',
        'TRUEX',
        'FALSE',
        'ATRUE:FALSE',
        'trueFALSE',
        'authored',
        'authoredTRUE',
        'lowerFALSE',
        '0:'
      ])
      expect([deps.A1.v, deps.A2.v]).toEqual(['ATRUE:FALSEFALSE', 'yes'])
      expect(cells.A9).toEqual(cached)
      expect(flags).toEqual(originalFlags)
    }
  )
  it.each(['sparse', 'array', 'data'])(
    'preserves Excel zero-power errors and dependent formulas in %s storage',
    (shape) => {
      // Office MS-OI29500 section18.17.7.255: POWER(0,0) returns #NUM!.
      // Do not let JavaScript's finite0**0===1 become a fabricated preview.
      const power = {
        A1: formula('0^0'),
        A2: formula('A1+1'),
        A3: formula('SUM(A1,5)'),
        A4: formula('0^-1'),
        A5: formula('(-1)^0.5'),
        A6: formula('2^0'),
        A7: formula('0^2'),
        A8: formula('IF(FALSE,0^0,7)'),
        A9: formula('Z1^Z2'),
        A10: formula('(-0)^0'),
        A11: formula('"0"^"0"'),
        A12: { t: 'n', f: '0^0', v: 0, w: '0.0000' },
        A13: { t: 'e', f: '0^0', v: 36, w: '#NUM!' },
        A14: formula('A12+1'),
        A15: formula('IF(TRUE,1,0^0)'),
        A16: formula('IF(TRUE,0^0,1)')
      }
      const dependent = { A1: formula('Power!A1+9') }
      const storage = (cells: Record<string, any>) => {
        const rows = [] as any[][]
        for (const [address, cell] of Object.entries(cells))
          rows[Number(address.slice(1)) - 1] = [cell]
        return shape === 'sparse' ? cells : shape === 'array' ? rows : { '!data': rows }
      }
      const cached = [structuredClone(power.A12), structuredClone(power.A13)]
      expect(
        recoverUncachedFormulaValues(workbook({ Power: storage(power), Deps: storage(dependent) }))
      ).toEqual({ calculated: 5, unavailable: 10 })
      for (const address of ['A1', 'A2', 'A3', 'A4', 'A5', 'A9', 'A10', 'A11', 'A16']) {
        const cell = power[address as keyof typeof power]
        expect(cell.w).toBe(`=${cell.f}`)
      }
      expect(dependent.A1.w).toBe('=Power!A1+9')
      expect([power.A6.v, power.A7.v, power.A8.v, power.A14.v, power.A15.v]).toEqual([
        1, 0, 7, 1, 1
      ])
      expect([power.A12, power.A13]).toEqual(cached)
    }
  )
  it('distinguishes blanks from empty text and rejects JavaScript-only numeric coercions', () => {
    const cells = {
      A1: formula('Z1+1'),
      A2: formula('""+1'),
      A3: formula('"0x10"+1'),
      A4: { t: 's', v: '' },
      A5: formula('A4+1')
    }
    expect(recoverUncachedFormulaValues(workbook({ Sheet: cells }))).toEqual({
      calculated: 1,
      unavailable: 3
    })
    expect(cells.A1.v).toBe(1)
    for (const cell of [cells.A2, cells.A3, cells.A5]) expect(cell.w).toBe(`=${cell.f}`)
  })
  it('recovers nested IF/ROUND/ROW/SUM and cross-sheet results without cached values', () => {
    const source = {
      G2: { t: 's', v: 'ILF' },
      H2: formula('IF(G2="ILF",10,IF(G2="EIF",7,0))'),
      H3: number(1113),
      H211: formula('SUM(H2:H210)'),
      K2: formula('ROUND(H2*2/3,2)*0.8'),
      A2: formula('ROW()-1')
    }
    const target = {
      C2: formula('功能点计数表!H211'),
      C3: formula('功能点计数表!K2'),
      C4: formula('1.277*(C2/8/22)^0.404')
    }
    const book = workbook({ 功能点计数表: source, 费用测算表: target })
    expect(recoverUncachedFormulaValues(book)).toEqual({ calculated: 7, unavailable: 0 })
    expect(target.C2.v).toBe(1123)
    expect(target.C3.v).toBeCloseTo(5.336)
    expect(source.A2.v).toBe(1)
    expect(target.C4.v).toBeCloseTo(1.277 * (1123 / 8 / 22) ** 0.404)
  })
  it('keeps cached real zero, strings and stale-but-authored results authoritative', () => {
    const sheet = {
      A1: { t: 'n', f: '999', v: 0, w: '0.00' },
      A2: { t: 's', f: '"x"', v: '', w: '' },
      A3: { t: 'n', f: '1+1', v: 17, w: '17' },
      B1: formula('A1+1')
    }
    const before = structuredClone(sheet.A1)
    recoverUncachedFormulaValues(workbook({ Sheet: sheet }))
    expect(sheet.A1).toEqual(before)
    expect(sheet.A2.v).toBe('')
    expect(sheet.A3.v).toBe(17)
    expect(sheet.B1.v).toBe(1)
  })
  it('retains styles and number formats instead of displaying the synthetic zero', () => {
    const cell = { ...formula('1123'), z: '0.0000', s: { fill: { fgColor: { rgb: 'FF0000' } } } }
    const style = structuredClone(cell.s)
    recoverUncachedFormulaValues(workbook({ Sheet: { A1: cell } }))
    expect(cell.v).toBe(1123)
    expect(cell.w).toBe('1123.0000')
    expect(cell.s).toEqual(style)
  })
  it('resolves quoted Unicode/apostrophe sheet names, absolute cells and case insensitive names', () => {
    const cell = formula("'O''Brien 参数'!$B$2 + other!A1")
    recoverUncachedFormulaValues(
      workbook({
        "O'Brien 参数": { B2: number(4) },
        Other: { A1: number(5) },
        Target: { A1: cell }
      })
    )
    expect(cell.v).toBe(9)
  })
  it('selects IF lazily and preserves Excel text comparisons and negative ROUND ties', () => {
    const sheet = {
      A1: formula('IF("ilf"="ILF",ROUND(-1.005,2),1/0)'),
      A2: formula('IF(FALSE,UNKNOWN(),TRUE)'),
      A3: formula('IF(0,"bad","good")'),
      A4: formula('SUM(1,2,50%,-2^2)'),
      A5: formula('2^3^2')
    }
    recoverUncachedFormulaValues(workbook({ Sheet: sheet }))
    expect(sheet.A1.v).toBe(-1.01)
    expect(sheet.A2.v).toBe(true)
    expect(sheet.A3.v).toBe('good')
    expect(sheet.A4.v).toBe(7.5)
    expect(sheet.A5.v).toBe(64)
  })
  it.each(['sparse', 'array', 'data'])('works with %s worksheet storage', (shape) => {
    const cell = formula('SUM(A1:A2)')
    const rows = [[number(3)], [number(4)], [cell]]
    const sheet =
      shape === 'sparse'
        ? { A1: rows[0][0], A2: rows[1][0], A3: cell }
        : shape === 'array'
          ? rows
          : { '!data': rows }
    recoverUncachedFormulaValues(workbook({ Sheet: sheet as WorkSheet }))
    expect(cell.v).toBe(7)
  })
  it('shows cyclic, missing-sheet, unsupported, error and external formulas explicitly', () => {
    const formulas = [
      'B1+1',
      'A1+1',
      'NoSheet!A1',
      'SUM(A5)',
      'SUM(A6)',
      'NOW()',
      '[Book.xlsx]Sheet!A1',
      '1/0',
      'SUM(1+)',
      'UNKNOWN()'
    ]
    const cells = Object.fromEntries(
      formulas.map((f, i) => [i === 0 ? 'A1' : i === 1 ? 'B1' : `A${i + 1}`, formula(f)])
    )
    cells.A5 = { t: 'e', v: 7 } as any
    const result = recoverUncachedFormulaValues(workbook({ Sheet: cells }))
    expect(result.unavailable).toBe(9)
    for (const cell of Object.values(cells)) if (cell.f) expect(cell.w).toBe(`=${cell.f}`)
  })
  it('never evaluates JavaScript and bounds formula depth, length and enormous ranges', () => {
    const values = [
      'globalThis.fetch("https://invalid.test")',
      'SUM(A1:XFD1048576)',
      '('.repeat(150) + '1' + ')'.repeat(150),
      '1+'.repeat(5000) + '1'
    ]
    const cells = Object.fromEntries(values.map((f, i) => [`B${i + 1}`, formula(f)]))
    expect(recoverUncachedFormulaValues(workbook({ Sheet: cells }))).toEqual({
      calculated: 0,
      unavailable: values.length
    })
    for (const cell of Object.values(cells)) expect(cell.w).toBe(`=${cell.f}`)
  })
})

describe('bounded formula families reported in #611', () => {
  it('distinguishes missing cells, empty text, saved formula values and logical ranges', () => {
    const data = {
      A1: { t:'s', v:'' }, A2: { t:'n', v:1 }, A3: { t:'s', f:'""', v:'', w:'' },
      A4: { t:'b', v:false }, A5: formula('UNKNOWN()'),
      C1: formula('ISBLANK(B1)'), C2: formula('ISBLANK(A1)'), C3: formula('ISBLANK(A3)'),
      C4: formula('ISBLANK(A5)'), C5: formula('OR(A1:A4)'), C6: formula('AND(A1:A4)'),
      C7: formula('OR(A1,B1)'), C8: formula('OR("TRUE",FALSE)'),
      C9: formula('ISBLANK(NoSuchSheet!A1)'), C10: formula('IF(OR(ISBLANK(B1),FALSE),"",#REF!)')
    }
    recoverUncachedFormulaValues(workbook({ Data: data }))
    expect([data.C1.v,data.C2.v,data.C3.v,data.C4.v,data.C5.v,data.C6.v,data.C8.v])
      .toEqual([true,false,false,0,true,false,true])
    for(const cell of [data.A5,data.C4,data.C7,data.C9,data.C10]) expect(cell.w).toBe(`=${cell.f}`)
    expect(data.A3).toEqual({t:'s',f:'""',v:'',w:''})
  })
  it('counts supported exact literal criteria, preserves empty strings and refuses ambiguous criteria',()=>{
    const data={
      A1:{t:'s',v:'完成'}, A2:{t:'s',v:'完成'}, A3:{t:'s',v:'Pending'},
      A4:{t:'s',v:''}, A5:{t:'s',v:'5'}, A6:number(5),
      A8:{t:'s',v:'PENDING'}, B1:formula('COUNTIF(A1:A8,"完成")'),
      B2:formula('COUNTIF(A1:A8,"pending")'),B3:formula('COUNTIF(A1:A8,"")'),
      B4:formula('COUNTIF(A1:A8,"*")'),B5:formula('COUNTIF(A1:A8,"5")'),
      B6:formula('COUNTIF(A1:A8,5)'), B7:formula('COUNTIF(A6:A7,5)')
    }
    recoverUncachedFormulaValues(workbook({Data:data}))
    expect([data.B1.v,data.B2.v,data.B3.v,data.B7.v]).toEqual([2,2,2,1])
    for(const cell of [data.B4,data.B5,data.B6])expect(cell.w).toBe(`=${cell.f}`)
  })
  it.each([false,true])('uses the original numeric serial for date components; epoch %s',date1904=>{
    const serial=45663.5-(date1904?1462:0)
    const date={t:'d',v:new Date('2025-01-06T12:00:00.000Z')}
    const cells={A1:date,A2:number(serial),A3:formula('YEAR(A1)'),A4:formula('MONTH(A1)'),A5:formula('DAY(A1)'),A6:formula('DAY(A2)'),A7:formula('YEAR(A2)')}
    const book=workbook({Data:cells})
    book.Workbook={WBProps:{date1904}}
    const requests=[]
    recoverUncachedFormulaValues(book,{onMissingDate:(sheet,row,col,cell)=>requests.push([sheet,row,col,cell])})
    expect(requests.length).toBeGreaterThan(0)
    expect(cells.A3.w).toBe('=YEAR(A1)')
    expect([cells.A6.v,cells.A7.v]).toEqual([6,2025])
    recoverUncachedFormulaValues(book,{rawDateSerials:new Map([[date as any,serial]])})
    expect([cells.A3.v,cells.A4.v,cells.A5.v]).toEqual([2025,1,6])
    expect(date.v.toISOString()).toBe('2025-01-06T12:00:00.000Z')
  })
})

it.each([false,true])('recovers actual uncached OOXML formula families with precise date source; ambiguous row %s', async ambiguousRow=>{
  const {createFormulaFamilyWorkbook}=await import('../packages/renderers/spreadsheet/test/formulaWorkbook.mjs')
  const {createSpreadsheetParserContext,parseSpreadsheetWorkbook}=await import('../packages/renderers/spreadsheet/src/spreadsheet/worker/sheetjs/parser')
  const {bytes,expected}=await createFormulaFamilyWorkbook(ambiguousRow)
  const ctx=createSpreadsheetParserContext()
  expect((await parseSpreadsheetWorkbook(ctx,bytes,{filename:'synthetic.xlsx',fileType:'xlsx'}))[0].type).toBe('sheets')
  const data=ctx.workbook!.Sheets.Results['!data']!
  const values=expected.map((want,index)=>{
    const cell=data[index+1][1]
    return typeof want==='string'&&want.startsWith('=')?cell.w:cell.v
  })
  expect(values).toEqual(expected)
  expect(data[11][1].v).toBe(0) // saved zero, not recalculated as 999
})

it('bounds COUNTIF text work, retains original formula and leaves saved results untouched',()=>{
  const text='x'.repeat(32767)
  const cells: Record<string,any>={B1:formula('COUNTIF(A1:A100,"x")'),B2:{t:'n',f:'COUNTIF(A1:A100,"x")',v:123}}
  for(let row=1;row<=100;row++)cells['A'+row]={t:'s',v:text}
  const result=recoverUncachedFormulaValues(workbook({Data:cells}))
  expect(result).toEqual({calculated:0,unavailable:1})
  expect(cells.B1.w).toBe('=COUNTIF(A1:A100,"x")')
  expect(cells.B2.v).toBe(123)
})


it('keeps ISBLANK dependencies circular or unknown without guessing; known values need no date recovery', () => {
  const date = {t:'d',v:new Date('2025-01-06T12:00:00Z')}
  const cells = {
    A1: formula('ISBLANK(A1)'), A2: formula('ISBLANK(B2)'), B2: formula('A2'),
    A3: formula('ISBLANK(Data!A3)'), A4: formula('ISBLANK(B4)'), B4: formula('ISBLANK(A4)'),
    C1: formula('UNKNOWN()'), C2: formula('1/0'), C3: formula('ISBLANK(C1)'), C4: formula('ISBLANK(C2)'),
    D1: {t:'e',v:7}, D2: formula('ISBLANK(D1)'), D3: formula('ISBLANK(D4)'),
    E1: date, E2: formula('ISBLANK(E1)'), E3: formula('""'), E4: formula('ISBLANK(E3)'),
    F1: {t:'z',F:'F1:F2'}, F2: formula('ISBLANK(F1)')
  }
  let dateRequests = 0
  recoverUncachedFormulaValues(workbook({Data:cells}),{onMissingDate:()=>dateRequests++})
  for (const cell of [cells.A1,cells.A2,cells.B2,cells.A3,cells.A4,cells.B4,cells.C1,cells.C2,cells.C3,cells.C4,cells.F2]) {
    expect(cell.w).toBe(`=${cell.f}`)
    expect(cell.v).toBe(0)
    expect(cell.t).toBe('z')
  }
  expect([cells.D2.v,cells.D3.v,cells.E2.v,cells.E3.v,cells.E4.v]).toEqual([false,true,false,'',false])
  expect(dateRequests).toBe(0)
})

it('preserves locale-sensitive COUNTIF criteria and text instead of inventing numeric or date matches', () => {
  const cells = {
    A1: number(40613), A2: number(40179), A3: number(40543), A4: number(40359),
    B1: formula('COUNTIF(A1:A4,"12/31/2010")'), B2: formula('COUNTIF(A1:A4,40543)'),
    B3: formula('COUNTIF(A1:A4,"1,000")'), B4: formula('COUNTIF(A1:A4,"TRUE")'),
    C1: {t:'s',v:'1,000'}, C2: number(1000), C3: formula('COUNTIF(C1:C2,1000)'),
    C4: {t:'s',v:'12/31/2010'}, C5: formula('COUNTIF(C4,40543)'),
    D1: {t:'s',v:'完成'}, D2: {t:'s',v:'完成'}, D3: formula('COUNTIF(D1:D2,"完成")'),
    D4: {t:'s',v:'Pending'}, D5: formula('COUNTIF(D4,"pending")'), D6: formula('COUNTIF(D4,1000)')
  }
  recoverUncachedFormulaValues(workbook({Data:cells}))
  for(const cell of [cells.B1,cells.B3,cells.B4,cells.C3,cells.C5])expect(cell.w).toBe(`=${cell.f}`)
  expect([cells.B2.v,cells.D3.v,cells.D5.v,cells.D6.v]).toEqual([1,2,1,0])
})
