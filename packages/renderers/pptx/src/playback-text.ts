import type { PptxPlaybackAction } from './playback-types';

interface Unit { element: HTMLElement; start: number; end: number; word: number }
type Segmenter = new (locale?: string, options?: { granularity: 'grapheme' | 'word' }) => {
  segment(text: string): Iterable<{ segment: string; index: number }>;
};

// Keep text and formatting in the original run. Store the actual Text nodes
// for teardown, including links, bidi spans and line breaks around the runs.
export class PlaybackText {
  private readonly byParagraph = new Map<Element, Unit[]>();
  private readonly restore: (() => void)[] = [];
  private remaining = 768;
  private segmenter?: InstanceType<Segmenter>;
  private words?: InstanceType<Segmenter>;

  groups(roots: Element[], action: PptxPlaybackAction, wholeWords = false): Element[][] {
    const range = action.characters;
    const iterate = action.iterate;
    // Keep native shaping when the layers share one displacement or grain
    // pattern. Absolute motion paths still need each glyph's own origin.
    if (iterate?.delay === 0 && action.animateBackground && !range && !action.paragraphs && !action.part &&
        ((action.kind === 'motion' && action.origin === 'layout') ||
         ((action.kind === 'show' || action.kind === 'hide') && action.effect === 'dissolve'))) return [roots];
    const paragraphs = roots.flatMap(root => root.matches('.slide-prgrph') ? [root] :
      Array.from(root.querySelectorAll(':scope > .slide-prgrph')));
    if (!range && iterate?.type === 'el') return (iterate.backwards ? paragraphs.reverse() : paragraphs).map(el => [el]);
    const groups: Element[][] = [];
    let position = 0;
    for (const paragraph of paragraphs) {
      const units = this.units(paragraph, wholeWords && !range && iterate?.type === 'wd');
      if (!units.length && paragraph.textContent) return range ? [] : [roots];
      if (iterate?.type === 'wd' && units.length && !units[0].word) this.markWords(paragraph, units);
      let previous = -1;
      for (const unit of units) {
        if (range && (unit.end + position <= range[0] || unit.start + position > range[1])) continue;
        if (iterate && /^\s+$/.test(unit.element.textContent ?? '')) continue;
        if (iterate?.type === 'wd' && previous === unit.word) groups[groups.length - 1].push(unit.element);
        else groups.push([unit.element]);
        previous = unit.word;
      }
      position += (units[units.length - 1]?.end ?? 0) + 1;
    }
    if (!iterate) return [groups.flat()];
    return iterate.backwards ? groups.reverse() : groups;
  }

  // Word boundaries belong to the paragraph, not to its formatting runs.
  // Use the same UTF-16 offsets as charRg, so a bold span cannot split a word.
  private wordEnds(value: string) {
    const Segment = (Intl as unknown as { Segmenter?: Segmenter }).Segmenter;
    if (!this.words && Segment) this.words = new Segment(undefined, { granularity: 'word' });
    const parts = this.words ? this.words.segment(value) : value.matchAll(/\S+|\s+/gu);
    const ends: number[] = [];
    for (const part of parts) ends.push((part.index ?? 0) + ('segment' in part ? part.segment : part[0]).length);
    return ends;
  }

  private markWords(paragraph: Element, units: Unit[]) {
    const content = paragraph.querySelector('[data-office-paragraph]') ?? paragraph;
    let i = 0, word = 0;
    for (const end of this.wordEnds(content.textContent ?? '')) {
      word++;
      while (i < units.length && units[i].start < end) units[i++].word = word;
    }
  }

  private units(paragraph: Element, wholeWords: boolean) {
    const cached = this.byParagraph.get(paragraph);
    if (cached) return cached;
    const content = paragraph.querySelector('[data-office-paragraph]') ?? paragraph;
    const doc = content.ownerDocument;
    const units: Unit[] = [];
    this.byParagraph.set(paragraph, units);
    const value = content.textContent ?? '';
    if (value.length > this.remaining) return units;
    const iterator = doc.createTreeWalker(content, 4 /* SHOW_TEXT */);
    const nodes: Text[] = [];
    for (let node = iterator.nextNode(); node; node = iterator.nextNode()) nodes.push(node as Text);
    const Segment = (Intl as unknown as { Segmenter?: Segmenter }).Segmenter;
    const ends = wholeWords ? this.wordEnds(value) : undefined;
    if (!ends && !this.segmenter && Segment) this.segmenter = new Segment(undefined, { granularity: 'grapheme' });
    let start = 0, word = 0;
    for (const text of nodes) {
      if (!text.data) continue;
      const wrapper = doc.createElement('span');
      wrapper.dataset.pptxPlaybackText = '';
      const append = (value: string) => {
        const element = doc.createElement('span');
        element.textContent = value;
        if (!/^\s+$/.test(value)) element.style.display = 'inline-block';
        wrapper.appendChild(element);
        units.push({ element, start, end: start + value.length, word: ends ? word + 1 : 0 });
        start += value.length;
      };
      if (ends) {
        // Preserve shaping within a word. A formatting boundary needs its
        // own wrapper, but both pieces still share the same animation cue.
        const offset = start, limit = offset + text.length;
        while (word < ends.length && ends[word] <= limit) {
          append(text.data.slice(start - offset, ends[word] - offset));
          word++;
        }
        if (start < limit) append(text.data.slice(start - offset));
      } else if (this.segmenter) {
        for (const part of this.segmenter.segment(text.data)) append(part.segment);
      } else {
        for (const part of text.data) append(part);
      }
      text.replaceWith(wrapper);
      this.restore.push(() => wrapper.replaceWith(text));
    }
    this.remaining -= wholeWords ? value.length : units.length;
    return units;
  }

  destroy() {
    for (const restore of this.restore) restore();
    this.restore.length = 0;
    this.byParagraph.clear();
  }
}
