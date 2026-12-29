import type { FileViewerViewState } from '../../contracts/types';

/** Rendered document units, not a guessed count derived from file size or scroll height. */
export interface RenderedPageSource {
  kind: 'page' | 'slide';
  selector: string;
  /** Stable page container when a renderer moves its slides into a presentation overlay. */
  root?: HTMLElement;
  /** Presentations can move independently of the scroll position. */
  current?: () => number | undefined;
  select?: (page: number) => boolean;
}

export function renderedPageSource(extension: string): RenderedPageSource | undefined {
  switch (extension.toLowerCase().replace(/^\./, '')) {
    case 'doc':
    case 'docx': return { kind: 'page', selector: '.docx-page-frame,.docx-flow-frame,.docx-canvas-sheet' };
    case 'odt': return { kind: 'page', selector: '.odf-shell > .odf-page' };
    case 'odp': return { kind: 'slide', selector: '.odf-shell > .odp-slide' };
    case 'rtf': return { kind: 'page', selector: '.flyfish-rtf-viewer > .flyfish-rtf-paper' };
    case 'ppt': return { kind: 'slide', selector: '.ppt-binary-page' };
    case 'pptx': return { kind: 'slide', selector: '.flyfish-pptx-content > .flyfish-pptx-slide-slot,.flyfish-pptx-content > .slide' };
    default: return undefined;
  }
}

export function createRenderedPageNavigation(
  host: HTMLElement, source: RenderedPageSource, scroller: () => HTMLElement,
  onStructureChange: () => void,
) {
  const root = source.root ?? host;
  let pages: HTMLElement[] | undefined;
  let titles: readonly string[] = [];
  let explicitlySelected: { page: number; top: number } | undefined;
  let destroyed = false;
  const nodes = () => {
    if (!pages) {
      pages = Array.from(root.querySelectorAll<HTMLElement>(source.selector));
      titles = Object.freeze(pages.map((node, i) => node.dataset.pageTitle?.trim() || String(i + 1)));
    }
    return pages;
  };
  // A display:none ancestor can leave every page shell in the DOM while all
  // bounding rectangles are zero. Those shells do not yet define a scroll page.
  // Renderer-controlled slide shows, on the other hand, can report a real active
  // slide even while their original scrollport is hidden.
  const hasGeometry = (list: HTMLElement[], scroll: HTMLElement) => {
    if (!list.length || scroll.clientHeight <= 0 || scroll.clientWidth <= 0) return false;
    const first = list[0].getBoundingClientRect();
    return first.height > 0 && first.width > 0;
  };
  const isReady = () => {
    const list = nodes();
    return list.length > 0 && (!!source.current?.() || hasGeometry(list, scroller()));
  };

  let lastLayoutReady = isReady();
  const view = host.ownerDocument.defaultView;
  const ResizeObserverCtor = view?.ResizeObserver;
  // Observe only stable layout boundaries and the first real page, not every
  // slide or lazy canvas. Notify just on a readiness transition.
  const resizeTargets = new Set<HTMLElement>();
  let cancelResizeFrame: (() => void) | undefined;
  const resizeObserver = ResizeObserverCtor && new ResizeObserverCtor(() => {
    if (destroyed || cancelResizeFrame || !view) return;
    // A presentation can switch back to a scrollport above the observed page
    // shells. Observing that shallower ancestor during ResizeObserver delivery
    // defers its notification and causes a native loop error. Host change
    // listeners can also affect layout. Reconcile both outside delivery.
    const refresh = () => {
      cancelResizeFrame = undefined;
      if (destroyed) return;
      const ready = isReady();
      syncResizeTargets();
      if (ready === lastLayoutReady) return;
      lastLayoutReady = ready;
      if (!ready) explicitlySelected = undefined;
      onStructureChange();
    };
    if (view.requestAnimationFrame) {
      const frame = view.requestAnimationFrame(refresh);
      cancelResizeFrame = () => view.cancelAnimationFrame(frame);
    } else {
      const timer = view.setTimeout(refresh, 0);
      cancelResizeFrame = () => view.clearTimeout(timer);
    }
  });
  function syncResizeTargets() {
    if (!resizeObserver) return;
    const next = new Set([host, root, scroller(), nodes()[0]].filter(Boolean));
    for (const target of resizeTargets) {
      if (!next.has(target)) {
        resizeObserver.unobserve(target);
        resizeTargets.delete(target);
      }
    }
    for (const target of next) {
      if (!resizeTargets.has(target)) {
        resizeObserver.observe(target);
        resizeTargets.add(target);
      }
    }
  }
  syncResizeTargets();

  const touchesPages = (node: Node) => node.nodeType === 1 &&
    ((node as Element).matches(source.selector) || Boolean((node as Element).querySelector(source.selector)));
  const Observer = host.ownerDocument.defaultView?.MutationObserver;
  const observer = Observer && new Observer(records => {
    if (destroyed) return;
    // Lazy slide canvases can change frequently; only invalidate when the actual page shells change.
    if (!records.some(record => [...Array.from(record.addedNodes), ...Array.from(record.removedNodes)].some(touchesPages))) return;
    pages = undefined;
    explicitlySelected = undefined;
    lastLayoutReady = isReady();
    syncResizeTargets();
    onStructureChange();
  });
  observer?.observe(root, { childList: true, subtree: true });
  return {
    state(): Pick<FileViewerViewState, 'page' | 'pageCount' | 'pageKind' | 'pageReady' | 'pageTitles'> {
      const list = nodes();
      if (!list.length) return { pageKind: source.kind, pageReady: false };
      const scroll = scroller();
      let page = source.current?.();
      if (!page && !hasGeometry(list, scroll)) {
        explicitlySelected = undefined;
        return { pageKind: source.kind, pageReady: false };
      }
      if (!page && explicitlySelected?.top === scroll.scrollTop) page = explicitlySelected.page;
      if (!page) {
        explicitlySelected = undefined;
        const y = scroll.getBoundingClientRect().top + Math.min(80, scroll.clientHeight / 4);
        let low = 0, high = list.length;
        while (low + 1 < high) {
          const mid = (low + high) >>> 1;
          if (list[mid].getBoundingClientRect().top <= y) low = mid;
          else high = mid;
        }
        const atEnd = scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1;
        page = atEnd ? list.length : low + 1;
      }
      return { pageReady: true, pageKind: source.kind, page, pageCount: list.length, pageTitles: titles };
    },
    select(value: number): void {
      const list = nodes();
      if (!Number.isFinite(value) || !list.length) return;
      const page = Math.min(list.length, Math.max(1, Math.trunc(value)));
      const state = this.state();
      if (!state.pageReady || state.page === page) return;
      const scroll = scroller();
      if (source.select?.(page)) {
        explicitlySelected = { page, top: scroll.scrollTop };
        return;
      }
      const offset = list[page - 1].getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      scroll.scrollTop = page === 1 ? 0 : scroll.scrollTop + offset - scroll.clientTop;
      // Several small pages can fit into the viewport at once. Keep the host's selection until a real scroll.
      explicitlySelected = { page, top: scroll.scrollTop };
    },
    destroy() {
      destroyed = true;
      cancelResizeFrame?.();
      cancelResizeFrame = undefined;
      observer?.disconnect();
      resizeObserver?.disconnect();
      resizeTargets.clear();
      explicitlySelected = undefined;
      pages = undefined;
    },
  };
}
