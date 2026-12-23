import type { PptxChartAxis, PptxChartLabels, PptxChartOptions } from './chart-types';

export type ChartPoint = { id: string; index: number; value: number };
type Series = NonNullable<PptxChartOptions['series']>[number];
type Shape = SVGGraphicsElement & { __data__?: ChartPoint };
export interface ChartFrame {
  $el: { main: { node(): SVGGElement } };
  state: { width: number; height: number; current: { width: number; height: number } };
  scale: { y: (value: number) => number };
  config: { axis_rotated: boolean; axis_y_inverted: boolean; axis_y2_inverted: boolean; padding_bottom?: number };
}

const paintLine = (path: SVGGraphicsElement, stroke?: Series['stroke']) => {
  if (stroke?.color === 'currentColor') path.style.stroke = 'currentColor';
  if (stroke?.color && /^(?:#[\da-f]{6}(?:[\da-f]{2})?|transparent)$/i.test(stroke.color)) {
    path.style.stroke = stroke.color;
  }
  if (stroke?.width != null) path.style.strokeWidth = String(stroke.width);
};

/** Keep the low category labels on the edge when the domain crosses inside
 * the plot. Translating the entire axis would also move its label row. */
function positionAxis(main: SVGGElement, frame: ChartFrame, category?: PptxChartAxis, value?: PptxChartAxis) {
  const line = main.querySelector<SVGPathElement>('.bb-axis-x .domain');
  if (!line || !category || category.deleted) return;
  paintLine(line, category.stroke);
  if (!value || (category.tickPosition !== 'low' && category.tickPosition !== 'none')) return;
  const rotated = frame.config.axis_rotated;
  const { width, height } = frame.state;
  const space = frame.config.padding_bottom;
  if (!rotated && category.tickPosition === 'low' && category.hideTicks && !category.labelRotation && space) {
    // A manually sized plot reserves a band for the whole category row.
    // Center that row as a unit, including wrapped labels and font ascenders.
    const ticks = Array.from(main.querySelectorAll<SVGTextElement>('.bb-axis-x .tick text'), node => {
      const box = node.getBBox();
      const lines = Array.from(node.querySelectorAll('tspan')).slice(1);
      // Engines differ in their rounding of per-line font extents. Only use
      // spare leading; never squeeze the glyphs or discard a line to fit.
      const leading = lines.map(line => Number(line.getAttribute('dy')));
      // Leave two logical pixels on both edges for the axis transform
      // and the difference between SVG font bounds and painted text.
      const inset = 2;
      const reduce = lines.length ? Math.max(0, (box.height + 2 * inset - space) / lines.length) : 0;
      const trim = leading.every(size => size > 0 && reduce <= size * .12) ? reduce : 0;
      return { node, box, lines, leading, trim, height: box.height - trim * lines.length };
    });
    const tallest = ticks.reduce((h, tick) => Math.max(h, tick.height), 0);
    if (tallest && tallest <= space) for (const { node, box, lines, leading, trim } of ticks) {
      if (trim) lines.forEach((line, index) => line.setAttribute('dy', String(leading[index] - trim)));
      node.setAttribute('y', String(Number(node.getAttribute('y')) - box.y + (space - tallest) / 2));
    }
  }
  const limit = rotated ? width : height;
  const min = frame.config.axis_y_inverted === rotated ? limit : 0;
  const crossing = value.crosses === 'min' ? min : value.crosses === 'max' ? limit - min
    : frame.scale.y(value.crossesAt ?? 0);
  if (!Number.isFinite(crossing)) return;
  const position = Math.max(0, Math.min(limit, crossing));
  line.setAttribute('d', rotated ? `M${position},0V${height}` : `M0,${position - height}H${width}`);
}

// Billboard places data text using viewport bounds. Pair each label with its
// own SVG mark instead: these coordinates include stacking and clustering and
// are unchanged by the slide's CSS zoom, scroll position or parent transform.
export function placePptxChart(
  frame: ChartFrame | undefined, category: PptxChartAxis | undefined, primary: PptxChartAxis | undefined,
  labelsFor: (id: string, position: number) => PptxChartLabels | undefined,
  styleFor: (id: string) => Series | undefined, axes: Record<string, string>,
  invertBar: (point: ChartPoint) => boolean,
) {
  const main = frame?.$el?.main?.node?.();
  if (!frame || !main?.querySelectorAll) return;
  positionAxis(main, frame, category, primary);
  for (const line of main.querySelectorAll<SVGPathElement & Shape>('.bb-line')) {
    if (line.__data__) paintLine(line, styleFor(line.__data__.id)?.stroke);
  }
  const labels = main.querySelectorAll<SVGTextElement & Shape>('.bb-text');
  // The plot clips columns and strokes. End labels and the two endpoint
  // markers of a mid-category line may extend into the chart margins.
  const plot = main.querySelector('.bb-chart');
  const clip = plot?.getAttribute('clip-path');
  if (plot && clip && (labels.length || primary?.midCategory)) {
    for (const layer of plot.querySelectorAll('.bb-chart-bars,.bb-lines,.bb-areas')) {
      layer.setAttribute('clip-path', clip);
    }
    plot.removeAttribute('clip-path');
  }
  const shapes = new Map<string, Shape>();
  for (const shape of main.querySelectorAll<Shape>('.bb-bar,.bb-circle')) {
    const d = shape.__data__;
    if (!d) continue;
    if (invertBar(d)) {
      const stroke = styleFor(d.id)?.stroke;
      paintLine(shape, { color: stroke?.color ?? 'currentColor', width: stroke?.width ?? 1 });
    }
    if (labels.length) shapes.set(d.id + ':' + d.index, shape);
  }
  const writes = [];
  const rotated = frame.config.axis_rotated;
  for (const node of labels) {
    const d = node.__data__;
    if (!d || d.value == null || !node.textContent) continue;
    const shape = shapes.get(d.id + ':' + d.index);
    const label = labelsFor(d.id, d.index);
    if (!shape || !label?.position || label.position === 'bestFit') continue;
    const box = shape.getBBox(), glyph = node.getBBox();
    if (!glyph.height) continue;
    let x = box.x + box.width / 2, y = box.y + box.height / 2;
    const gap = glyph.height * 0.15;
    const inverted = axes[d.id] === 'y2' ? frame.config.axis_y2_inverted : frame.config.axis_y_inverted;
    const forward = (d.value >= 0) !== inverted;
    const offset = (extent: number, size: number) => {
      const inside = label.position !== 'outEnd', base = label.position === 'inBase';
      return (forward !== base ? 1 : -1) * (extent / 2 + (inside ? -1 : 1) * (size / 2 + gap));
    };
    switch (label.position) {
      case 'l': x = box.x - gap - glyph.width / 2; break;
      case 'r': x = box.x + box.width + gap + glyph.width / 2; break;
      case 't': y = box.y - gap - glyph.height / 2; break;
      case 'b': y = box.y + box.height + gap + glyph.height / 2; break;
      case 'outEnd': case 'inEnd': case 'inBase':
        if (rotated) x += offset(box.width, glyph.width);
        else y -= offset(box.height, glyph.height);
        break;
    }
    x += (label.offsetX ?? 0) * frame.state.current.width;
    y += (label.offsetY ?? 0) * frame.state.current.height;
    // Convert the logical glyph center to the SVG font's actual baseline.
    y += Number(node.getAttribute('y')) - glyph.y - glyph.height / 2;
    writes.push({ node, x, y });
  }
  for (const { node, x, y } of writes) {
    node.setAttribute('text-anchor', 'middle');
    node.setAttribute('x', String(x));
    node.setAttribute('y', String(y));
  }
}
