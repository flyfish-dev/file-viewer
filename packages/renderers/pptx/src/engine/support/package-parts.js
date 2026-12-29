import { parse, decodeXmlText } from './txml.js';
import { getFirstSlideNumber, getDrawingTextRuns } from './drawing-semantics.js';

const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const slideType = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
const presentationPath = 'ppt/presentation.xml';
const relPrefix = /^http:\/\/schemas\.(?:openxmlformats\.org\/officeDocument\/2006|microsoft\.com\/office\/2007)\/relationships\//;
const imageTypes = new Map(Object.entries({
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg',
  png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff',
  emf: 'image/x-emf', wmf: 'image/x-wmf',
}));
const supportedImages = new Set(imageTypes.values());
const extension = name => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const sibling = name => name.slice(0, name.lastIndexOf('/') + 1);

function partPath(path) {
  const result = [];
  for (const part of String(path || '').split('/')) {
    if (part === '..') result.pop();
    else if (part && part !== '.') result.push(part);
  }
  return result.join('/');
}

function resolveTarget(source, target) {
  if (!target || /^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target)) return target || '';
  return partPath(target.startsWith('/') ? target : sibling(source) + target);
}

export async function readXmlFile(zip, path, { legacy = false, diagram = false } = {}) {
  if (!path) return null;
  try {
    const entry = zip.file(path);
    if (!entry) return null;
    let xml = await entry.async('text');
    if (legacy) xml = xml.replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1');
    // A run containing only spaces or tabs still contributes to its line.
    const content = parse(xml, { simplify: true, keepWhitespace: true, diagram });
    delete content['?xml'];
    return content;
  } catch {
    // Optional or damaged parts must not prevent unrelated slides from loading.
    return null;
  }
}

async function relationships(zip, source) {
  const resources = Object.create(null);
  const linked = Object.create(null);
  if (source) {
    const dir = sibling(source);
    const file = dir + '_rels/' + source.slice(dir.length) + '.rels';
    const xml = await readXmlFile(zip, file);
    for (const relation of list(xml?.Relationships?.Relationship)) {
      const attrs = relation?.attrs;
      if (!attrs?.Id) continue;
      const type = String(attrs.Type || '').replace(relPrefix, '');
      const target = resolveTarget(source, attrs.Target);
      const external = attrs.TargetMode === 'External';
      resources[attrs.Id] = { type, target, external };
      if (!external) linked[type] = target;
    }
  }
  return { resources, linked };
}

function indexPlaceholders(tree) {
  const idTable = Object.create(null), idxTable = Object.create(null), typeTable = Object.create(null);
  const pageLabelKinds = Object.create(null);
  for (const nodes of Object.values(tree ?? {})) {
    for (const shape of list(nodes)) {
      const nv = shape?.['p:nvSpPr'];
      if (!nv) continue;
      const id = nv['p:cNvPr']?.attrs?.id;
      const ph = nv['p:nvPr']?.['p:ph']?.attrs;
      if (id !== undefined) idTable[id] = shape;
      if (ph?.idx !== undefined) idxTable[ph.idx] = shape;
      if (ph?.type !== undefined) typeTable[ph.type] = shape;
      if (ph) {
        // For host labels only: idx defaults to zero in OOXML. A malformed
        // layout assigning conflicting kinds to the same index is ambiguous.
        const key = ph.idx ?? '0', kind = ph.type ?? 'obj';
        const previous = pageLabelKinds[key];
        pageLabelKinds[key] = previous === undefined || previous === kind ? kind : null;
      }
    }
  }
  return { idTable, idxTable, typeTable, pageLabelKinds };
}

