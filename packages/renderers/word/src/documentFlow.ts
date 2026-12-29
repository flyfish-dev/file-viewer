import { paginateDoc } from './wordDocPagination.js';

export interface FlowBlock {
  element: HTMLElement;
  before?: boolean;
  after?: boolean;
}

export interface Paper {
  width: number;
  height: number;
  margins: [number, number, number, number];
}

/** Lay out the actual, already-safe DOM. The outer sections are the page anchors used by core. */
export function mountDocumentFlow(
  shell: HTMLElement,
  renderHost: HTMLElement,
  pageClass: string,
  blocks: readonly FlowBlock[],
  paper: Paper,
) {
  const doc = shell.ownerDocument;
  const view = doc.defaultView;
  let alive = true;
  let frame = 0;
  let forced = false;
  let width = -1;
  let rendered = false;
  const loadedImages = new Set<string>();

  function makeSheet() {
    const page = doc.createElement('article');
    page.className = pageClass;
    page.dataset.msdocPageHeight = String(paper.height);
    page.style.width = `min(100%, ${paper.width}px)`;
    page.style.minHeight = paper.height + 'px';
    // Measure typography in the inner block. CSS clamps side margins on narrow screens.
    const body = doc.createElement('div');
    body.className = 'fv-document-flow';
    const [top, right, bottom, left] = paper.margins;
    body.style.padding = `${top}px min(${right}px, 18%) ${bottom}px min(${left}px, 18%)`;
    page.appendChild(body);
    return page;
  }

  // Keep a reader on the same source block when fonts or a narrower viewport
  // reflow the page. An outer scrollport is only used when it is the immediate
  // viewer mount; never scroll the embedding document/window itself.
  function scrollAnchor() {
    if (!rendered || !view) return;
    const boundary = renderHost.parentElement;
    for (let el: HTMLElement | null = shell; el && el !== doc.body; el = el.parentElement) {
      if (
        el.scrollTop > 0 &&
        el.scrollHeight > el.clientHeight + 1 &&
        /^(auto|scroll|overlay)$/.test(view.getComputedStyle(el).overflowY)
      ) {
        const top = el.getBoundingClientRect().top + el.clientTop;
        const children = Array.from(shell.querySelectorAll<HTMLElement>('[data-fv-flow-block]'));
        const found = children.find((block) => block.getBoundingClientRect().bottom > top);
        if (!found) return;
        const key = found.dataset.fvFlowBlock!;
        const group = children.filter((block) => block.dataset.fvFlowBlock === key);
        const total = group.reduce((sum, block) => sum + block.getBoundingClientRect().height, 0);
        let passed = Math.max(0, top - found.getBoundingClientRect().top);
        for (const block of group) {
          if (block === found) break;
          passed += block.getBoundingClientRect().height;
        }
        return { el, key, ratio: total > 0 ? Math.min(1, passed / total) : 0 };
      }
      if (el === boundary) break;
    }
  }

  function show(force = false) {
    if (!alive) return;
    const available = shell.clientWidth;
    if (!force && width === available && rendered) return;
    const anchor = scrollAnchor();
    width = available;

    // The probe is not a direct child page anchor: a hidden tab has readable
    // content but must not announce a made-up page count before first layout.
    const probe = doc.createElement('div');
    probe.className = 'fv-document-probe';
    let page = makeSheet();
    probe.appendChild(page);
    let after = false;
    for (const [index, block] of blocks.entries()) {
      if ((after || block.before) && page.firstElementChild!.childNodes.length) {
        probe.appendChild((page = makeSheet()));
      }
      const el = block.element.cloneNode(true) as HTMLElement;
      el.dataset.fvFlowBlock = String(index);
      page.firstElementChild!.append(el);
      after = Boolean(block.after);
    }
    shell.replaceChildren(probe);
    if (!available || !page.getClientRects().length) {
      rendered = false;
      return;
    }
    const pages = paginateDoc(Array.from(probe.children) as HTMLElement[], {
      paragraph: '[data-fv-flow-paragraph]',
      table: 'table',
    });
    const finished = doc.createDocumentFragment();
    for (const [index, sheet] of pages.entries()) {
      sheet.dataset.pageNumber = String(index + 1);
      finished.append(sheet);
    }
    shell.replaceChildren(finished);
    rendered = true;
    if (anchor) {
      const parts = Array.from(
        shell.querySelectorAll<HTMLElement>('[data-fv-flow-block="' + anchor.key + '"]'),
      ).map((block) => block.getBoundingClientRect());
      const total = parts.reduce((sum, rect) => sum + rect.height, 0);
      let offset = total * anchor.ratio;
      for (const rect of parts) {
        if (offset <= rect.height) {
          const top = anchor.el.getBoundingClientRect().top + anchor.el.clientTop;
          anchor.el.scrollTop += rect.top + offset - top;
          break;
        }
        offset -= rect.height;
      }
    }
  }

  function schedule(force = false) {
    if (
      !view?.requestAnimationFrame ||
      !alive ||
      (!force && shell.clientWidth === width && rendered)
    )
      return;
    forced ||= force;
    if (frame) return;
    frame = view.requestAnimationFrame(() => {
      frame = 0;
      const currentForce = forced;
      forced = false;
      show(currentForce);
    });
  }

  function loaded(event: Event) {
    const img = event.target as HTMLImageElement | null;
    if (img?.localName !== 'img') return;
    // Cloning an already-loaded, sanitized image can fire load again. An intrinsic
    // size is a reason to measure the page once, not to start a rendering loop.
    const signature = `${img.currentSrc}|${img.naturalWidth}x${img.naturalHeight}`;
    if (!img.naturalWidth || loadedImages.has(signature)) return;
    loadedImages.add(signature);
    schedule(true);
  }

  const fonts = () => schedule(true);
  const observer = view?.ResizeObserver ? new view.ResizeObserver(() => schedule()) : undefined;
  const cleanup = () => {
    alive = false;
    observer?.disconnect();
    if (frame) view?.cancelAnimationFrame?.(frame);
    shell.removeEventListener('load', loaded, true);
    doc.fonts?.removeEventListener?.('loadingdone', fonts);
  };
  try {
    shell.addEventListener('load', loaded, true);
    doc.fonts?.addEventListener?.('loadingdone', fonts);
    observer?.observe(shell);
    show(true);
  } catch (error) {
    // The caller cannot dispose a mount that never returned. Release every
    // registration here, then let the original layout exception reach the host.
    cleanup();
    throw error;
  }
  return cleanup;
}
