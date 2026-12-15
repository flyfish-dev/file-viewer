import type { PptxChartAxis, PptxChartModel } from './chart-types';

const palette = ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47'];
const ink = '#404040', grid = '#d5d9df';
const tick = (value: number) => String(Number(value.toPrecision(5)));
const numbers = (value: number | null | undefined): value is number => value != null && Number.isFinite(value);

function scale(values: number[], axis?: PptxChartAxis) {
  let lo = 0, hi = 0;
  for (const value of values) { lo = Math.min(lo, value); hi = Math.max(hi, value); }
  const rough = (hi - lo || 1) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * power >= rough) ?? 10) * power;
  lo = axis?.min ?? Math.floor(lo / step) * step;
  hi = axis?.max ?? Math.ceil(hi / step) * step;
  if (!(hi > lo) || !Number.isFinite(hi - lo)) { lo = 0; hi = 1; }
  const ratio = (n: number) => Math.max(0, Math.min(1, (n - lo) / (hi - lo)));
  return {
    at: (n: number) => axis?.reversed ? 1 - ratio(n) : ratio(n),
    label: (r: number) => tick(lo + (hi - lo) * (axis?.reversed ? 1 - r : r)),
  };
}

// Use the chart's own coordinates, never the transformed viewer viewport.
// No global selectors, remote fonts or chart-library initialization.
export function renderSpecialChart(model: PptxChartModel, target: HTMLElement) {
  const group = model.groups[0];
  if (!group?.series.length) return;
  const { series, options, chartType } = group;
  const doc = target.ownerDocument;
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const w = parseFloat(target.style.width) || target.clientWidth || 480;
  const h = parseFloat(target.style.height) || target.clientHeight || 320;
  if (w <= 0 || h <= 0 || !Number.isFinite(w + h)) return;
  const size = Math.max(9, Math.min(18, (model.font?.sizePt || 10) * 4 / 3, w / 23, h / 15));
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', model.title || chartType);
  svg.dataset.pptxChart = chartType;
  svg.style.cssText = 'display:block;width:100%;height:100%;overflow:hidden;font-family:Calibri,"PingFang SC",sans-serif';
  function draw(tag: string, attrs: Record<string, number | string>, value?: string) {
    const el = doc.createElementNS(svg.namespaceURI, tag);
    for (const [name, val] of Object.entries(attrs)) el.setAttribute(name, String(val));
    if (value !== undefined) el.textContent = value;
    svg.appendChild(el);
    return el;
  }
  const color = (i: number) => options.series?.[i]?.color || palette[i % palette.length];
  const line = (x1: number, y1: number, x2: number, y2: number, stroke = grid) =>
    draw('line', { x1, y1, x2, y2, stroke });
  const label = (x: number, y: number, value: string, anchor = 'middle', font = size) =>
    draw('text', { x, y, fill: ink, 'text-anchor': anchor, 'font-size': font, 'dominant-baseline': 'central' }, value);
  let top = size, bottom = h - size;
  if (model.title) {
    label(w / 2, top + size * 0.4, model.title, 'middle', size * 1.32);
    top += size * 2.2;
  }
  if (options.legend?.show) {
    const above = options.legend.position === 't';
    const y = above ? top : bottom;
    const step = w / (series.length + 1);
    series.forEach((row, i) => {
      const x = step * (i + 1) - Math.min(step, String(row.key).length * size * 0.55) / 2;
      const mark = line(x - size * 1.65, y, x - size * 0.35, y, color(i));
      mark.setAttribute('stroke-width', '3');
      label(x, y, String(row.key), 'start');
    });
    if (above) top += size * 2;
    else bottom -= size * 2;
  }
  const axes = model.axes.filter(axis => axis.kind === 'value');
  const ys = series.flatMap(row => row.values.map(point => point.y).filter(numbers));
  const vertical = scale(ys, chartType === 'bubbleChart' ? axes[1] : axes[0]);
  const count = series[0].values.length;
  const category = (i: number) => String(series[0].xlabels[i] ?? i + 1);
  if (chartType === 'radarChart') {
    if (count < 3) return;
    const cx = w / 2, cy = (top + bottom) / 2;
    const radius = Math.max(1, Math.min(w * 0.34, (bottom - top) / 2 - size * 1.5));
    const point = (i: number, distance: number) => {
      const angle = i * Math.PI * 2 / count;
      return [cx + distance * Math.sin(angle), cy - distance * Math.cos(angle)];
    };
    const ring = (r: number) => Array.from({ length: count }, (_, i) => point(i, radius * r)).join(' ');
    for (let i = 1; i <= 5; i++) {
      draw('polygon', { points: ring(i / 5), fill: 'none', stroke: grid });
    }
    for (let i = 0; i < count; i++) {
      const [x, y] = point(i, radius);
      line(cx, cy, x, y);
      const [tx, ty] = point(i, radius + size);
      label(tx, ty, category(i), Math.abs(tx - cx) < 1 ? 'middle' : tx < cx ? 'end' : 'start');
    }
    series.forEach((row, i) => {
      const points = row.values.map(({ y }, j) => point(j, radius * vertical.at(y ?? 0)));
      const fill = options.radarStyle === 'filled';
      draw('polygon', { points: points.join(' '), stroke: color(i), 'stroke-width': 2.5,
        'stroke-linejoin': 'round', fill: fill ? color(i) : 'none', 'fill-opacity': 0.38 });
      if (options.radarStyle === 'marker') points.forEach(([cx, cy]) => {
        draw('circle', { cx, cy, r: 3, fill: color(i) });
      });
    });
    // Keep tick text legible where a series crosses the vertical axis.
    if (!axes[0]?.deleted) for (let i = 0; i <= 5; i++) {
      const tick = label(cx - size * 0.62, cy - radius * i / 5, vertical.label(i / 5), 'end', size * 0.82);
      tick.setAttribute('paint-order', 'stroke');
      tick.setAttribute('stroke', '#fff');
      tick.setAttribute('stroke-width', '2.5');
      tick.setAttribute('stroke-linejoin', 'round');
    }
  } else {
    const bubble = chartType === 'bubbleChart';
    const left = Math.min(w * 0.32, size * 3.6), right = w - Math.min(w * 0.2, size * 2);
    bottom -= size * 1.5;
    const x = (r: number) => left + r * (right - left);
    const y = (r: number) => bottom - r * (bottom - top);
    for (let i = 0; i <= 5; i++) {
      line(left, y(i / 5), right, y(i / 5));
      label(left - 6, y(i / 5), vertical.label(i / 5), 'end');
    }
    if (bubble) {
      const values = series.flatMap(row => row.values);
      const horizontal = scale(values.map(p => Number(p.x)).filter(Number.isFinite), axes[0]);
      const largest = values.reduce((n, p) => Math.max(n, Math.abs(p.size ?? 0)), 0) || 1;
      const radius = Math.min(w, h) * Math.min(0.16, (options.bubbleScale ?? 100) / 1200);
      for (let i = 0; i <= 5; i++) label(x(i / 5), bottom + size, horizontal.label(i / 5));
      series.forEach((row, i) => row.values.forEach(point => {
        if (typeof point.x !== 'number' || point.y == null || !point.size ||
            (point.size < 0 && !options.showNegativeBubbles)) return;
        const ratio = Math.abs(point.size) / largest;
        draw('circle', { cx: x(horizontal.at(point.x)), cy: y(vertical.at(point.y)),
          r: radius * (options.sizeRepresents === 'w' ? ratio : Math.sqrt(ratio)),
          fill: point.size < 0 ? 'none' : color(i), 'fill-opacity': 0.65, stroke: color(i) });
      }));
    } else {
      // A stock group stores [open,] high, low and close in that order.
      const stride = Math.max(1, Math.ceil(count * size * 5 / (right - left)));
      for (let i = 0; i < count; i++) {
        const [open, high, low, close] = (series.length === 3 ? [null, ...series] : series).map(row => row?.values[i]?.y);
        if (!numbers(high) || !numbers(low) || !numbers(close)) continue;
        const cx = x((i + 0.5) / count), width = Math.min(14, (right - left) / count * 0.6);
        line(cx, y(vertical.at(high)), cx, y(vertical.at(low)), ink);
        const cy = y(vertical.at(close));
        if (numbers(open)) {
          const oy = y(vertical.at(open));
          draw('rect', { x: cx - width / 2, y: Math.min(cy, oy), width, height: Math.max(1, Math.abs(cy - oy)),
            fill: close >= open ? '#fff' : ink, stroke: ink });
        } else line(cx, cy, cx + width / 2, cy, ink);
        if (i % stride === 0) label(cx, bottom + size, category(i));
      }
    }
  }
  target.replaceChildren(svg);
  return { destroy: () => svg.remove() };
}
