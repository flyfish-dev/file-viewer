import {
  resolveFileViewerDataSqlWasmUrl,
  resolveFileViewerRuntimeAssetBaseUrl,
} from '@file-viewer/core/assets';
import { createFileViewerTranslator } from '@file-viewer/core';
import { loadAvro, loadParquet, loadSqlite } from './data-imports.js';
import type {
  FileRenderContext,
  FileViewerRenderedInstance,
} from '@file-viewer/core';

declare global {
  interface Window {
    __FLYFISH_DATA_SQL_WASM_URL__?: string;
  }
}

interface DataPreview {
  title: string | (() => string);
  summary: Array<{ label: string | (() => string); value: string | (() => string) }>;
  rows?: Array<Record<string, unknown>>;
  text?: string;
  image?: string;
  fontFamily?: string;
}

const dataStyle = `
.data-viewer{min-height:100%;padding:28px;background:#eef1f4;color:#132235}
.data-card{max-width:1080px;margin:0 auto;overflow:hidden;border:1px solid rgba(15,23,42,.08);border-radius:8px;background:#fff;box-shadow:0 18px 48px rgba(15,23,42,.12)}
.data-header{padding:20px 24px;border-bottom:1px solid rgba(15,23,42,.08)}
.data-header span{color:#0f766e;font-size:12px;font-weight:800}
.data-header h2{margin:6px 0 0;font-size:24px}
.data-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:1px;background:rgba(15,23,42,.08)}
.data-summary div{min-width:0;padding:15px 18px;background:#f8fafc}
.data-summary span{display:block;color:#64748b;font-size:12px}
.data-summary strong{display:block;margin-top:5px;overflow:hidden;color:#132235;font-size:15px;text-overflow:ellipsis;white-space:nowrap}
.font-preview{padding:34px 28px;border-top:1px solid rgba(15,23,42,.08);font-size:42px;line-height:1.45;word-break:break-word}
.asset-image{padding:24px;border-top:1px solid rgba(15,23,42,.08);background:#f8fafc;text-align:center}
.asset-image img{max-width:100%;max-height:70vh;box-shadow:0 10px 30px rgba(15,23,42,.16)}
.asset-text{margin:0;padding:18px 24px;overflow:auto;border-top:1px solid rgba(15,23,42,.08);background:#111827;color:#e5e7eb;font-size:13px;line-height:1.7}
.data-table-wrap{max-height:520px;overflow:auto;border-top:1px solid rgba(15,23,42,.08)}
.data-table{width:100%;border-collapse:collapse;font-size:13px}
.data-table th,.data-table td{max-width:260px;padding:10px 12px;border-bottom:1px solid rgba(15,23,42,.08);overflow:hidden;text-align:left;text-overflow:ellipsis;white-space:nowrap}
.data-table th{position:sticky;top:0;background:#f8fafc;color:#64748b;z-index:1}
[data-viewer-theme='dark'] .data-viewer{background:#101820;color:#e5eef8}
[data-viewer-theme='dark'] .data-card{border-color:rgba(148,163,184,.18);background:#111827;box-shadow:0 22px 56px rgba(0,0,0,.32)}
[data-viewer-theme='dark'] .data-header,[data-viewer-theme='dark'] .font-preview,[data-viewer-theme='dark'] .asset-image,[data-viewer-theme='dark'] .data-table-wrap{border-color:rgba(148,163,184,.18)}
[data-viewer-theme='dark'] .data-header h2,[data-viewer-theme='dark'] .data-summary strong,[data-viewer-theme='dark'] .data-table{color:#f8fafc}
[data-viewer-theme='dark'] .data-summary,[data-viewer-theme='dark'] .data-table th,[data-viewer-theme='dark'] .data-table td{border-color:rgba(148,163,184,.18)}
[data-viewer-theme='dark'] .data-summary div,[data-viewer-theme='dark'] .data-table th{background:#151f2b}
[data-viewer-theme='dark'] .data-summary span,[data-viewer-theme='dark'] .data-table th{color:#94a3b8}
[data-viewer-theme='dark'] .asset-image{background:#151f2b}
@media (prefers-color-scheme:dark){[data-viewer-theme='system'] .data-viewer{background:#101820;color:#e5eef8}[data-viewer-theme='system'] .data-card{border-color:rgba(148,163,184,.18);background:#111827;box-shadow:0 22px 56px rgba(0,0,0,.32)}[data-viewer-theme='system'] .data-header,[data-viewer-theme='system'] .font-preview,[data-viewer-theme='system'] .asset-image,[data-viewer-theme='system'] .data-table-wrap{border-color:rgba(148,163,184,.18)}[data-viewer-theme='system'] .data-header h2,[data-viewer-theme='system'] .data-summary strong,[data-viewer-theme='system'] .data-table{color:#f8fafc}[data-viewer-theme='system'] .data-summary,[data-viewer-theme='system'] .data-table th,[data-viewer-theme='system'] .data-table td{border-color:rgba(148,163,184,.18)}[data-viewer-theme='system'] .data-summary div,[data-viewer-theme='system'] .data-table th{background:#151f2b}[data-viewer-theme='system'] .data-summary span,[data-viewer-theme='system'] .data-table th{color:#94a3b8}[data-viewer-theme='system'] .asset-image{background:#151f2b}}
`;

