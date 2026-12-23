import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMsDoc, renderMsDoc } from '../dist/index.js';
import { parseCFB } from '../dist/core/cfb.js';
import { parseFib } from '../dist/msdoc/fib.js';
import { extractStoredPicture } from '../dist/msdoc/objects.js';
import { readFloatingDrawings } from '../dist/msdoc/floating-drawings.js';
import { readFloatingPictures } from '../dist/msdoc/floating-pictures.js';

const bytes = readFileSync(new URL('./fixtures/floating-page-card.doc', import.meta.url));
const cf = parseCFB(bytes);
const word = Buffer.from(cf.getStream('/WordDocument'));
const table = Buffer.from(cf.getStream('/1Table') || cf.getStream('/0Table'));
const fib = parseFib(word);
const pairs = fib.fibRgFcLcb;
const source = parseMsDoc(bytes);
const pictureBlock = source.blocks.find(b => b.type === 'paragraph' && b.inlines.some(n => n.floating));
const original = pictureBlock.inlines.find(n => n.floating);

test('page picture resolves the referenced PNG, not an inline picture or guessed offset', () => {
  assert.equal(source.assets.length, 1);
  assert.equal(original.asset, source.assets[0]);
  assert.equal(original.asset.mime, 'image/png');
  const png = Buffer.from(original.asset.bytes);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [64, 40]);
  assert.ok(pictureBlock.text.startsWith('Second sheet:'));
  assert.equal(source.blocks[0].inlines.some(n => n.floating), false);
  const pos = original.floating;
  assert.deepEqual([pos.left, pos.top, pos.width, pos.height], [1440, 1440, 5759, 3599]);
  assert.ok(pos.layer < 0);
  const html = renderMsDoc(source).html;
  assert.match(html, /class="msdoc-image msdoc-floating-picture"/);
  assert.ok(html.includes('data:image/png;base64,' + png.toString('base64')));
  assert.match(html, /position:absolute;left:96px;top:96px/);
  assert.match(html, /Last visible paragraph after the anchor/);
});

test('embedded and delayed FBSE use identical PNG bytes; wrong index/size/UID never selects a different picture', () => {
  const dgg = table.subarray(pairs.fcDggInfo, pairs.fcDggInfo + pairs.lcbDggInfo);
  const dggEnd = 8 + dgg.readUInt32LE(4);
  let entry;
  for (let at = 8; at < dggEnd; at += 8 + dgg.readUInt32LE(at + 4)) {
    if (dgg.readUInt16LE(at + 2) === 0xf001) {
      const start = at + 8; entry = Buffer.from(dgg.subarray(start, start + 8 + dgg.readUInt32LE(start + 4))); break;
    }
  }
  assert.ok(entry && entry.readUInt16LE(2) === 0xf007);
  const embeddedAt = 44 + entry[41], size = entry.readUInt32LE(28);
  const blip = entry.length > embeddedAt ? entry.subarray(embeddedAt) : word.subarray(entry.readUInt32LE(36), entry.readUInt32LE(36) + size);
  assert.equal(blip.length, size);
  const delayed = Buffer.from(entry.subarray(0, embeddedAt));
  delayed.writeUInt32LE(delayed.length - 8, 4);
  delayed.writeUInt32LE(13, 36);
  const delayStream = Buffer.concat([Buffer.alloc(13), blip]);
  const embedded = Buffer.concat([delayed, blip]);
  embedded.writeUInt32LE(embedded.length - 8, 4);
  for (const [store, stream] of [[delayed, delayStream], [embedded, Buffer.alloc(0)]]) {
    assert.deepEqual(Buffer.from(extractStoredPicture(store, stream, size).bytes), Buffer.from(original.asset.bytes));
    assert.equal(extractStoredPicture(store, stream, size - 1), null);
    const otherUid = Buffer.from(store); otherUid[10] ^= 1;
    assert.equal(extractStoredPicture(otherUid, stream, size), null);
  }
  const unreferenced = Buffer.concat([delayStream.subarray(0, 13), Buffer.from('unrelated'), blip]);
  assert.equal(extractStoredPicture(delayed, unreferenced, size), null);
});

test('a missing main-story anchor or picture budget does not lose ordinary text', () => {
  const text = 'x'.repeat(fib.fibRgLw.ccpText);
  assert.equal(readFloatingPictures(word, table, pairs, text, text.length, []).size, 0);
  const limited = parseMsDoc(bytes, { maxPictureBytes: 16 });
  assert.equal(limited.assets.length, 0);
  assert.ok(renderMsDoc(limited).html.includes('Last visible paragraph after the anchor.'));
});

test('explicit OfficeArt layering takes precedence, otherwise SPA controls foreground/background', () => {
  const shape = readFloatingDrawings(table, pairs, [])
    .find(item => item.shapeId === original.floating.shapeId);
  // LibreOffice splits use bits between FOPT records. The parsed property
  // represents their merged value; its single offset is not an edit handle.
  // Change only the layering bits in every underlying record, preserving
  // the other flags. Otherwise the test unintentionally generates a conflict.
  const offsets = [];
  const end = shape.offset + 8 + table.readUInt32LE(shape.offset + 4);
  for (let at = shape.offset + 8; at < end; at += 8 + table.readUInt32LE(at + 4)) {
    const type = table.readUInt16LE(at + 2);
    if (![0xf00b, 0xf121, 0xf122].includes(type)) continue;
    for (let i = 0; i < (table.readUInt16LE(at) >>> 4); i++) {
      const entry = at + 8 + 6 * i;
      if ((table.readUInt16LE(entry) & 0x3fff) === 959) offsets.push(entry + 2);
    }
  }
  assert.equal(offsets.length, 2);
  const spa = pairs.fcPlcSpaMom;
  const count = (pairs.lcbPlcSpaMom - 4) / 30;
  assert.equal(count, 1);
  const cp = table.readInt32LE(spa), length = fib.fibRgLw.ccpText;
  const text = ' '.repeat(cp) + '\b' + ' '.repeat(length - cp - 1);
  const flagsAt = spa + 4 * (count + 1) + 20;
  for (const [groupFlags, belowFlag, expectBehind] of [[0x00200020, false, true], [0x00200000, true, false], [0, true, true], [0, false, false]]) {
    const changed = Buffer.from(table);
    for (const at of offsets) {
      changed.writeUInt32LE(((changed.readUInt32LE(at) & ~0x00200020) | groupFlags) >>> 0, at);
    }
    changed.writeUInt16LE((changed.readUInt16LE(flagsAt) & ~0x4000) | (belowFlag ? 0x4000 : 0), flagsAt);
    const result = readFloatingPictures(word, changed, pairs, text, length, []);
    assert.equal(result.size, 1);
    assert.equal(result.get(cp).floating.layer < 0, expectBehind);
  }
});
