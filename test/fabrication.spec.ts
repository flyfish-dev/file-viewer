import { describe, expect, it, vi } from 'vitest'
import { PCB_LAYER_EXTENSIONS } from '../packages/core/src'
import { edaRendererDefinition } from '../packages/renderers/eda/src'
import { parseGerber } from '../packages/renderers/eda/src/fabrication/gerber'
import { parseDrill } from '../packages/renderers/eda/src/fabrication/drill'
import { parseToolpath, projectToolpath } from '../packages/renderers/eda/src/fabrication/toolpath'
import {
  assemble,
  boardSiblings,
  parseLayer,
  projectBoard
} from '../packages/renderers/eda/src/fabrication/board'
import { paintPlot } from '../packages/renderers/eda/src/fabrication/paint'

const bytes = (text: string) => new TextEncoder().encode(text).buffer
const header = '%FSLAX24Y24*%%MOMM*%%ADD10C,0.5*%D10*'
const pcb = (text: string) => parseGerber(bytes(header + text + 'M02*'), 'board.GTL', 'gtl')
const drill = (text: string) =>
  parseDrill(bytes('M48\nMETRIC\nT1C0.6\n' + text + '\nM30'), 'holes.drl', 'drl')
const path = (text: string) => parseToolpath(bytes(text))
const extensions = [
  'gbr',
  'ger',
  'gerber',
  'gtl',
  'gbl',
  'gts',
  'gbs',
  'gto',
  'gbo',
  'gtp',
  'gbp',
  'gm1',
  'gml',
  'gko',
  'gta',
  'gba',
  'gdl',
  'gdd',
  'drl',
  'xln',
  'exc',
  'ncd',
  'xnc',
  'excellon',
  'gcode',
  'nc',
  'ngc',
  'tap',
  'cnc',
  'gco',
  'ncl'
]

