import type { FibRgFcLcb, MsDocHeaderFooterKind, MsDocWarning } from '../types.js';
import { MAX_LAYOUT_RECORDS, tableSlice } from './layout-binary.js';

/** MS-DOC 2.3.3: these six positions are fixed even when a story is absent. */
const slots: readonly MsDocHeaderFooterKind[] = [
  'evenHeader', 'oddHeader', 'evenFooter', 'oddFooter', 'firstHeader', 'firstFooter',
];

export interface HeaderFooterDirectory {
  evenAndOdd: boolean;
  sections: Partial<Record<MsDocHeaderFooterKind, number>>[];
  ranges: { start: number; end: number }[];
}

/** Keep one range for each authored story. Links to a previous section are indices,
 * not copies of its text; an explicitly empty paragraph overrides a linked story. */
export function readHeaderFooterDirectory(
  table: Uint8Array, fields: FibRgFcLcb, text: string, start: number, length: number, sections: number,
  warnings: MsDocWarning[],
): HeaderFooterDirectory | undefined {
  if (!length || !sections) return;
  try {
    const plc = tableSlice(table, fields, 'PlcfHdd');
    if (!plc) return;
    // Six separator CPs, six per section, one end CP, one undefined sentinel.
    const count = 8 + 6 * sections;
    if (sections > MAX_LAYOUT_RECORDS || plc.bytes.length !== count * 4) throw new Error('section count');
    const view = new DataView(plc.bytes.buffer, plc.bytes.byteOffset, plc.bytes.byteLength);
    const cp = (index: number) => view.getInt32(index * 4, true);
    if (cp(0) !== 0 || cp(count - 2) !== length - 1) throw new Error('story bounds');
    for (let i = 1; i < count - 1; i++) if (cp(i) < cp(i - 1)) throw new Error('unordered story bounds');
    const dop = tableSlice(table, fields, 'Dop');
    const result: HeaderFooterDirectory = {
      evenAndOdd: !!(dop && (dop.bytes[0]! & 1)), ranges: [], sections: [],
    };
    let invalidStories = 0;
    for (let section = 0; section < sections; section++) {
      const map = { ...result.sections[section - 1] };
      for (const [index, kind] of slots.entries()) {
        const at = 6 + section * 6 + index;
        const first = cp(at), end = cp(at + 1);
        if (end === first) continue; // An absent story inherits the same slot.
        map[kind] = result.ranges.length;
        // Each authored header/footer ends with a paragraph mark AND a guard. If a
        // producer damages one slot, suppress that override instead of truncating a
        // real character or showing the preceding section's unrelated story.
        const guarded = end - first >= 2 && text[start + end - 2] === '\r' && text[start + end - 1] === '\r';
        if (!guarded) invalidStories++;
        result.ranges.push({ start: start + first, end: start + (guarded ? end - 1 : first) });
      }
      result.sections.push(map);
    }
    if (invalidStories) warnings.push({ code: 'MSDOC_HEADER_FOOTER_STORY_INVALID', count: invalidStories,
      message: 'One or more header/footer stories lacked their terminating paragraph and guard marks.' });
    return result;
  } catch (error) {
    warnings.push({ code: 'MSDOC_HEADER_FOOTER_DIRECTORY_INVALID',
      message: 'Legacy Word header/footer stories could not be resolved: ' + (error as Error).message });
  }
}
