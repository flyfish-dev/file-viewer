import type { GraphicPart } from './playback-types';

// Resolve within the authored graphic frame. Never fall back to its parent
// when a renderer does not expose a requested chart or diagram primitive.
export function graphicTargets(roots: Element[], part: GraphicPart): Element[] {
  if (part.kind === 'diagram') {
    return roots.flatMap(root => Array.from(root.querySelectorAll('[data-pptx-dgm]'))
      .filter(node => node.getAttribute('data-pptx-dgm')?.split(' ').includes(part.model)));
  }
  const { grid, category, series } = part;
  const select = (selector: string) => roots.flatMap(root => Array.from(root.querySelectorAll(selector)));
  if (grid) return select('.bb-axis,.bb-grid,.bb-legend,.pptx-chart-legend,.bb-title');
  if (series === undefined && category === undefined) return select('.bb-target');
  const row = series === undefined ? '.bb-target' : '.bb-target-fv-s' + series;
  const sectors = series === undefined || series === 0;
  if (category === undefined) {
    return select(row + (sectors ? ',.bb-target[class*="bb-target-fv-c"]' : ''));
  }
  // One point may have a marker, a bar and a value label. The continuous
  // line/path belongs to the series as a whole, never to one data point.
  const selectors = ['bar', 'circle', 'text'].map(kind => row + ' .bb-' + kind + '-' + category);
  if (sectors) selectors.push('.bb-target-fv-c' + category);
  return select(selectors.join(','));
}
