import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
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

  it('does not make a loading/empty surface or an unpaginated format look like 1/1', () => {
    const { panel } = twoPages();
    const nav = createRenderedPageNavigation(panel, { kind: 'slide', selector: '.missing' }, () => panel, () => {});
    nav.select(3); expect(nav.state()).toEqual({ pageReady: false, pageKind: 'slide' });
    expect(renderedPageSource('prt')).toBeUndefined();
    nav.destroy();
  });
});
