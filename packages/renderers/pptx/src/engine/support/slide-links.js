// A PowerPoint link targets a relationship, not a slideN.xml ordinal.
// Keep actions inert until the particular viewer handles activation.
export function resolveSlideLink(attrs, slide, source = 'slide') {
  if (!attrs || slide.deck.settings.interactive === false) return;
  const rels = source === 'slideMasterBg' ? slide.masterResObj
    : source === 'slideLayoutBg' ? slide.layoutResObj : slide.slideResObj;
  const rel = rels?.[attrs['r:id']];
  const action = (attrs.action || '').toLowerCase();
  let number;
  if (action.startsWith('ppaction://hlinkshowjump?')) {
    const jump = /[?&]jump=([^&]+)/.exec(action)?.[1];
    switch (jump) {
      case 'firstslide': number = 1; break;
      case 'lastslide': number = slide.deck.slideNumbers.size; break;
      case 'nextslide': number = slide.slideNumber + 1; break;
      case 'previousslide': number = slide.slideNumber - 1; break;
      default: return;
    }
  } else if (!rel?.external && rel?.type === 'slide' && (!action || action === 'ppaction://hlinksldjump')) {
    number = slide.deck.slideNumbers.get(rel.target);
  }
  return number >= 1 && number <= slide.deck.slideNumbers.size ? number : undefined;
}

export const slideLinkAttributes = number => number
  ? " data-pptx-slide-link='" + number + "' role='link' tabindex='0'" : '';

export function drawingLinkAttributes(node, slide, source) {
  for (const key of ['p:nvSpPr', 'p:nvPicPr', 'p:nvCxnSpPr', 'p:nvGraphicFramePr', 'p:nvGrpSpPr']) {
    const link = node[key]?.['p:cNvPr']?.['a:hlinkClick'];
    if (link) return slideLinkAttributes(resolveSlideLink(link.attrs, slide, source));
  }
  return '';
}
