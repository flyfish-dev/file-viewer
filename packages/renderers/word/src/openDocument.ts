import JSZip from 'jszip';
import { mountDocumentFlow, type FlowBlock } from './documentFlow.js';
import { readOdtFlowStyles } from './odtFlowStyles.js';
import { prepareRtfLayout, rtfFlowBlocks } from './rtfLayout.js';
import {
  createFileViewerTranslator,
  type FileRenderContext,
  type FileViewerRenderedInstance,
} from '@file-viewer/core';
import { getFileViewerRtfLoader } from './optionalCapabilities.js';
import {
  createFileViewerRtfHyperlinkContainer,
  sanitizeFileViewerRtfElement,
} from './sanitizeRtf.js';

type OpenDocumentTranslator = ReturnType<typeof createFileViewerTranslator>;

const openDocumentStyle = `
.odf-viewer{min-height:100%;padding:28px;overflow:auto;background:var(--file-viewer-render-surface-background,#dfe5eb);box-sizing:border-box}
.odf-shell{width:min(100%,980px);margin:0 auto}
.odf-page{min-height:360px;margin:0 auto 18px;padding:0;border-radius:4px;background:#fff;box-shadow:0 16px 38px rgba(15,23,42,.12);color:#1f2937;box-sizing:border-box}
.odf-page p{margin:0 0 12px;font-size:15px;line-height:1.85;white-space:pre-wrap}
.flyfish-rtf-viewer{min-height:100%;padding:28px;overflow:auto;background:var(--file-viewer-render-surface-background,#dfe5eb);color:#1f2937;box-sizing:border-box}
.flyfish-rtf-paper{width:min(100%,900px);min-height:980px;margin:0 auto;padding:0;background:#fff;box-shadow:0 16px 38px rgba(15,23,42,.12);line-height:1.75;box-sizing:border-box}.flyfish-rtf-paper p{margin:0 0 12px}
[data-viewer-theme='dark'] .odf-viewer,[data-viewer-theme='dark'] .flyfish-rtf-viewer{color-scheme:dark;background:var(--file-viewer-render-surface-background,#0d1117);color:#e6edf3}
[data-viewer-theme='dark'] .odf-page,[data-viewer-theme='dark'] .flyfish-rtf-paper{border:1px solid rgba(139,148,158,.24);background:#161b22;color:#e6edf3;box-shadow:0 18px 44px rgba(0,0,0,.34)}
@media (prefers-color-scheme:dark){[data-viewer-theme='system'] .odf-viewer,[data-viewer-theme='system'] .flyfish-rtf-viewer{color-scheme:dark;background:var(--file-viewer-render-surface-background,#0d1117);color:#e6edf3}[data-viewer-theme='system'] .odf-page,[data-viewer-theme='system'] .flyfish-rtf-paper{border:1px solid rgba(139,148,158,.24);background:#161b22;color:#e6edf3;box-shadow:0 18px 44px rgba(0,0,0,.34)}}
.fv-document-flow{box-sizing:border-box;display:flow-root;overflow-wrap:anywhere}.fv-document-flow>:last-child{margin-bottom:0}.flyfish-rtf-paper{margin-bottom:18px}
@media (max-width:720px){.odf-viewer,.flyfish-rtf-viewer{padding:14px}}
`;

const createStyle = (documentRef: Document = document) => {
  const style = documentRef.createElement('style');
  style.textContent = openDocumentStyle;
  return style;
};

const ODF_OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
const ODF_TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';

function isOdtBlock(node: Node): boolean {
  return node.nodeType === node.ELEMENT_NODE &&
    (node as Element).namespaceURI === ODF_TEXT &&
    ((node as Element).localName === 'p' || (node as Element).localName === 'h');
}

