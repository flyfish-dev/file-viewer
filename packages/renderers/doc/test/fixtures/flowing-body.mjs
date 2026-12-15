// Synthetic Word 97 document. The text has no page marks or drawing layer.
// Its two sections have different paper sizes and enough paragraphs to overflow.
import { cfb, plc, u16, u32 } from '../helpers/textbox-fixture.mjs'
import { parseFib } from '../../dist/msdoc/fib.js'

export function flowingBodyDoc() {
  const section = (name, count) => name + '\r' + Array.from({ length: count }, (_, index) =>
    'Item ' + String(index + 1).padStart(2, '0') + '     Inspection complete\r').join('')
  const portrait = section('Inventory', 39)
  const text = portrait + section('Inspection log', 18)
  const word = Buffer.alloc(8192)
  for (const [offset, value] of [[0, 0xa5ec], [2, 0xc1], [6, 0x409], [10, 0x1204], [12, 0xbf], [32, 14], [62, 22], [152, 93]]) {
    word.writeUInt16LE(value, offset)
  }
  const start = 1024
  word.writeUInt32LE(start, 24)
  word.writeUInt32LE(start + 2 * text.length, 28)
  word.writeUInt32LE(word.length, 64)
  word.writeUInt32LE(text.length, 76)
  Buffer.from(text, 'utf16le').copy(word, start)
  const fields = parseFib(word).fibRgFcLcb._pairs
  const table = []
  function append(name, bytes) {
    const pair = fields.find(field => field.name === name)
    word.writeUInt32LE(table.reduce((n, entry) => n + entry.length, 0), 154 + pair.index * 8)
    word.writeUInt32LE(bytes.length, 158 + pair.index * 8)
    table.push(bytes)
  }
  const piece = plc([0, text.length], [Buffer.concat([u16(0), u32(start), u16(0)])])
  append('Clx', Buffer.concat([Buffer.from([2]), u32(piece.length), piece]))
  function paper(at, width, height) {
    const props = Buffer.concat([
      [0xb01f, width], [0xb020, height], [0xb021, 900], [0xb022, 900], [0x9023, 900], [0x9024, 900]
    ].flatMap(([code, value]) => [u16(code), u16(value)]))
    word.writeUInt16LE(props.length, at)
    props.copy(word, at + 2)
    const sed = Buffer.alloc(12)
    sed.writeUInt32LE(at, 2)
    return sed
  }
  append('PlcfSed', plc([0, portrait.length, text.length], [paper(6144, 9000, 11400), paper(6208, 11400, 9000)]))
  return cfb({ WordDocument: word, '1Table': Buffer.concat(table) })
}