describe('fabrication previews (#571)', () => {
  it.each(extensions)(
    'routes .%s to the engineering preset and reads an actual motion or shape',
    async (ext) => {
      expect(edaRendererDefinition.extensions).toContain(ext)
      if (PCB_LAYER_EXTENSIONS.includes(ext)) {
        const holes = /^(drl|xln|exc|ncd|xnc|excellon)$/.test(ext)
        const text = holes
          ? 'M48\nMETRIC\nT1C0.7\n%\nT1\nX25.0Y15.0\nM30'
          : header + 'X250000Y150000D03*M02*'
        const layer = await parseLayer(bytes(text), 'sample.' + ext.toUpperCase(), ext)
        const diameter = holes ? 0.7 : 0.5
        expect(layer.plot.marks).toHaveLength(1)
        expect(layer.plot.box).toEqual({
          left: 25 - diameter / 2,
          right: 25 + diameter / 2,
          bottom: 15 - diameter / 2,
          top: 15 + diameter / 2
        })
      } else {
        expect((await path('G01 X2 Y3')).moves[0].to).toEqual([2, 3, 0])
      }
    }
  )

  it('interprets units, suppressed digits, modal coordinates, arcs and regions', async () => {
    const image = await parseGerber(
      bytes(
        '%FSTAX24Y24*%%MOIN*%%ADD10C,0.1*%D10*X01Y01D02*G75*G03X02Y01I005J0D01*G01*G36*X02Y01D02*X03D01*Y02D01*X02D01*G37*M02*'
      ),
      'board.gbr',
      'gbr'
    )
    expect(image.plot.marks).toHaveLength(2)
    expect(image.plot.box.left).toBeCloseTo(24.13)
    expect(image.plot.box.bottom).toBeCloseTo(11.43)
    expect(image.plot.box.right).toBeCloseTo(76.2)
    expect(image.warnings).toBe(0)
  })
  it('does not isolate clear regions in repeat groups from the host layer', async () => {
    const { plot } = await pcb('X0Y0D03*%SRX2Y1I1J0*%%LPC*%X0Y0D03*%SR*%')
    expect(plot.hasClear).toBe(true)
    expect(plot.marks[1]).toMatchObject({ sequence: true, image: { hasClear: true } })
    expect(plot.marks[2]).toMatchObject({ x: 1 })
  })
  it('paints nested block polarities in order and inverts the sequence on a clear flash', async () => {
    const { plot } = await pcb('%ABD11*%D10*X0Y0D03*%LPC*%X20000Y0D03*%AB*%D11*%LPC*%X0Y0D03*')
    const operations: string[] = []
    const backing: any = {
      setTransform() {},
      clearRect() {},
      translate() {},
      scale() {},
      save() {},
      restore() {},
      moveTo() {},
      beginPath() {},
      closePath() {},
      arc() {},
      fill() {
        operations.push(this.globalCompositeOperation)
      }
    }
    const outer: any = {
      getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 5, f: 5 }),
      canvas: {
        ownerDocument: {
          createElement: () => ({ width: 8, height: 8, getContext: () => backing })
        },
        width: 10,
        height: 10
      },
      setTransform() {},
      drawImage() {},
      save() {},
      restore() {}
    }
    paintPlot(outer, plot, '#fff', 1)
    expect(operations).toEqual(['destination-out', 'source-over'])
  })
  it('reads arithmetic macros, variable references, rotations and empty layers', async () => {
    const macro = await pcb('%AMBOX*$2=($1+2)/2*21,1,$1,$2,0,0,90*%%ADD11BOX,4*%D11*X0Y0D03*')
    expect(macro.plot.box.top).toBeCloseTo(2)
    expect(macro.plot.box.right).toBeCloseTo(1.5)
    expect((await pcb('G04 empty layer*')).plot.marks).toHaveLength(0)
    const malformed = await pcb('%AMFAIL*1,1,window.foo(),0,0*%%ADD11FAIL*%D11*X0Y0D03*')
    expect(malformed.warnings).toBeGreaterThan(0)
    expect(malformed.plot.marks).toHaveLength(0)
  })
  it('limits hostile expansion and aborts queued work', async () => {
    await expect(pcb('%SRX10000Y10000I1J1*%X0Y0D03*%SR*%')).rejects.toThrow('repeats')
    await expect(drill('%\nT1\nR10000000X0.1')).rejects.toThrow('drill hits')
    await expect(path('G1 X' + '1'.repeat(8200))).rejects.toThrow('too long')
    const c = new AbortController()
    const pending = parseToolpath(bytes('G91\n' + 'G1 X0.1\n'.repeat(9000)), c.signal)
    c.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
  it.each(['%', 'M95'])('retains drill hits, slots, routes and repeats after %s', async (end) => {
    const { plot } = await drill(
      end +
        '\nT01\nG05\nX1.0Y5.\nR2X1.\nX2.Y2.G85X5.Y2.\nG00X5.Y4.\nM15\nG03X6.Y5.A1.\nM16\nG05\nX7.Y8.'
    )
    expect(plot.marks).toHaveLength(6)
    expect(plot.marks[0]).toMatchObject({ paths: [[{}, { arc: { cx: 1, cy: 5, radius: 0.3 } }]] })
    expect(plot.marks[4]).toMatchObject({
      paths: [
        [
          { x: 5, y: 4 },
          { x: 6, y: 5, arc: { radius: 1 } }
        ]
      ]
    })
    expect(plot.box).toMatchObject({ left: 0.7, top: 8.3 })
  })
  it('keeps zero omission and decimal coordinates distinct', async () => {
    const lz = await drill('METRIC,LZ,000.000\n%\nT1\nX0015Y0')
    const tz = await drill('METRIC,TZ,000.000\n%\nT1\nX1500Y0')
    expect(lz.plot.box).toEqual(tz.plot.box)
    expect(lz.plot.box.left).toBeCloseTo(1.2)
  })
  it('reads sibling layers only on demand and maintains identical physical extents on both sides', async () => {
    const first = await pcb('X1Y2D03*')
    const get = vi.fn(async () => bytes(header + 'X90000Y0D03*M02*'))
    const files = boardSiblings(
      ['other.pdf', 'board.GTL', 'board.gbl'].map((name) => ({
        name,
        size: 100,
        arrayBuffer: get
      })),
      first.name
    )
    expect(get).not.toHaveBeenCalled()
    const signal = new AbortController().signal
    const stack = await assemble(first, 100, files, signal)
    expect(get).toHaveBeenCalledOnce()
    expect(projectBoard(stack, 'top').box).toEqual(projectBoard(stack, 'bottom').box)
    expect(projectBoard(stack, 'bottom').count).toBe(1)
    await expect(assemble(first, 100, [{ ...files[0], size: 2 ** 25 }], signal)).rejects.toThrow(
      'limit'
    )
    expect(get).toHaveBeenCalledOnce()
  })
  it('reads numbered blocks, units, offsets, incremental moves, comments and tools', async () => {
    const result = await path(
      'N01G20G90\nG00 X1 Y2 (G1 X999)\nT7 M6\nG92 X0\nG01 X.5 ; Y10\nG21 G91\nY1\nG28 X\nM30\nG1 X99'
    )
    expect(result.moves).toHaveLength(4)
    expect(result.moves[1].to[0]).toBeCloseTo(38.1)
    expect(result.moves[1].tool).toBe(7)
    expect(result.moves[2].to[1]).toBeCloseTo(51.8)
    expect(result.moves[3].to[0]).toBe(0)
    expect(result.warnings).toBe(1)
  })
  it('stops modal motion at G80 and does not invent motion during unsupported cycles', async () => {
    const result = await path('G1 X1\nG80\nX9\nG81 Z-2\nX3 Y4\nG1 X5\nG4 P5\nX6')
    expect(result.moves.map((m) => m.to)).toEqual([
      [1, 0, 0],
      [5, 0, 0],
      [6, 0, 0]
    ])
    expect(result.warnings).toBeGreaterThan(0)
  })
  it('retains short and long arcs, IJ full turns, helixes and the next modal start', async () => {
    const result = await path('G2 X10 R10\nG3 X20 R-10\nG2 I2 J0 Z2\nG1 X22')
    expect(result.moves[0].arc!.sweep).toBeCloseTo(-Math.PI / 3)
    expect(result.moves[1].arc!.sweep).toBeCloseTo((5 * Math.PI) / 3)
    expect(result.moves[2].arc!.sweep).toBeCloseTo(-2 * Math.PI)
    expect(result.moves[3].from).toEqual([20, 0, 2])
    expect(projectToolpath(result, true).paths[2].path.length).toBeGreaterThan(100)
    expect(projectToolpath(result, false).paths[2].arc!.radius).toBe(2)
  })
  it('reads G18, G19 and absolute centers and distinguishes deposition from travel', async () => {
    const p = await path(
      'G0 X1\nG18 G90.1\nG2 X0 Z1 I0 K0\nG19 G3 Y1 Z0 J0 K0\nM83\nG1 X2 E1\nG1 X3'
    )
    expect(p.moves[1].arc!.radius).toBe(1)
    expect(p.moves[2].arc!.radius).toBe(1)
    expect(
      projectToolpath(p, false)
        .paths.slice(-2)
        .map((m) => m.travel)
    ).toEqual([false, true])
  })
})
