import { describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { registerFileViewerGenericViewStateProvider } from '../packages/core/src/features/document/viewState';
import { createRenderedPageNavigation, renderedPageSource } from '../packages/core/src/features/document/pageNavigation';

function twoPages() {
  const { document } = parseHTML('<html><body><div id="panel"><article class="page"></article><article class="page" data-page-title="Annex"></article></div></body></html>');
  const panel = document.querySelector('#panel') as unknown as HTMLElement;
  Object.defineProperties(panel, { clientHeight: { value: 100 }, scrollHeight: { value: 400 }, clientTop: { value: 0 } });
  panel.scrollTop = 0;
  panel.getBoundingClientRect = () => ({ top: 0 } as DOMRect);
  Array.from(panel.children).forEach((item, i) => {
    item.getBoundingClientRect = () => ({ top: 200 * i - panel.scrollTop } as DOMRect);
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
      clientHeight: { value: 100 }, scrollHeight: { value: 400 }, clientTop: { value: 0 },
    });
    outer.scrollTop = 0;
    outer.getBoundingClientRect = () => ({ top: 0 } as DOMRect);
    Array.from(host.children).forEach((item, i) => {
      item.getBoundingClientRect = () => ({ top: i * 200 - outer.scrollTop } as DOMRect);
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