const fontMimeMap: Record<string, string> = {
  otf: 'font/otf',
  ttf: 'font/ttf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

type DataTranslator = ReturnType<typeof createFileViewerTranslator>;

const createStyle = (documentRef: Document) => {
  const style = documentRef.createElement('style');
  style.textContent = dataStyle;
  return style;
};

const createElement = <K extends keyof HTMLElementTagNameMap>(
  documentRef: Document,
  tagName: K,
  className?: string,
  text?: string
) => {
  const element = documentRef.createElement(tagName);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
};

const clipText = (text: string, limit: number) => text.length <= limit
  ? text
  : text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';

// Stop at the display budget, before expanding long arrays or repeated schema values.
const formatCell = (value: unknown) => {
  if (value instanceof Uint8Array) return '[bytes:' + value.byteLength + ']';
  if (value == null || typeof value !== 'object') return clipText(String(value ?? ''), 4096);
  const limit = 180;
  let text = '';
  function visit(item: unknown): void {
    if (item instanceof Uint8Array) item = '[bytes:' + item.byteLength + ']';
    if (typeof item === 'bigint') item = item.toString();
    if (!item || typeof item !== 'object' || item instanceof Date) {
      text += JSON.stringify(typeof item === 'string' ? clipText(item, limit) : item) ?? 'null';
      return;
    }
    if (Array.isArray(item)) {
      text += '[';
      for (let i = 0; i < item.length && text.length < limit; i++) {
        if (i) text += ',';
        visit(item[i]);
      }
      text += ']';
      return;
    }
    text += '{';
    let first = true;
    for (const key in item) {
      if (text.length >= limit) break;
      if (!Object.prototype.hasOwnProperty.call(item, key)) continue;
      if (!first) text += ',';
      first = false;
      text += JSON.stringify(clipText(key, limit)) + ':';
      if (text.length < limit) visit((item as Record<string, unknown>)[key]);
    }
    text += '}';
  }
  visit(value);
  return clipText(text, limit);
};

const previewRowLimit = 30;
const previewColumnLimit = 24;

const extractReadableText = (buffer: ArrayBuffer, max = 8000) => {
  const bytes = new Uint8Array(buffer);
  const ascii = Array.from(bytes.slice(0, Math.min(bytes.length, max)))
    .map(byte => (byte >= 32 && byte <= 126) || byte === 10 || byte === 13 || byte === 9
      ? String.fromCharCode(byte)
      : ' ')
    .join('')
    .replace(/[ \t]{3,}/g, ' ');
  return ascii.trim().slice(0, max);
};

const readMagic = (buffer: ArrayBuffer, length = 12) => {
  return String.fromCharCode(...new Uint8Array(buffer.slice(0, length)));
};

const getWindowSqlWasmOverride = (documentRef: Document) => {
  return documentRef.defaultView?.__FLYFISH_DATA_SQL_WASM_URL__ ||
    (typeof window !== 'undefined' ? window.__FLYFISH_DATA_SQL_WASM_URL__ : undefined);
};

const renderFont = async (
  documentRef: Document,
  buffer: ArrayBuffer,
  type: string,
  t: DataTranslator
): Promise<DataPreview> => {
  const family = `FlyfishPreviewFont-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const ownerWindow = documentRef.defaultView || (typeof window !== 'undefined' ? window : undefined);
  const FontFaceConstructor = ownerWindow?.FontFace || (typeof FontFace !== 'undefined' ? FontFace : undefined);
  if (!FontFaceConstructor) {
    throw t.error('data.error.fontFaceUnsupported');
  }

  const face = new FontFaceConstructor(family, buffer);
  await face.load();
  documentRef.fonts?.add(face);
  return {
    title: () => t('data.title.font'),
    fontFamily: family,
    summary: [
      { label: () => t('data.label.format'), value: type.toUpperCase() },
      { label: () => t('data.label.size'), value: () => t.formatBytes(buffer.byteLength) },
      { label: () => t('data.label.rendering'), value: 'Browser FontFace API' },
    ],
  };
};

const renderSqlite = async (
  documentRef: Document,
  buffer: ArrayBuffer,
  context: FileRenderContext | undefined,
  t: DataTranslator
): Promise<DataPreview> => {
  const initSqlJs = await loadSqlite();
  const sqlWasmUrl = resolveFileViewerDataSqlWasmUrl(context?.options?.data, [
    getWindowSqlWasmOverride(documentRef),
  ], resolveFileViewerRuntimeAssetBaseUrl(documentRef));
  const SQL = await initSqlJs({ locateFile: () => sqlWasmUrl });
  const db = new SQL.Database(new Uint8Array(buffer));
  try {
    const tableResult = db.exec("select name, type from sqlite_master where type in ('table','view') and name not like 'sqlite_%' order by type, name");
    const tables = tableResult[0]?.values || [];
    const firstTable = String(tables[0]?.[0] || '');
    const rows = firstTable
      ? db.exec(`select * from "${firstTable.replace(/"/g, '""')}" limit ${previewRowLimit}`)[0]
      : null;
    return {
      title: () => t('data.title.sqlite'),
      summary: [
        { label: () => t('data.label.objects'), value: String(tables.length) },
        { label: () => t('data.label.sampleTable'), value: firstTable || '-' },
        { label: () => t('data.label.rendering'), value: 'sql.js WASM' },
      ],
      rows: rows
        ? (rows.values as unknown[][]).map(values => Object.fromEntries(
          rows.columns.slice(0, previewColumnLimit).map((column: string, index: number) => [column, values[index]])
        ))
        : (tables as unknown[][]).slice(0, previewRowLimit).map(value => ({ name: value[0], type: value[1] })),
    };
  } finally {
    db.close();
  }
};

