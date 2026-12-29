import type { Paper } from './documentFlow.js';

const STYLE = 'urn:oasis:names:tc:opendocument:xmlns:style:1.0';
const FO = 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0';
const local = (el: Element, name: string) =>
  Array.from(el.children).find((it) => it.namespaceURI === STYLE && it.localName === name);

interface BlockStyle {
  before?: boolean;
  after?: boolean;
  fontSize?: number;
  fontFamily?: string;
  lineHeight?: string;
  top?: number;
  bottom?: number;
}

const unit: Record<string, number> = {
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
};

function length(value: string | null, min = 0, max = 8192) {
  const match = /^(\d+(?:\.\d*)?|\.\d+)(px|pt|pc|in|cm|mm)$/.exec(value ?? '');
  if (!match) return undefined;
  const n = Number(match[1]) * unit[match[2]];
  return n >= min && n <= max ? n : undefined;
}

function readStyle(el: Element, base: BlockStyle): BlockStyle {
  const result = { ...base };
  const paragraph = local(el, 'paragraph-properties');
  const type = local(el, 'text-properties');
  if (paragraph) {
    for (const [key, prop] of [
      ['before', 'break-before'],
      ['after', 'break-after'],
    ] as const) {
      const value = paragraph.getAttributeNS(FO, prop);
      if (value === 'page' || value === 'auto') result[key] = value === 'page';
    }
    for (const [key, prop] of [
      ['top', 'margin-top'],
      ['bottom', 'margin-bottom'],
    ] as const) {
      const n = length(paragraph.getAttributeNS(FO, prop));
      if (n != null) result[key] = n;
    }
    const raw = paragraph.getAttributeNS(FO, 'line-height');
    const n = length(raw, 1, 512);
    if (n != null) result.lineHeight = n + 'px';
    else if (raw === 'normal' || /^\d{1,3}(?:\.\d+)?%$/.test(raw ?? '')) result.lineHeight = raw!;
  }
  if (type) {
    const n = length(type.getAttributeNS(FO, 'font-size'), 1, 512);
    if (n != null) result.fontSize = n;
    const family = type.getAttributeNS(FO, 'font-family');
    // A font family is assigned to the individual DOM property, never inserted in a sheet.
    if (family && !/[;{}()]/.test(family)) result.fontFamily = family;
  }
  return result;
}

export function readOdtFlowStyles(content: Document, styles?: Document) {
  const names = new Map<string, Element>();
  let defaults: BlockStyle = {};
  for (const doc of [styles, content]) {
    if (!doc) continue;
    for (const el of doc.getElementsByTagNameNS(STYLE, 'default-style')) {
      if (el.getAttributeNS(STYLE, 'family') === 'paragraph') defaults = readStyle(el, defaults);
    }
    for (const el of doc.getElementsByTagNameNS(STYLE, 'style')) {
      const name = el.getAttributeNS(STYLE, 'name');
      if (name && el.getAttributeNS(STYLE, 'family') === 'paragraph') names.set(name, el);
    }
  }
  const cache = new Map<string, BlockStyle>();
  function resolve(name: string): BlockStyle {
    const path: string[] = [];
    const seen = new Set<string>();
    let node: Element | undefined;
    while (name && !cache.has(name) && !seen.has(name) && (node = names.get(name))) {
      path.push(name);
      seen.add(name);
      name = node.getAttributeNS(STYLE, 'parent-style-name') ?? '';
    }
    let style = cache.get(name) ?? defaults;
    for (const key of path.reverse()) {
      style = readStyle(names.get(key)!, style);
      cache.set(key, style);
    }
    return style;
  }

  const paper: Paper = { width: 794, height: 1123, margins: [42, 48, 42, 48] };
  const master = styles?.getElementsByTagNameNS(STYLE, 'master-page')[0];
  const layoutName = master?.getAttributeNS(STYLE, 'page-layout-name');
  const layout = Array.from(styles?.getElementsByTagNameNS(STYLE, 'page-layout') ?? []).find(
    (el) => el.getAttributeNS(STYLE, 'name') === layoutName,
  );
  const props = layout && local(layout, 'page-layout-properties');
  if (props) {
    paper.width = length(props.getAttributeNS(FO, 'page-width'), 96) ?? paper.width;
    paper.height = length(props.getAttributeNS(FO, 'page-height'), 96) ?? paper.height;
    const all = length(props.getAttributeNS(FO, 'margin'));
    const margins = paper.margins.map(
      (initial, i) =>
        length(props.getAttributeNS(FO, 'margin-' + ['top', 'right', 'bottom', 'left'][i])) ??
        all ??
        initial,
    ) as Paper['margins'];
    if (margins[0] + margins[2] < paper.height - 24) {
      paper.margins[0] = margins[0];
      paper.margins[2] = margins[2];
    }
    if (margins[1] + margins[3] < paper.width - 24) {
      paper.margins[1] = margins[1];
      paper.margins[3] = margins[3];
    }
  }
  return { resolve, paper };
}
