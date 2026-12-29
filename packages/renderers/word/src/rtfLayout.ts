import type { FlowBlock, Paper } from './documentFlow.js';

// RTFJS exposes rendered paragraphs but not the document's authored page breaks.
// Preserve original bytes except for the exact body control words we translate.
// Never decode/re-encode the RTF as UTF-8: it can contain legacy text or binary images.
export function prepareRtfLayout(input: ArrayBuffer, uid: () => string) {
  const data = new Uint8Array(input);
  const paper: Paper = { width: 816, height: 1056, margins: [96, 120, 96, 120] };
  const cuts: Array<[number, number]> = [];
  const hidden = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'generator',
    'pict',
    'object',
    'objdata',
    'fldinst',
    'header',
    'headerl',
    'headerr',
    'headerf',
    'footer',
    'footerl',
    'footerr',
    'footerf',
    'footnote',
    'annotation',
    'listtable',
    'listoverridetable',
    'filetbl',
    'datastore',
    'themedata',
    'shp',
    'nonshppict',
    'shppict',
  ]);
  let state = { body: true, uc: 1, first: true };
  const stack: Array<typeof state> = [];
  const numbers: Record<string, number> = {};
  let fallback = 0;

  for (let pos = 0; pos < data.length;) {
    const start = pos,
      byte = data[pos++];
    if (byte === 0x7b) {
      // open group
      stack.push(state);
      state = { ...state, first: true };
      fallback = 0;
      continue;
    }
    if (byte === 0x7d) {
      state = stack.pop() ?? state;
      fallback = 0;
      continue;
    }
    if (byte === 13 || byte === 10) continue;
    if (byte !== 0x5c || pos >= data.length) {
      if (fallback) fallback--;
      else if (byte !== 32) state.first = false;
      continue;
    }
    const first = data[pos++];
    const letter = (n: number) => (n >= 65 && n <= 90) || (n >= 97 && n <= 122);
    if (!letter(first)) {
      if (first === 39) pos = Math.min(pos + 2, data.length); // hex-escaped literal byte
      if (fallback) {
        fallback--;
        continue;
      }
      if (first === 42 && state.first)
        state.body = false; // ignore optional destinations
      else state.first = false;
      continue;
    }
    const wordStart = pos - 1;
    while (pos < data.length && letter(data[pos])) pos++;
    // All layout controls have small, fixed names; never allocate an unbounded token string.
    const word = pos - wordStart <= 32 ? String.fromCharCode(...data.subarray(wordStart, pos)) : '';
    const negative = data[pos] === 45;
    if (negative) pos++;
    const digits = pos;
    let n = 0;
    while (data[pos] >= 48 && data[pos] <= 57) {
      n = Math.min(n * 10 + data[pos] - 48, 0x80000000);
      pos++;
    }
    const hasNumber = pos > digits;
    if (negative) n = -n;
    if (data[pos] === 32) pos++;
    if (word === 'bin' && hasNumber) {
      if (n < 0 || n > data.length - pos) return { buffer: input, paper, marker: '' };
      pos += n;
      if (fallback) fallback--;
      state.first = false;
      continue;
    }
    if (fallback) {
      fallback--;
      continue;
    }
    if (state.first && hidden.has(word)) state.body = false;
    state.first = false;
    if (word === 'uc' && hasNumber && n >= 0) state.uc = n;
    if (word === 'u' && hasNumber) fallback = state.uc;
    if (!state.body) continue;
    if (word === 'page' && !hasNumber) cuts.push([start, pos]);
    if (
      stack.length === 1 &&
      hasNumber &&
      n >= 0 &&
      n <= 65535 &&
      ['paperw', 'paperh', 'margt', 'margr', 'margb', 'margl'].includes(word)
    )
      numbers[word] = n;
  }
  if (numbers.paperw >= 1440) paper.width = numbers.paperw / 15;
  if (numbers.paperh >= 1440) paper.height = numbers.paperh / 15;
  const m = Object.fromEntries(
    ['margt', 'margr', 'margb', 'margl'].map((key, i) => [
      key,
      numbers[key] != null ? numbers[key] / 15 : paper.margins[i],
    ]),
  );
  if (m.margt + m.margb < paper.height - 24) {
    paper.margins[0] = m.margt;
    paper.margins[2] = m.margb;
  }
  if (m.margr + m.margl < paper.width - 24) {
    paper.margins[1] = m.margr;
    paper.margins[3] = m.margl;
  }
  if (!cuts.length) return { buffer: input, paper, marker: '' };
  // In an ordinary RTF text group, this unpredictable run survives character
  // formatting, cannot extend the previous control word, and is never a URL/field.
  const marker = 'FvPage' + uid().replace(/[^A-Za-z0-9]/g, '') + 'End';
  const replacement = new TextEncoder().encode('{' + marker + '}');
  const result = new Uint8Array(
    data.length + cuts.reduce((n, [a, b]) => n + replacement.length - (b - a), 0),
  );
  let cursor = 0,
    out = 0;
  for (const [start, end] of cuts) {
    result.set(data.subarray(cursor, start), out);
    out += start - cursor;
    result.set(replacement, out);
    out += replacement.length;
    cursor = end;
  }
  result.set(data.subarray(cursor), out);
  return { buffer: result.buffer, paper, marker };
}

/** Split the sanitized output at the original control, preserving both runs' DOM formatting. */
export function rtfFlowBlocks(element: HTMLElement, marker: string): FlowBlock[] {
  const text = (marker && element.textContent) || '';
  let place = marker ? text.indexOf(marker) : -1;
  if (place < 0) return [{ element }];
  const doc = element.ownerDocument;
  const walker = doc.createTreeWalker(element, 4);
  const nodes: Array<{ node: Text; start: number }> = [];
  let pos = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.length) {
      nodes.push({ node, start: pos });
      pos += node.length;
    }
  }
  const locations: Array<{ a: Text; x: number; b: Text; y: number }> = [];
  let i = 0;
  while (place >= 0) {
    while (i + 1 < nodes.length && nodes[i + 1].start <= place) i++;
    const a = nodes[i];
    const end = place + marker.length;
    while (i + 1 < nodes.length && nodes[i + 1].start < end) i++;
    locations.push({ a: a.node, x: place - a.start, b: nodes[i].node, y: end - nodes[i].start });
    place = text.indexOf(marker, end);
  }
  const pieces: FlowBlock[] = [];
  for (let k = locations.length - 1; k >= 0; k--) {
    const { a, x, b, y } = locations[k];
    const tail = element.cloneNode(false) as HTMLElement;
    const range = doc.createRange();
    range.setStart(b, y);
    range.setEnd(element, element.childNodes.length);
    tail.append(range.extractContents());
    range.setStart(a, x);
    range.setEnd(b, y);
    range.deleteContents();
    pieces.push({ element: tail, before: true });
  }
  return [{ element }, ...pieces.reverse()];
}