const renderParquet = async (buffer: ArrayBuffer, t: DataTranslator): Promise<DataPreview> => {
  const { parquetMetadataAsync, parquetReadObjects } = await loadParquet();
  const file = {
    byteLength: buffer.byteLength,
    slice: (start: number, end?: number) => buffer.slice(start, end),
  };
  const metadata = await parquetMetadataAsync(file);
  const rows = await parquetReadObjects({ file, rowFormat: 'object', rowEnd: previewRowLimit });
  return {
    title: () => t('data.title.parquet'),
    summary: [
      { label: () => t('data.label.rows'), value: metadata.num_rows?.toString?.() || '-' },
      { label: () => t('data.label.columns'), value: String(metadata.schema?.filter(item => item.name).length || 0) },
      { label: () => t('data.label.rendering'), value: 'hyparquet' },
    ],
    rows,
  };
};

const renderAvro = async (buffer: ArrayBuffer, t: DataTranslator): Promise<DataPreview> => {
  const { readAvroPreview } = await loadAvro();
  const { rows, schema } = readAvroPreview(new Uint8Array(buffer), previewRowLimit);
  return {
    title: () => t('data.title.avro'),
    summary: [
      { label: () => t('data.label.sampleRows'), value: String(rows.length) },
      { label: 'Schema', value: () => schema ? t('data.value.schemaRead') : t('data.value.schemaUnread') },
      { label: () => t('data.label.rendering'), value: 'Avro OCF' },
    ],
    rows,
    text: schema.slice(0, 6000),
  };
};