/** Keep the text of consecutive embedded paragraphs separate without duplicating them. */
function readOdtBlockText(block: Element): Array<string | null> {
  const blocks: Array<string | null> = [];
  let fragments: string[] = [];
  const flush = () => {
    const value = fragments.join('').replace(/\s+/g, ' ').trim();
    if (value) blocks.push(value);
    fragments = [];
  };

  // A null entry records the end of an embedded paragraph. Only split when
  // the next embedded paragraph begins without intervening inline text.
  const pending: Array<Node | null> = [block];
  let afterEmbeddedBlock = false;
  while (pending.length) {
    const node = pending.pop();
    if (!node) {
      afterEmbeddedBlock = true;
      continue;
    }
    if (node.nodeType === node.TEXT_NODE || node.nodeType === node.CDATA_SECTION_NODE) {
      const text = node.nodeValue || '';
      fragments.push(text);
      if (/\S/.test(text)) afterEmbeddedBlock = false;
      continue;
    }
    if (node.nodeType === 1 && (node as Element).namespaceURI === ODF_TEXT &&
        (node as Element).localName === 'soft-page-break') {
      flush();
      blocks.push(null);
      afterEmbeddedBlock = false;
      continue;
    }
    if (node !== block && isOdtBlock(node)) {
      if (afterEmbeddedBlock) flush();
      afterEmbeddedBlock = false;
      pending.push(null);
    }
    for (let child = node.lastChild; child; child = child.previousSibling) {
      pending.push(child);
    }
  }
  flush();
  return blocks;
}

/** Flatten the text body in source order; namespace prefixes are producer-defined. */
function readOdtBlocks(doc: Document, styles: ReturnType<typeof readOdtFlowStyles>, owner: Document): FlowBlock[] {
  const body = Array.from(doc.documentElement.children)
    .find(el => el.namespaceURI === ODF_OFFICE && el.localName === 'body');
  const text = body && Array.from(body.children)
    .find(el => el.namespaceURI === ODF_OFFICE && el.localName === 'text');
  const blocks: FlowBlock[] = [];
  if (!text) return blocks;

  // Iterate instead of recursing through arbitrary list, section and table nesting.
  const pending = [text];
  let before = false;
  while (pending.length) {
    const el = pending.pop()!;
    if (el.namespaceURI === ODF_TEXT && el.localName === 'soft-page-break') {
      before = true;
      continue;
    }
    if (isOdtBlock(el)) {
      // The outer block owns its inline descendants; do not emit them again.
      const attr = el.getAttributeNS(ODF_TEXT, 'style-name') ?? '';
      const style = styles.resolve(attr);
      const contents = readOdtBlockText(el);
      for (const [index,value] of (contents.length ? contents : ['']).entries()) {
        if (value === null) { before = true; continue; }
        const element = owner.createElement('p');
        element.dataset.fvFlowParagraph = '';
        element.textContent = value;
        if (!value) element.append(owner.createElement('br'));
        if (style.top != null) element.style.marginTop = style.top + 'px';
        if (style.bottom != null) element.style.marginBottom = style.bottom + 'px';
        if (style.fontSize != null) element.style.fontSize = style.fontSize + 'px';
        if (style.fontFamily) element.style.fontFamily = style.fontFamily;
        if (style.lineHeight || style.fontSize || style.fontFamily)
          element.style.lineHeight = style.lineHeight ?? 'normal';
        blocks.push({ element, before: before || (index === 0 && style.before),
          after: index === Math.max(0,contents.length - 1) && style.after });
        before = false;
      }
      continue;
    }
    for (let child = el.lastElementChild; child; child = child.previousElementSibling) {
      pending.push(child);
    }
  }
  return blocks;
}

const parseOdf = async (
  zip: JSZip,
  t: OpenDocumentTranslator,
  owner: Document
) => {
  const content = await zip.file('content.xml')?.async('text');
  if (!content) {
    throw t.error('word.error.missingOdfContent');
  }
  const doc = new DOMParser().parseFromString(content, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw t.error('word.error.odfXmlParseFailed');
  }
  const styleXml = await zip.file('styles.xml')?.async('text');
  const styleDoc = styleXml ? new DOMParser().parseFromString(styleXml, 'application/xml') : undefined;
  const styles = readOdtFlowStyles(doc, styleDoc);
  return { blocks: readOdtBlocks(doc, styles, owner), paper: styles.paper };
};

