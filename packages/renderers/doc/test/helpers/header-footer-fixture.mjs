// An authored synthetic CFB, not a capture of any customer's document.
import { parseFib } from '../../dist/msdoc/fib.js';
import { cfb, plc, u16, u32 } from './textbox-fixture.mjs';

export function runningStoryDoc({ evenAndOdd = true, numbering = [], damaged = '' } = {}) {
  const bodies = ['Body one\r', 'Body two\r', 'Body three\r'];
  const body = bodies.join(''), footnotes = 'A footnote\r';
  // First section has explicit blank first-page stories. Section two links to
  // section one. Section three explicitly clears its regular footer.
  const slots = [
    ...Array(6).fill(''),
    'Even header\r\r', 'Regular header\r\r', 'Even footer\r\r', 'Regular footer\r\r', '\r\r', '\r\r',
    ...Array(6).fill(''),
    '', '', '', '\r\r', '', '',
  ];
  if (damaged === 'guard') slots[7] = 'Regular header\rX';
  const cps = [0];
  for (const value of slots) cps.push(cps.at(-1) + value.length);
  const header = slots.join('') + '\r';
  // A deliberately unrelated final PLC sentinel is required to be ignored.
  cps.push(0x5577);
  if (damaged === 'directory') cps[8] = 0;
  const text = body + footnotes + header + '\r', word = Buffer.alloc(4096);
  for (const [offset, value] of [[0, 0xa5ec], [2, 0xc1], [6, 0x409], [10, 0x1204],
    [12, 0xbf], [32, 14], [62, 22], [152, 93]]) word.writeUInt16LE(value, offset);
  for (const [offset, value] of [[24, 1024], [28, 1024 + 2 * text.length], [64, word.length],
    [76, body.length], [80, footnotes.length], [84, header.length]]) word.writeUInt32LE(value, offset);
  Buffer.from(text, 'utf16le').copy(word, 1024);
  const fields = parseFib(word).fibRgFcLcb._pairs;
  const tables = [];
  let offset = 0;
  const put = (name, data) => {
    const index = fields.find(pair => pair.name === name).index;
    word.writeUInt32LE(offset, 154 + index * 8);
    word.writeUInt32LE(data.length, 158 + index * 8);
    tables.push(data);
    offset += data.length;
  };
  const pcd = Buffer.concat([u32(0), u32(text.length), u16(0), u32(1024), u16(0)]);
  put('Clx', Buffer.concat([Buffer.from([2]), u32(pcd.length), pcd]));
  put('Dop', Buffer.from([evenAndOdd ? 1 : 0, 0]));
  const starts = [0], sections = [];
  for (const [i, value] of bodies.entries()) {
    starts.push(starts.at(-1) + value.length);
    const at = 2048 + i * 100;
    const page = numbering[i]
    const counters = page ? [u16(0x3011), Buffer.from([page.restart ? 1 : 0]),
      ...(page.legacy == null ? [] : [u16(0x501c), u16(page.legacy)]),
      ...(page.modern == null ? [] : [u16(0x7044), u32(page.modern)])] : []
    const properties = Buffer.concat([...counters, u16(0x300a), Buffer.from([i === 0 ? 1 : 0]),
      u16(0x3009), Buffer.from([2]), u16(0xb017), u16(600), u16(0xb018), u16(360)]);
    word.writeUInt16LE(properties.length, at);
    properties.copy(word, at + 2);
    const entry = Buffer.alloc(12);
    entry.writeUInt32LE(at, 2);
    sections.push(entry);
  }
  put('PlcfSed', plc(starts, sections));
  put('PlcfHdd', plc(cps, []));
  return cfb({ WordDocument: word, '1Table': Buffer.concat(tables) });
}