const renderWasm = async (buffer: ArrayBuffer, t: DataTranslator): Promise<DataPreview> => {
  const module = await WebAssembly.compile(buffer.slice(0));
  const imports = WebAssembly.Module.imports(module);
  const exports = WebAssembly.Module.exports(module);
  return {
    title: () => t('data.title.wasm'),
    summary: [
      { label: () => t('data.label.imports'), value: String(imports.length) },
      { label: () => t('data.label.exports'), value: String(exports.length) },
      { label: () => t('data.label.rendering'), value: 'WebAssembly.Module' },
    ],
    rows: [
      ...imports.slice(0, previewRowLimit).map(item => ({ kind: 'import', module: item.module, name: item.name, type: item.kind })),
      ...exports.slice(0, Math.max(0, previewRowLimit - imports.length)).map(item => ({ kind: 'export', module: '-', name: item.name, type: item.kind })),
    ],
  };
};

const renderPostScriptLike = async (buffer: ArrayBuffer, type: string, t: DataTranslator): Promise<DataPreview> => ({
  title: () => type === 'eps' ? t('data.title.eps') : t('data.title.ai'),
  summary: [
    { label: () => t('data.label.magic'), value: readMagic(buffer).replace(/\s/g, ' ') },
    { label: () => t('data.label.size'), value: () => t.formatBytes(buffer.byteLength) },
    { label: () => t('data.label.note'), value: () => type === 'ai' ? t('data.note.aiSummary') : t('data.note.postscriptSummary') },
  ],
  text: extractReadableText(buffer),
});

const renderWebArchive = async (buffer: ArrayBuffer, t: DataTranslator): Promise<DataPreview> => ({
  title: () => t('data.title.webarchive'),
  summary: [
    { label: () => t('data.label.container'), value: readMagic(buffer).startsWith('bplist') ? 'Binary plist' : 'WebArchive' },
    { label: () => t('data.label.size'), value: () => t.formatBytes(buffer.byteLength) },
    { label: () => t('data.label.note'), value: () => t('data.note.webarchive') },
  ],
  text: extractReadableText(buffer),
});

const buildPreview = async (
  documentRef: Document,
  buffer: ArrayBuffer,
  type: string,
  context: FileRenderContext | undefined,
  t: DataTranslator
): Promise<DataPreview> => {
  if (type in fontMimeMap) {
    return renderFont(documentRef, buffer, type, t);
  }
  if (type === 'sqlite') {
    return renderSqlite(documentRef, buffer, context, t);
  }
  if (type === 'parquet') {
    return renderParquet(buffer, t);
  }
  if (type === 'avro') {
    return renderAvro(buffer, t);
  }
  if (type === 'wasm') {
    return renderWasm(buffer, t);
  }
  if (type === 'ai' || type === 'eps') {
    return renderPostScriptLike(buffer, type, t);
  }
  if (type === 'webarchive') {
    return renderWebArchive(buffer, t);
  }
  return {
    title: () => t('data.title.summary'),
    summary: [
      { label: () => t('data.label.format'), value: type.toUpperCase() },
      { label: () => t('data.label.size'), value: () => t.formatBytes(buffer.byteLength) },
    ],
    text: extractReadableText(buffer),
  };
};

const appendSummary = (
  documentRef: Document,
  parent: HTMLElement,
  summary: DataPreview['summary'],
  t: DataTranslator
) => {
  const createElement = t.element;
  const summaryRoot = createElement(documentRef, 'div', 'data-summary');
  summary.forEach(item => {
    const cell = createElement(documentRef, 'div');
    cell.append(
      createElement(documentRef, 'span', undefined, item.label),
      createElement(documentRef, 'strong', undefined, item.value)
    );
    summaryRoot.appendChild(cell);
  });
  parent.appendChild(summaryRoot);
};