const resolveRtfJs = async () => {
  const loadRtf = getFileViewerRtfLoader();
  if (!loadRtf) {
    throw new Error('RTF support is opt-in. Run `npx file-viewer-cli add rtf --write`, then `npx file-viewer-cli install --yes`.');
  }
  const rtfModule = await loadRtf();
  return rtfModule.RTFJS || rtfModule.default || rtfModule;
};

const renderRtf = async (
  buffer: ArrayBuffer,
  target: HTMLDivElement,
  context?: FileRenderContext
): Promise<FileViewerRenderedInstance> => {
  const RTFJS = await resolveRtfJs();
  const documentRef = target.ownerDocument || document;
  const externalLinkPolicy = context?.options?.docx?.externalLinkPolicy ?? 'block';
  const externalResourcePolicy = context?.options?.docx?.externalResourcePolicy ?? 'block';
  RTFJS.loggingEnabled?.(false);
  const layout = prepareRtfLayout(buffer, () => {
    const bytes = new Uint8Array(16);
    (documentRef.defaultView?.crypto ?? globalThis.crypto).getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2,'0')).join('');
  });
  const doc = new RTFJS.Document(layout.buffer, {
    onHyperlink: (create: () => HTMLElement, hyperlink: { url: () => string }) =>
      createFileViewerRtfHyperlinkContainer(documentRef, create, hyperlink, externalLinkPolicy),
  });
  const elements = await doc.render();

  const stage = documentRef.createElement('div');
  stage.className = 'flyfish-rtf-viewer';
  const blocks: FlowBlock[] = [];
  for (const raw of elements as HTMLElement[]) {
    const safe = sanitizeFileViewerRtfElement(documentRef, raw, { externalLinkPolicy, externalResourcePolicy });
    for (const child of Array.from(safe.childNodes)) {
      if (child.nodeType === 3 && !child.textContent?.trim()) continue;
      const element = child.nodeType === 1 ? child as HTMLElement : documentRef.createElement('p');
      if (child !== element) element.append(child);
      if ((element.localName === 'div' || element.localName === 'p') &&
          !element.querySelector('table,svg,img')) element.dataset.fvFlowParagraph = '';
      const pieces = rtfFlowBlocks(element, layout.marker);
      if (element.style.breakBefore === 'page') pieces[0].before = true;
      if (element.style.breakAfter === 'page') pieces[pieces.length - 1].after = true;
      for (const piece of pieces) blocks.push(piece);
    }
  }
  target.replaceChildren(createStyle(documentRef), stage);
  const stop = mountDocumentFlow(stage, target, 'flyfish-rtf-paper', blocks, layout.paper);
  context?.registerThumbnailAdapter?.({ getTarget: () => stage.querySelector('.flyfish-rtf-paper') || stage });

  return {
    $el: target,
    unmount() {
      stop();
      context?.registerThumbnailAdapter?.(null);
      target.replaceChildren();
    },
  };
};

export default async function renderOpenDocument(
  buffer: ArrayBuffer,
  target: HTMLDivElement,
  type?: string,
  context?: FileRenderContext
): Promise<FileViewerRenderedInstance> {
  const t = createFileViewerTranslator(context?.i18n || context?.options);
  const normalizedType = (type || 'odt').toLowerCase();
  if (normalizedType === 'rtf') {
    return renderRtf(buffer, target, context);
  }
  const zip = await JSZip.loadAsync(buffer);
  if (normalizedType === 'odp') {
    const { renderOdp } = await import('./odp.js');
    const instance = await renderOdp(zip, target, context);
    target.prepend(createStyle(target.ownerDocument));
    return instance;
  }
  const owner = target.ownerDocument;
  const { blocks,paper } = await parseOdf(zip, t, owner);
  const stage = owner.createElement('div');
  stage.className = 'odf-viewer';
  const shell = owner.createElement('section');
  shell.className = 'odf-shell';
  stage.appendChild(shell);
  target.replaceChildren(createStyle(owner), stage);
  const stop = mountDocumentFlow(shell, target, 'odf-page', blocks, paper);
  context?.registerThumbnailAdapter?.({
    getTarget: () => target.querySelector('.odf-page') || target
  });

  return {
    $el: target,
    unmount() {
      stop();
      context?.registerThumbnailAdapter?.(null);
      target.replaceChildren();
    },
  };
}
