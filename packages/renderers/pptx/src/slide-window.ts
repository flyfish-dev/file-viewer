type Bounds = { top: number; bottom: number };

export interface SlideWindowOptions {
  initialSlides: number;
  batchSize: number;
  overscanViewport: number;
}

/**
 * Preview slots are in vertical document order and retain their height on
 * unmount. Find the first intersecting slot, then walk just the visible range.
 * Presentation slots are hidden and use an explicit neighbour window instead.
 */
export function selectSlideWindow(
  count: number,
  options: SlideWindowOptions,
  viewport: Bounds & { height: number },
  measure: (index: number) => Bounds,
): Set<number> {
  const selected = new Set<number>();
  const initial = Math.min(count, options.initialSlides);
  for (let index = 0; index < initial; index++) selected.add(index);
  if (initial === count) return selected;

  const overscan = viewport.height * options.overscanViewport;
  const top = viewport.top - overscan;
  const bottom = viewport.bottom + overscan;
  const cap = Math.max(12, options.initialSlides + options.batchSize * 4);
  let left = 0;
  let right = count;
  let before = -Infinity;
  let after = Infinity;
  while (left < right) {
    const middle = left + Math.floor((right - left) / 2);
    const rect = measure(middle);
    if (rect.bottom < top) {
      before = rect.bottom;
      left = middle + 1;
    } else {
      after = rect.top;
      right = middle;
    }
  }

  // In a gap or outside the deck, keep the nearest slide available. Prefer
  // the earlier slide when both are equally far from the overscanned viewport.
  if (after > bottom) {
    selected.add(top - before <= after - bottom ? left - 1 : left);
    return selected;
  }
  selected.add(left);
  for (let i = left + 1; i < count && selected.size < cap; i++) {
    if (measure(i).top > bottom) break;
    selected.add(i);
  }
  return selected;
}