const appendRows = (
  documentRef: Document,
  parent: HTMLElement,
  rows: Array<Record<string, unknown>> | undefined
) => {
  if (!rows?.length) {
    return;
  }

  // Avro maps and unions need not have the same fields in every record.
  const sample = rows.slice(0, previewRowLimit);
  const keys = new Set<string>();
  for (const row of sample) {
    for (const key of Object.keys(row)) {
      keys.add(key);
      if (keys.size === previewColumnLimit) break;
    }
    if (keys.size === previewColumnLimit) break;
  }
  const wrap = createElement(documentRef, 'div', 'data-table-wrap');
  const table = createElement(documentRef, 'table', 'data-table');
  const thead = createElement(documentRef, 'thead');
  const headRow = createElement(documentRef, 'tr');
  keys.forEach(key => {
    headRow.appendChild(createElement(documentRef, 'th', undefined, clipText(key, 180)));
  });
  thead.appendChild(headRow);

  const tbody = createElement(documentRef, 'tbody');
  sample.forEach(row => {
    const tr = createElement(documentRef, 'tr');
    keys.forEach(key => {
      const text = Object.prototype.hasOwnProperty.call(row, key) ? formatCell(row[key]) : '';
      tr.appendChild(createElement(documentRef, 'td', undefined, text));
    });
    tbody.appendChild(tr);
  });
  table.append(thead, tbody);
  wrap.appendChild(table);
  parent.appendChild(wrap);
};

const renderPreviewDom = (
  documentRef: Document,
  preview: DataPreview,
  type: string,
  t: DataTranslator
) => {
  const createElement = t.element;
  const root = createElement(documentRef, 'div', 'data-viewer');
  const card = createElement(documentRef, 'section', 'data-card');
  const header = createElement(documentRef, 'header', 'data-header');
  header.append(
    createElement(documentRef, 'span', undefined, type.toUpperCase()),
    createElement(documentRef, 'h2', undefined, preview.title)
  );
  card.appendChild(header);
  appendSummary(documentRef, card, preview.summary, t);

  if (preview.fontFamily) {
    const fontPreview = t.text(createElement(documentRef, 'div', 'font-preview'), 'data.font.sample');
    fontPreview.style.fontFamily = preview.fontFamily;
    card.appendChild(fontPreview);
  }

  if (preview.image) {
    const imageWrap = createElement(documentRef, 'div', 'asset-image');
    const image = createElement(documentRef, 'img') as HTMLImageElement;
    image.src = preview.image;
    t.attr(image, 'alt', 'data.image.alt');
    imageWrap.appendChild(image);
    card.appendChild(imageWrap);
  }

  if (preview.text) {
    card.appendChild(createElement(documentRef, 'pre', 'asset-text', preview.text));
  }

  appendRows(documentRef, card, preview.rows);
  root.appendChild(card);
  return root;
};

export default async function renderDataAsset(
  buffer: ArrayBuffer,
  target: HTMLDivElement,
  type = 'bin',
  context?: FileRenderContext
): Promise<FileViewerRenderedInstance> {
  const documentRef = target.ownerDocument || document;
  const normalizedType = type.toLowerCase();
  const t = createFileViewerTranslator(context?.i18n || context?.options);

  if (normalizedType === 'ai' && readMagic(buffer, 5) === '%PDF-' && context?.renderNestedBuffer) {
    const rendered = await context.renderNestedBuffer(buffer, 'pdf', target, context);
    if (rendered) {
      return rendered;
    }
  }

  if (normalizedType === 'psd') {
    const { default: renderPsdAsset } = await import('./psd.js');
    return renderPsdAsset(buffer, target, context);
  }

  const preview = await buildPreview(documentRef, buffer, normalizedType, context, t);
  const root = renderPreviewDom(documentRef, preview, normalizedType, t);
  target.replaceChildren(createStyle(documentRef), root);

  return {
    $el: root,
    unmount() {
      target.replaceChildren();
    },
  };
}