async function readTypes(zip) {
  const content = (await readXmlFile(zip, '[Content_Types].xml'))?.Types;
  const defaults = new Map(), overrides = new Map(), slides = [];
  for (const { attrs } of list(content?.Default)) {
    if (attrs?.Extension) defaults.set(attrs.Extension.toLowerCase(), attrs.ContentType);
  }
  for (const { attrs } of list(content?.Override)) {
    if (!attrs?.PartName) continue;
    const name = partPath(attrs.PartName);
    overrides.set(name, attrs.ContentType);
    if (attrs.ContentType === slideType) slides.push(name);
  }
  return { slides, defaults, overrides };
}

function paragraphText(p, softBreak = '') {
  return getDrawingTextRuns(p).map(run => run?.type === 'br' ? softBreak : run?.['a:t'])
    .filter(value => typeof value === 'string').map(decodeXmlText).join('').trim();
}

/** A host label is the author's slide name or visible title, never guessed from body copy. */
export function slidePageTitle(xml, layout) {
  const content = xml?.['p:sld']?.['p:cSld'];
  const name = decodeXmlText(content?.attrs?.name).trim();
  if (name) return name;
  for (const shape of list(content?.['p:spTree']?.['p:sp'])) {
    const nv = shape?.['p:nvSpPr'];
    if (['1', 'true'].includes(nv?.['p:cNvPr']?.attrs?.hidden)) continue;
    const ph = nv?.['p:nvPr']?.['p:ph']?.attrs;
    if (!ph) continue;
    const kind = ph.type ?? layout?.pageLabelKinds?.[ph.idx ?? '0'];
    if (kind !== 'title' && kind !== 'ctrTitle') continue;
    const title = list(shape?.['p:txBody']?.['a:p']).map(p => paragraphText(p, ' ')).filter(Boolean).join(' ');
    if (title) return title;
  }
  return '';
}

// Reading an outline does not resolve media, charts or layouts.
function slideSummary(xml) {
  const lines = [];
  let title = '', length = 0;
  const tree = xml?.['p:sld']?.['p:cSld']?.['p:spTree'];
  for (const shape of list(tree?.['p:sp'])) {
    const nv = shape?.['p:nvSpPr'];
    if (['1', 'true'].includes(nv?.['p:cNvPr']?.attrs?.hidden)) continue;
    const kind = nv?.['p:nvPr']?.['p:ph']?.attrs?.type;
    if (['dt', 'ftr', 'sldNum', 'hdr'].includes(kind)) continue;
    for (const p of list(shape?.['p:txBody']?.['a:p'])) {
      const line = paragraphText(p).slice(0, 512);
      if (!line) continue;
      if (!title && (kind === 'title' || kind === 'ctrTitle')) title = line;
      if (length < 512) { lines.push(line); length += line.length + 1; }
    }
  }
  return { title: (title || lines[0] || '').slice(0, 180), summary: lines.join('\n').slice(0, 512) };
}

// All caches are isolated to a single presentation and its owning Worker.
export class PresentationParts {
  constructor(zip, reusable = false) {
    this.zip = zip;
    this.pages = reusable ? new Map() : null;
    this.outline = new Map();
    this.types = readTypes(zip);
    this.presentation = readXmlFile(zip, presentationPath).then(xml => xml?.['p:presentation']);
    this.layers = new Map();
  }

  async slideOrder() {
    const [{ slides }, presentation, { resources }] = await Promise.all([
      this.types, this.presentation, relationships(this.zip, presentationPath),
    ]);
    const available = new Set(slides);
    const ordered = [];
    for (const item of list(presentation?.['p:sldIdLst']?.['p:sldId'])) {
      const rel = resources[item.attrs?.['r:id']];
      if (rel?.type === 'slide' && !rel.external && available.has(rel.target)) ordered.push(rel.target);
    }
    if (!ordered.length) return slides;
    const seen = new Set(ordered);
    return ordered.concat(slides.filter(name => !seen.has(name)));
  }

