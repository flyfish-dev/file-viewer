import type { FibRgFcLcb, ImageAsset, ImageInlineNode, MsDocWarning } from '../types.js';
import { MAX_LAYOUT_BYTES, MAX_LAYOUT_RECORDS, readLayoutPlc, tableSlice } from './layout-binary.js';
import { readFloatingDrawings } from './floating-drawings.js';
import { extractStoredPicture, parseOfficeArtRecordHeader } from './objects.js';

type AnchoredPicture = Pick<ImageInlineNode, 'asset'> & { floating: NonNullable<ImageInlineNode['floating']> };

/** The index in pib is one-based, including unsupported entries. Follow record
 * boundaries only: raw image-like bytes elsewhere in the streams aren't assets. */
function pictureStore(dgg: Uint8Array): Uint8Array[] {
  const group = parseOfficeArtRecordHeader(dgg, 0);
  if (group?.recType !== 0xf000 || group.recVer !== 15) return [];
  let entries: Uint8Array[] | undefined;
  let groupsRead = 0;
  for (let at = 8; at < group.size;) {
    if (++groupsRead > MAX_LAYOUT_RECORDS) return [];
    const child = parseOfficeArtRecordHeader(dgg, at);
    if (!child || at + child.size > group.size) return [];
    if (child.recType === 0xf001) {
      if (entries || child.recVer !== 15) return [];
      entries = [];
      const end = at + child.size;
      for (let p = at + 8; p < end;) {
        const item = parseOfficeArtRecordHeader(dgg, p);
        if (!item || p + item.size > end || entries.length >= child.recInstance) return [];
        entries.push(dgg.subarray(p, p + item.size));
        p += item.size;
      }
      if (entries.length !== child.recInstance) return [];
    }
    at += child.size;
  }
  return entries ?? [];
}

/** Resolve main-story, page-positioned, through-text (non-wrapping) pictures.
 * Text and inline PICF images stay on their existing paths. Never guess the
 * page, an image index, or the geometry of grouped/rotated/cropped shapes. */
export function readFloatingPictures(
  word: Uint8Array, table: Uint8Array, pairs: FibRgFcLcb,
  text: string, mainLength: number, warnings: MsDocWarning[], maxPictureBytes?: number,
): Map<number, AnchoredPicture> {
  const result = new Map<number, AnchoredPicture>();
  if (!pairs.lcbPlcSpaMom || !pairs.lcbDggInfo) return result;
  try {
    const dgg = tableSlice(table, pairs, 'DggInfo');
    const spa = tableSlice(table, pairs, 'PlcSpaMom');
    if (!dgg || !spa) return result;
    const store = pictureStore(dgg.bytes);
    if (!store.length) return result;

    const drawings = readFloatingDrawings(table, pairs, warnings).filter(s => s.storyKind === 'main');
    const byId = new Map<number, (typeof drawings)[number] | null>();
    for (const shape of drawings) byId.set(shape.shapeId, byId.has(shape.shapeId) ? null : shape);
    const cache = new Map<number, ImageAsset | null>();
    let bytesRemaining = MAX_LAYOUT_BYTES;
    for (const row of readLayoutPlc(spa.bytes, 26, spa.offset)) {
      if (row.start >= mainLength || row.end <= row.start || text[row.start] !== '\b') continue;
      const v = row.bytes, shape = byId.get(v.getUint32(0, true)), flags = v.getUint16(20, true);
      if (!shape || shape.shapeType !== 75 || shape.reasons.length || shape.parentShapeId != null) continue;
      const scalar = (id: number, fallback: number) => {
        const p = shape.properties.find(x => x.id === id);
        return !p ? fallback : !p.complex && !p.blip ? p.value : NaN;
      };
      if (((flags >>> 5) & 15) !== 3 || scalar(912, (flags >>> 1) & 3) !== 1 ||
          scalar(914, (flags >>> 3) & 3) !== 1 || scalar(911, 0) !== 0 || scalar(913, 0) !== 0 ||
          [256, 257, 258, 259].some(id => scalar(id, 0) !== 0)) continue;
      const pib = shape.properties.find(p => p.id === 260 && p.blip && !p.complex);
      if (!pib || pib.value < 1 || pib.value > store.length) continue;
      const left = v.getInt32(4, true), top = v.getInt32(8, true);
      const width = v.getInt32(12, true) - left, height = v.getInt32(16, true) - top;
      if (width <= 0 || height <= 0 || [left, top, width, height].some(n => Math.abs(n) > 65535)) continue;
      if (!cache.has(pib.value)) {
        const limit = Math.min(bytesRemaining, maxPictureBytes ?? 8 * 1024 * 1024);
        cache.set(pib.value, extractStoredPicture(store[pib.value - 1]!, word, limit));
      }
      const asset = cache.get(pib.value);
      if (!asset || asset.bytes.length > bytesRemaining) continue;
      bytesRemaining -= asset.bytes.length;
      // A Word-produced cover sets both booleans. Some producers write only
      // OfficeArt's explicit fUsefBehindDocument/fBehindDocument pair; the
      // native print order then puts the picture behind the paragraph as well.
      const group = scalar(959, 0);
      const belowText = group & 0x00200000 ? !!(group & 0x20) : !!(flags & 0x4000);
      result.set(row.start, { asset, floating: { left, top, width, height, shapeId: shape.shapeId,
        // Behind-text layers remain in source drawing order and never cover body text.
        layer: (belowText ? -MAX_LAYOUT_RECORDS : 1) + shape.fileOrder } });
    }
  } catch {
    warnings.push({ code: 'MSDOC_FLOATING_PICTURE_INVALID', message: 'Skipped an invalid floating picture table; body text was retained.' });
  }
  return result;
}
