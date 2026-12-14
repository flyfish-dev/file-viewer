import type { MsgStorage, MsgStream } from './msgCfb.js';

// MS-OXMSG 2.2.2. Embedded messages are storages, not standalone file
// streams. Export just that subtree and the shared named-property map into
// a fresh MS-CFB v3 file. No parent sectors or allocation slack are copied.
const FREE = 0xffffffff, END = 0xfffffffe;
const blocks = (size: number, width: number) => Math.ceil(size / width);
type Entry = MsgStorage | MsgStream;
interface Node {
  entry: Entry;
  left: number;
  right: number;
  child: number;
  red: boolean;
}

// MS-CFB compares UTF-16 name lengths before comparing uppercase names.
function compareNames(a: Entry, b: Entry) {
  if (a.name.length !== b.name.length) return a.name.length - b.name.length;
  const left = a.name.toUpperCase(), right = b.name.toUpperCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

export function embeddedMessage(folder: MsgStorage, root: MsgStorage, limit: number) {
  const children = folder.children.slice();
  const names = root.children.find(item => item.name === '__nameid_version1.0');
  if (names && !children.some(item => item.name === names.name)) children.push(names);
  const index = children.findIndex(item => item.name === '__properties_version1.0');
  const props = children[index];
  if (!props || !('read' in props) || props.size < 24 || (props.size - 24) % 16 || props.size + 8 > 2 * 1024 * 1024)
    throw new Error('Invalid embedded MSG properties.');
  // Only the outermost message has eight reserved bytes after the counters.
  children[index] = { name: props.name, size: props.size + 8, read() {
    const bytes = props.read();
    const result = new Uint8Array(bytes.length + 8);
    result.set(bytes.subarray(0, 24));
    result.set(bytes.subarray(24), 32);
    return result;
  } };

  const nodes: Node[] = [];
  let mini = 0, regular = 0;
  function add(entry: Entry, red: boolean) {
    const node = { entry, left: FREE, right: FREE, child: FREE, red };
    const id = nodes.push(node) - 1;
    if ('read' in entry) {
      if (entry.size < 4096) mini += blocks(entry.size, 64);
      else regular += blocks(entry.size, 512);
    }
    return id;
  }
  add({ ...folder, name: 'Root Entry', children }, false);
  for (const node of nodes) {
    if (!('children' in node.entry)) continue;
    const items = node.entry.children.slice().sort(compareNames);
    if (items.some((item, i) => i > 0 && compareNames(items[i - 1], item) === 0))
      throw new Error('Duplicate embedded MSG entry.');
    // A median split creates at most two leaf depths. Color only the
    // deepest leaves red to give all sibling paths the same black height.
    const bottom = Math.floor(Math.log2(items.length));
    function tree(lo: number, hi: number, depth: number): number {
      if (lo >= hi) return FREE;
      const mid = (lo + hi) >>> 1;
      const id = add(items[mid], depth > 0 && depth === bottom);
      nodes[id].left = tree(lo, mid, depth + 1);
      nodes[id].right = tree(mid + 1, hi, depth + 1);
      return id;
    }
    node.child = tree(0, items.length, 0);
  }

  // Contiguous sectors: directory, MiniFAT, root mini stream, large streams,
  // FAT and any DIFAT overflow. Include the allocation tables in their own size.
  const dir = blocks(nodes.length, 4), miniFat = blocks(mini, 128);
  const miniStart = dir + miniFat;
  const data = miniStart + blocks(mini, 8) + regular;
  let fat = 0, difat = 0;
  while (fat < blocks(data + fat + difat, 128)) {
    fat = blocks(data + fat + difat, 128);
    difat = blocks(Math.max(0, fat - 109), 127);
  }
  const size = (1 + data + fat + difat) * 512;
  if (size > limit) throw new Error('Embedded MSG exceeds the size limit.');
  const bytes = new Uint8Array(size), view = new DataView(bytes.buffer);
  const put = (offset: number, value: number) => view.setUint32(offset, value, true);
  const sector = (id: number) => (id + 1) * 512;
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  bytes.set([0x3e, 0, 3, 0, 0xfe, 0xff, 9, 0, 6, 0], 24);
  put(44, fat);
  put(56, 4096);
  put(60, miniFat ? dir : END);
  put(64, miniFat);
  put(68, difat ? data + fat : END);
  put(72, difat);
  bytes.fill(255, 76, 512);
  bytes.fill(255, sector(dir), sector(miniStart));
  bytes.fill(255, sector(data));
  for (let i = 0; i < fat; i++) {
    const j = i - 109;
    put(j < 0 ? 76 + i * 4 : sector(data + fat + Math.floor(j / 127)) + j % 127 * 4, data + i);
    put(sector(data) + (data + i) * 4, 0xfffffffd);
  }
  for (let i = 0; i < difat; i++) {
    const id = data + fat + i;
    put(sector(id) + 508, i + 1 < difat ? id + 1 : END);
    put(sector(data) + id * 4, 0xfffffffc);
  }
  let next = 0, nextMini = 0;
  function allocate(count: number, small = false) {
    if (!count) return END;
    const start = small ? nextMini : next;
    const table = sector(small ? dir : data);
    for (let i = start; i < start + count; i++) put(table + i * 4, i + 1 === start + count ? END : i + 1);
    if (small) nextMini += count;
    else next += count;
    return start;
  }
  allocate(dir);
  allocate(miniFat);
  nodes.forEach(({ entry, left, right, child, red }, id) => {
    const offset = 512 + 128 * id;
    const name = entry.name;
    for (let i = 0; i < name.length; i++) view.setUint16(offset + i * 2, name.charCodeAt(i), true);
    bytes[offset + 64] = (name.length + 1) * 2;
    bytes[offset + 66] = !id ? 5 : 'read' in entry ? 2 : 1;
    bytes[offset + 67] = red ? 0 : 1;
    put(offset + 68, left);
    put(offset + 72, right);
    put(offset + 76, child);
    if ('read' in entry) {
      const small = entry.size < 4096;
      const start = allocate(blocks(entry.size, small ? 64 : 512), small);
      put(offset + 116, start);
      put(offset + 120, entry.size);
      if (entry.size) bytes.set(entry.read(), small ? sector(miniStart) + start * 64 : sector(start));
    } else if (id) bytes.set(entry.metadata, offset + 80);
    else {
      bytes.set([0x0b, 0x0d, 2, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46], offset + 80);
      put(offset + 116, allocate(blocks(mini, 8)));
      put(offset + 120, mini * 64);
    }
  });
  return bytes;
}