  async metadata(incSlide) {
    this.info ??= Promise.all([
      this.presentation, readXmlFile(this.zip, 'docProps/app.xml'), readXmlFile(this.zip, 'ppt/tableStyles.xml'),
    ]);
    const [pres, app, tableStyles] = await this.info;
    const size = pres?.['p:sldSz']?.attrs;
    const number = (value, fallback) => Number.isFinite(parseFloat(value)) ? parseFloat(value) : fallback;
    return {
      slideSize: {
        width: Math.trunc(number(size?.cx, 9144000) / 9525 + number(incSlide?.width, 0)),
        height: Math.trunc(number(size?.cy, 6858000) / 9525 + number(incSlide?.height, 0)),
      },
      legacy: parseInt(app?.Properties?.AppVersion, 10) <= 12,
      defaultTextStyle: pres?.['p:defaultTextStyle'] ?? {},
      firstSlideNumber: getFirstSlideNumber(pres?.attrs?.firstSlideNum),
      tableStyles,
    };
  }

  async contentType(path) {
    const { overrides, defaults } = await this.types;
    const name = partPath(path);
    return String((overrides.has(name) ? overrides.get(name) : defaults.get(extension(name))) || '').trim().toLowerCase();
  }

  async imageType(path) {
    const type = await this.contentType(path);
    if (type === 'image/emf' || type === 'image/wmf') return 'image/x-' + type.slice(6);
    return supportedImages.has(type) ? type : imageTypes.get(extension(path));
  }

  async layer(path, tag) {
    const key = tag + ':' + (path ?? '');
    if (this.layers.has(key)) return this.layers.get(key);
    const [content, { resources, linked }] = await Promise.all([
      readXmlFile(this.zip, path), relationships(this.zip, path),
    ]);
    const index = tag === 'a:theme' ? undefined : indexPlaceholders(content?.[tag]?.['p:cSld']?.['p:spTree']);
    const layer = { content, resources, linked, index };
    // Keep memory bounded even for decks with a different layout on every page.
    if (this.layers.size >= 32) this.layers.delete(this.layers.keys().next().value);
    this.layers.set(key, layer);
    return layer;
  }

  page(path, legacy, outline = false) {
    const cached = this.pages?.get(path);
    if (cached) {
      if (!outline) {
        this.pages.delete(path);
        this.pages.set(path, cached);
      }
      return cached;
    }
    const page = { xml: readXmlFile(this.zip, path, { legacy }) };
    // Only a reusable session retains pages. Outline requests can fill free
    // slots but must never evict the cover or the active slide.
    if (this.pages && (!outline || this.pages.size < 8)) {
      if (this.pages.size >= 8) this.pages.delete(this.pages.keys().next().value);
      this.pages.set(path, page);
    }
    return page;
  }

  async summary(path, slideNumber, legacy) {
    if (!this.outline.has(path)) {
      const xml = await this.page(path, legacy, true).xml;
      this.outline.set(path, slideSummary(xml));
    }
    return { slideNumber, ...this.outline.get(path) };
  }

  async slide(path, legacy) {
    const page = this.page(path, legacy);
    const [slideContent, { resources, linked }] = await Promise.all([
      page.xml, page.rels ??= relationships(this.zip, path),
    ]);
    const layout = await this.layer(linked.slideLayout, 'p:sldLayout');
    const master = await this.layer(layout.linked.slideMaster, 'p:sldMaster');
    const [theme, drawing, diagram] = await Promise.all([
      this.layer(master.linked.theme, 'a:theme'),
      readXmlFile(this.zip, linked.diagramDrawing, { diagram: true }),
      relationships(this.zip, linked.diagramDrawing),
    ]);
    return {
      slideContent, slideResObj: resources,
      slideLayoutContent: layout.content, slideLayoutTables: layout.index, layoutResObj: layout.resources,
      slideMasterContent: master.content, slideMasterTables: master.index, masterResObj: master.resources,
      slideMasterTextStyles: master.content?.['p:sldMaster']?.['p:txStyles'],
      themeContent: theme.content, themeResObj: theme.resources,
      digramFileContent: drawing, diagramResObj: diagram.resources,
    };
  }
}
