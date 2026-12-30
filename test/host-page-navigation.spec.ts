import { describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { registerFileViewerGenericViewStateProvider } from '../packages/core/src/features/document/viewState';
import { createRenderedPageNavigation, renderedPageSource } from '../packages/core/src/features/document/pageNavigation';

const rect = (top: number, width = 300, height = 200) => ({
  x: 0, y: top, top, left: 0, right: width, bottom: top + height, width, height,
} as DOMRect);

function twoPages() {
  const { document } = parseHTML('<html><body><div id="panel"><article class="page"></article><article class="page" data-page-title="Annex"></article></div></body></html>');
  const panel = document.querySelector('#panel') as unknown as HTMLElement;
  Object.defineProperties(panel, { clientHeight: { value: 100 }, clientWidth: { value: 300 }, scrollHeight: { value: 400 }, clientTop: { value: 0 } });
  panel.scrollTop = 0;
  panel.getBoundingClientRect = () => rect(0, 300, 100);
  Array.from(panel.children).forEach((item, i) => {
    item.getBoundingClientRect = () => rect(200 * i - panel.scrollTop);
  });
  return { panel, nav: createRenderedPageNavigation(panel, { kind: 'page', selector: '.page' }, () => panel, () => {}) };
}

describe('Rendered page navigation', () => {
  it('navigates authored page shells and observes the current scroll rather than reporting a fabricated index', () => {
    const { nav, panel } = twoPages();
    expect(nav.state()).toEqual({ pageReady: true, page: 1, pageCount: 2, pageKind: 'page', pageTitles: ['1', 'Annex'] });
    nav.select(999); expect(panel.scrollTop).toBe(200); expect(nav.state().page).toBe(2);
    panel.scrollTop = 0; expect(nav.state().page).toBe(1);
    nav.select(NaN); expect(panel.scrollTop).toBe(0);
    nav.select(-1); expect(nav.state().page).toBe(1);
    nav.destroy();
  });

  it('uses actual ODP slide shells, authored names and numeric fallback without counting ordinary ODT pages', () => {
    const { document } = parseHTML('<html><body><div id="panel"><section class="odf-shell"><article class="odf-page odp-slide" data-page-title="Alpha"></article><article class="odf-page odp-slide" data-page-title="Beta"></article><article class="odf-page odp-slide"></article><article class="odf-page"></article></section></div></body></html>');
    const panel = document.querySelector('#panel') as unknown as HTMLElement;
    Object.defineProperties(panel, { clientHeight: { value: 100 }, clientWidth: { value: 300 }, scrollHeight: { value: 600 }, clientTop: { value: 0 } });
    panel.scrollTop = 0;
    panel.getBoundingClientRect = () => rect(0, 300, 100);
    Array.from(panel.querySelectorAll('.odp-slide')).forEach((item, i) => {
      item.getBoundingClientRect = () => rect(200 * i - panel.scrollTop);
    });
    const source = renderedPageSource('.ODP')!;
    const nav = createRenderedPageNavigation(panel, source, () => panel, () => {});
    try {
      expect(nav.state()).toEqual({ pageReady: true, page: 1, pageCount: 3, pageKind: 'slide', pageTitles: ['Alpha', 'Beta', '3'] });
      nav.select(2);
      expect(panel.scrollTop).toBe(200);
      expect(nav.state().page).toBe(2);
      panel.scrollTop = 400;
      expect(nav.state().page).toBe(3);
      nav.select(1);
      expect(panel.scrollTop).toBe(0);
      expect(nav.state().page).toBe(1);
    } finally {
      nav.destroy();
    }
  });

  it('withholds scroll-backed ODP state and selection until real geometry exists, then notifies only readiness transitions', () => {
    const { document } = parseHTML('<html><body><div id="panel"><section class="odf-shell"><article class="odp-slide"></article><article class="odp-slide"></article><article class="odp-slide"></article></section></div></body></html>');
    const panel = document.querySelector('#panel') as unknown as HTMLElement;
    let visible = false;
    let viewportVisible = false;
    Object.defineProperties(panel, {
      clientHeight: { get: () => visible || viewportVisible ? 100 : 0 },
      clientWidth: { get: () => visible || viewportVisible ? 300 : 0 },
      scrollHeight: { get: () => visible || viewportVisible ? 600 : 0 },
      clientTop: { value: 0 },
    });
    panel.scrollTop = 0;
    panel.getBoundingClientRect = () => visible || viewportVisible ? rect(0, 300, 100) : rect(0, 0, 0);
    const slides = Array.from(panel.querySelectorAll('.odp-slide'));
    slides.forEach((slide, i) => {
      slide.getBoundingClientRect = () => visible ? rect(i * 200 - panel.scrollTop) : rect(0, 0, 0);
    });
    let tickResize!: () => void;
    const disconnect = vi.fn();
    const observe = vi.fn();
    class TestResizeObserver {
      constructor(listener: () => void) { tickResize = listener; }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    let nextFrameId = 0;
    const resizeFrames = new Map<number, FrameRequestCallback>();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      resizeFrames.set(++nextFrameId, callback);
      return nextFrameId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { resizeFrames.delete(id); });
    const deliverResize = () => {
      tickResize();
      expect(resizeFrames.size).toBe(1);
      // Multiple native deliveries share the same layout reconciliation.
      tickResize();
      expect(resizeFrames.size).toBe(1);
      const pending = [...resizeFrames.values()];
      resizeFrames.clear();
      pending.forEach(callback => callback(0));
    };
    const updates = vi.fn();
    const nav = createRenderedPageNavigation(panel, renderedPageSource('odp')!, () => panel, updates);
    try {
      expect(nav.state()).toEqual({ pageReady: false, pageKind: 'slide' });
      nav.select(2);
      expect(panel.scrollTop).toBe(0);
      deliverResize();
      expect(updates).not.toHaveBeenCalled();
      visible = true;
      deliverResize();
      expect(updates).toHaveBeenCalledTimes(1);
      expect(nav.state()).toMatchObject({ pageReady: true, page: 1, pageCount: 3 });
      nav.select(2);
      expect(panel.scrollTop).toBe(200);
      expect(nav.state().page).toBe(2);
      deliverResize();
      expect(updates).toHaveBeenCalledTimes(1);
      visible = false;
      panel.scrollTop = 0;
      // A visible outer scrollport alone must not imply measurable page shells.
      viewportVisible = true;
      expect(panel.clientHeight).toBe(100);
      deliverResize();
      expect(nav.state()).toEqual({ pageReady: false, pageKind: 'slide' });
      nav.select(3);
      expect(panel.scrollTop).toBe(0);
      visible = true;
      deliverResize();
      expect(updates).toHaveBeenCalledTimes(3);
      expect(nav.state().page).toBe(1);
      expect(observe).toHaveBeenCalledWith(slides[0]);
      // A queued reconciliation must not emit or re-observe after teardown.
      tickResize();
      expect(resizeFrames.size).toBe(1);
    } finally {
      nav.destroy();
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(resizeFrames.size).toBe(0);
      tickResize();
      expect(resizeFrames.size).toBe(0);
      expect(updates).toHaveBeenCalledTimes(3);
      vi.unstubAllGlobals();
    }
  });

  it('rebinds an outer presentation scrollport outside native resize delivery', () => {
    const { panel, nav } = twoPages();
    nav.destroy();
    const document = panel.ownerDocument;
    const outer = document.createElement('main');
    document.body.appendChild(outer);
    outer.appendChild(panel);
    Object.defineProperties(outer, { clientHeight: { value: 100 }, clientWidth: { value: 300 } });
    let scroller = panel;
    let deliver!: () => void;
    let refresh: FrameRequestCallback | undefined;
    const observe = vi.fn();
    const unobserve = vi.fn();
    class TestResizeObserver {
      constructor(listener: () => void) { deliver = listener; }
      observe = observe;
      unobserve = unobserve;
      disconnect = vi.fn();
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { refresh = callback; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => { refresh = undefined; });
    const navigation = createRenderedPageNavigation(panel, { kind: 'slide', selector: '.page' }, () => scroller, vi.fn());
    try {
      scroller = outer;
      deliver();
      expect(observe).not.toHaveBeenCalledWith(outer);
      refresh!(0);
      expect(observe).toHaveBeenCalledWith(outer);
      scroller = panel;
      deliver();
      expect(unobserve).not.toHaveBeenCalledWith(outer);
      refresh!(0);
      expect(unobserve).toHaveBeenCalledWith(outer);
    } finally {
      navigation.destroy();
      vi.unstubAllGlobals();
    }
  });

  it('preserves actual renderer-controlled presentation state with a hidden original scrollport', () => {
    const { panel, nav } = twoPages();
    nav.destroy();
    panel.getBoundingClientRect = () => rect(0, 0, 0);
    Array.from(panel.children).forEach(slide => { slide.getBoundingClientRect = () => rect(0, 0, 0); });
    let activeSlide = 1;
    const presentation = createRenderedPageNavigation(panel, {
      kind: 'slide', selector: '.page', current: () => activeSlide,
      select: page => { activeSlide = page; return true; },
    }, () => panel, () => {});
    try {
      expect(presentation.state()).toMatchObject({ pageReady: true, page: 1, pageCount: 2 });
      presentation.select(2);
      expect(activeSlide).toBe(2);
      expect(presentation.state().page).toBe(2);
      expect(panel.scrollTop).toBe(0);
    } finally {
      presentation.destroy();
    }
  });

  it('keeps the active deck navigable when fullscreen moves it outside its registered host', async () => {
    const { panel } = twoPages();
    const doc = panel.ownerDocument;
    const content = doc.createElement('div');
    content.append(...Array.from(panel.children));
    panel.appendChild(content);
    const overlay = doc.createElement('div');
    doc.body.appendChild(overlay);
    const otherDeck = doc.createElement('article');
    otherDeck.className = 'page';
    overlay.appendChild(otherDeck);

    let selected = 1;
    const nav = createRenderedPageNavigation(panel, {
      kind: 'slide', root: content, selector: '.page',
      current: () => selected,
      select: page => { selected = page; return true; },
    }, () => panel, () => {});
    try {
      expect(nav.state().pageCount).toBe(2);
      overlay.appendChild(content);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(nav.state()).toMatchObject({ pageReady: true, pageCount: 2, page: 1 });
      nav.select(2);
      expect(nav.state().page).toBe(2);
      const newSlide = doc.createElement('article');
      newSlide.className = 'page';
      content.appendChild(newSlide);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(nav.state().pageCount).toBe(3);
      panel.appendChild(content);
      expect(nav.state()).toMatchObject({ pageReady: true, pageCount: 3, page: 2 });
    } finally {
      nav.destroy();
    }
  });

  it('does not make a loading/empty surface or an unpaginated format look like 1/1', () => {
    const { panel } = twoPages();
    const nav = createRenderedPageNavigation(panel, { kind: 'slide', selector: '.missing' }, () => panel, () => {});
    nav.select(3); expect(nav.state()).toEqual({ pageReady: false, pageKind: 'slide' });
    expect(renderedPageSource('prt')).toBeUndefined();
    nav.destroy();
  });
});

describe('Rendered pages choose a movable scrollport', () => {
  it.each(['visible', 'clip'])('moves the outer viewport rather than an inert overflow:%s mount', async overflow => {
    const { panel: host, nav } = twoPages();
    nav.destroy();
    const document = host.ownerDocument;
    const outer = document.createElement('main');
    document.body.appendChild(outer);
    outer.appendChild(host);
    host.style.overflowY = overflow;
    outer.style.overflowY = 'auto';
    Object.defineProperties(outer, {
      clientHeight: { value: 100 }, clientWidth: { value: 300 }, scrollHeight: { value: 400 }, clientTop: { value: 0 },
    });
    outer.scrollTop = 0;
    outer.getBoundingClientRect = () => rect(0, 300, 100);
    Array.from(host.children).forEach((item, i) => {
      item.getBoundingClientRect = () => rect(i * 200 - outer.scrollTop);
    });
    vi.stubGlobal('getComputedStyle', (node: HTMLElement) => node.style);
    const reg = registerFileViewerGenericViewStateProvider({ host, pages: { kind: 'page', selector: '.page' } });
    try {
      await reg.provider.applyState!({ page: 2 });
      expect(outer.scrollTop).toBe(200);
      expect(host.scrollTop).toBe(0);
      expect(host.children[1].getBoundingClientRect().top).toBe(0);
      await reg.provider.applyState!({ page: 1 });
      expect(outer.scrollTop).toBe(0);
    } finally {
      reg.destroy();
      vi.unstubAllGlobals();
    }
  });

  it('preserves an explicitly assigned scrollport even when its overflow is hidden', async () => {
    const { panel, nav } = twoPages();
    nav.destroy();
    panel.style.overflowY = 'hidden';
    const reg = registerFileViewerGenericViewStateProvider({
      host: panel, pages: { kind: 'page', selector: '.page' }, scrollTarget: panel,
    });
    try {
      await reg.provider.applyState!({ page: 2 });
      expect(panel.scrollTop).toBe(200);
    } finally {
      reg.destroy();
    }
  });
});
