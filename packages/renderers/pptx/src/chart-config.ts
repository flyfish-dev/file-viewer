import type { PptxChartAxis, PptxChartLabels, PptxChartModel } from './chart-types';
import { placePptxChart, type ChartFrame, type ChartPoint } from './chart-placement';

// Numeric sections are separated only by unquoted semicolons. Percent signs
// in literals are text (75"%"), unlike a scaling percent sign (0.75 as 75%).
const decimalFormats = new Map<string, Intl.NumberFormat>();
export const formatPptxChartNumber = (value: number, format = 'General') => {
  if (!Number.isFinite(value)) return '';
  if (!format || format === 'General' || format.length > 512) return String(value);
  const sections = [''];
  let quoted = false;
  for (let i = 0; i < format.length; i++) {
    const c = format[i];
    if (c === '"') quoted = !quoted;
    if (c === ';' && !quoted) sections.push('');
    else {
      sections[sections.length - 1] += c;
      if (!quoted && c === '\\' && i + 1 < format.length) sections[sections.length - 1] += format[++i];
    }
  }
  if (quoted || sections.length > 4) return String(value);
  const negative = value < 0 && sections.length > 1;
  const section = negative ? sections[1] : value === 0 ? sections[2] ?? sections[0] : sections[0];
  if (section === '') return '';
  const tokens = section.match(/"[^"]*"|\\.|[#0,]+(?:\.[0#]+)?%?|./gs);
  let prefix = '', suffix = '', pattern = '';
  for (const token of tokens || []) {
    if (/^[#0,]/.test(token)) {
      if (pattern || !/^[#0]+(?:,[#0]+)*(?:\.[0#]+)?%?$/.test(token)) return String(value);
      pattern = token;
    } else {
      const literal = token.startsWith('"') ? token.slice(1, -1) : token.startsWith('\\') && token.length === 2
        ? token[1] : /^[$€£¥()+\- ]$/.test(token) ? token : undefined;
      if (literal === undefined) return String(value);
      if (pattern) suffix += literal; else prefix += literal;
    }
  }
  if (!pattern) return prefix;
  let formatter = decimalFormats.get(pattern);
  if (!formatter) {
    const decimal = (pattern.split('.')[1] || '').replace('%', '').slice(0, 20);
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: (decimal.match(/0/g) || []).length,
      maximumFractionDigits: decimal.length,
      useGrouping: pattern.includes(','),
      style: pattern.endsWith('%') ? 'percent' : 'decimal',
    });
    if (decimalFormats.size >= 64) decimalFormats.clear();
    decimalFormats.set(pattern, formatter);
  }
  return prefix + formatter.format(negative ? -value : value) + suffix;
};

const tickOptions = (axis?: PptxChartAxis) => ({
  ...(axis?.hideTicks ? { show: false } : {}),
  ...(axis?.tickPosition === 'none' ? { text: { show: false } } : {}),
});

const axisOptions = (axis?: PptxChartAxis) => {
  if (!axis) return {};
  const bounds = axis.min === undefined || axis.max === undefined || axis.min < axis.max
    ? { min: axis.min, max: axis.max } : {};
  return {
    ...bounds,
    ...(axis.min !== undefined || axis.max !== undefined ? { padding: { top: 0, bottom: 0 } } : {}),
    show: !axis.deleted,
    inverted: axis.reversed,
    ...(axis.logBase ? { type: 'log' } : {}),
    ...(axis.title ? { label: { text: axis.title, position: 'outer-middle' } } : {}),
    tick: {
      ...tickOptions(axis),
      ...(axis.numberFormat ? { format: (value: number) => formatPptxChartNumber(value, axis.numberFormat!.code) } : {}),
    },
  };
};

const defined = (labels?: PptxChartLabels) => Object.fromEntries(
  Object.entries(labels || {}).filter(([, value]) => value !== undefined),
);

export const resolvePptxChartAxes = (model: PptxChartModel) => {
  const axesFor = (group?: typeof model.groups[number]) => model.axes.filter(axis => group?.axisIds.includes(axis.id));
  const primary = axesFor(model.groups[0]).find(axis => axis.kind === 'value') ?? model.axes.find(axis => axis.kind === 'value');
  const secondary = model.groups.filter(group => group.series.length > 0).flatMap(axesFor).find(axis => axis.kind === 'value' && axis.id !== primary?.id);
  const category = axesFor(model.groups[0]).find(axis => axis.kind === 'category' || axis.kind === 'date') ?? model.axes.find(axis => axis.kind === 'category' || axis.kind === 'date');
  return { category, primary, secondary };
};

/** One category coordinate system, with every authored bar/line/area group. */
export const createPptxCartesianChart = (model: PptxChartModel, library: Record<string, any>) => {
  if (!model.groups.length || model.groups.some(group => !['lineChart', 'barChart', 'areaChart'].includes(group.chartType))) return null;
  const rows = model.groups.flatMap((group, groupIndex) => group.series.map((series, index) => ({
    group, groupIndex, series, index, id: `pptx-series-${groupIndex}-${index}`,
  })));
  const coordinates = new Set<string>();
  const labels = new Map<string, string>();
  for (const { series } of rows) for (const [position, point] of series.values.entries()) {
    const coordinate = String(point.x);
    coordinates.add(coordinate);
    if (!labels.has(coordinate)) labels.set(coordinate, String(series.xlabels[position] ?? coordinate));
  }
  const { primary, secondary, category } = resolvePptxChartAxes(model);
  const rotated = model.groups.some(group => group.barDirection === 'bar');
  const indices = [...coordinates].sort((a, b) => Number(a) - Number(b));
  // DrawingML's horizontal bar categories start at the bottom. Order values
  // and their source indices together, before Billboard renumbers the points.
  if (category && rotated !== category.reversed) indices.reverse();
  const categories = indices.map(index => labels.get(index)!);
  const valueFor = (series: typeof rows[number]['series']) => {
    const points = new Map(series.values.map(point => [String(point.x), point.y]));
    return indices.map(index => points.get(index) ?? null);
  };
  const factory = { barChart: library.bar, lineChart: library.line, areaChart: library.area };
  if (rows.some(row => typeof factory[row.group.chartType as keyof typeof factory] !== 'function')) return null;
  const originalValues = rows.map(row => valueFor(row.series));
  const columns = rows.map(({ id }, index) => [id, ...originalValues[index]]);
  const types = Object.fromEntries(rows.map(row => [row.id, factory[row.group.chartType as keyof typeof factory]() ]));
  const dataAxes = Object.fromEntries(rows.map(row => [row.id,
    secondary && row.group.axisIds.includes(secondary.id) ? 'y2' : 'y',
  ]));
  const groups = model.groups.flatMap((group, groupIndex) =>
    group.options.grouping === 'stacked' || group.options.grouping === 'percentStacked'
      ? [rows.filter(row => row.groupIndex === groupIndex).map(row => row.id)] : [],
  );
  const normalizeAll = model.groups.length === 1 && model.groups[0].options.grouping === 'percentStacked';
  // Normalize only this stacked group, preserving an unrelated line/secondary axis.
  const totals = new Map<number, number[]>();
  rows.forEach((row, rowIndex) => {
    if (normalizeAll || row.group.options.grouping !== 'percentStacked') return;
    let total = totals.get(row.groupIndex);
    if (!total) { total = indices.map(() => 0); totals.set(row.groupIndex, total); }
    originalValues[rowIndex].forEach((value, index) => { total![index] += Math.abs(value || 0); });
  });
  rows.forEach((row, rowIndex) => {
    if (normalizeAll || row.group.options.grouping !== 'percentStacked') return;
    for (let i = 1; i < columns[rowIndex].length; i++) {
      const total = totals.get(row.groupIndex)![i - 1];
      if (typeof columns[rowIndex][i] === 'number' && total) columns[rowIndex][i] = Number(columns[rowIndex][i]) / total * 100;
    }
  });
  const colors = Object.fromEntries(rows.flatMap(row => {
    const color = row.group.options.series?.[row.index]?.color;
    return color && /^(?:#[\da-f]{6}(?:[\da-f]{2})?|transparent)$/i.test(color) ? [[row.id, color]] : [];
  }));
  const bars = model.groups.filter(group => group.chartType === 'barChart');
  const gap = bars[0]?.options.gapWidth;
  const lanes = Math.max(1, bars.reduce((sum, group) => sum + (
    group.options.grouping === 'stacked' || group.options.grouping === 'percentStacked' ? 1 : group.series.length), 0));
  const hasLabels = rows.some(row => row.group.options.labels || row.group.options.series?.[row.index]?.labels);
  const byId = new Map(rows.map(row => [row.id, row]));
  const styleFor = (id: string) => {
    const row = byId.get(id);
    return row?.group.options.series?.[row.index];
  };
  const invertBar = (d: ChartPoint) => {
    if (d.value >= 0 || byId.get(d.id)?.group.chartType !== 'barChart') return false;
    const style = styleFor(d.id), index = indices[d.index];
    return (style?.points?.[index] ?? style?.color) !== 'transparent'
      && (style?.pointInversions?.[index] ?? style?.invertIfNegative ?? false);
  };
  const pointColor = (fallback: string, d: ChartPoint) => {
    if (d?.index == null) return fallback;
    if (invertBar(d)) return '#fff';
    const color = styleFor(d.id)?.points?.[indices[d.index]];
    return color && /^(?:#[\da-f]{6}(?:[\da-f]{2})?|transparent)$/i.test(color) ? color : fallback;
  };
  const labelsFor = (id: string, position: number) => {
    const row = byId.get(id);
    if (!row) return;
    const group = row.group.options.labels, series = row.group.options.series?.[row.index]?.labels;
    const index = indices[position];
    return { ...defined(group), ...defined(series), ...defined(group?.points?.[index]),
      ...defined(series?.points?.[index]) } as PptxChartLabels;
  };
  const labelFormat = (value: number, id: string, position: number) => {
    const row = byId.get(id);
    const properties = labelsFor(id, position);
    if (!row || !properties || properties.deleted || value == null) return '';
    const result: string[] = [];
    if (properties.showSeries) result.push(String(row.series.key));
    if (properties.showCategory) result.push(categories[position] || '');
    if (properties.showValue) result.push(formatPptxChartNumber(value, properties.formatCode));
    return result.join(' ');
  };
  const mid = primary?.midCategory && !bars.length && indices.length > 1;
  const marker = rows.find(row => row.group.chartType === 'lineChart')?.id;
  const markerSize = marker && styleFor(marker)?.markerSize;
  return {
    data: {
      columns, types, type: types[rows[0]?.id], axes: dataAxes,
      names: Object.fromEntries(rows.map(row => [row.id, String(row.series.key)])),
      ...(Object.keys(colors).length ? { colors } : {}),
      color: pointColor,
      ...(groups.length ? { groups, order: null } : {}),
      ...(normalizeAll ? { stack: { normalize: true } } : {}),
      ...(hasLabels ? { labels: {
        format: labelFormat,
        colors: (fallback: string, d: { id: string; index: number }) =>
          labelsFor(d.id, d.index)?.font?.color ?? model.font?.color ?? fallback,
      } } : {}),
    },
    axis: {
      rotated,
      x: { ...axisOptions(category), inverted: false, type: mid ? 'indexed' : 'category', categories,
        ...(mid ? { padding: { left: 0, right: 0 } } : {}),
        ...(category?.tickPosition === 'low' || category?.tickPosition === 'none' ? { clipPath: false } : {}),
        tick: { ...tickOptions(category), culling: false,
          ...(mid ? { values: categories.map((_, index) => index), format: (i: number) => categories[i] } : {}),
          ...(rotated || model.plot && category?.labelRotation == null
          ? { multiline: !rotated || !model.plot }
          : { multiline: false, rotate: category?.labelRotation ?? 60, autorotate: category?.labelRotation === undefined }) } },
      y: axisOptions(primary),
      ...(secondary ? { y2: axisOptions(secondary) } : {}),
    },
    grid: { x: { show: category?.majorGridlines === true }, y: { show: primary?.majorGridlines === true } },
    ...(gap !== undefined ? { bar: { width: { ratio: lanes * 100 / (lanes * 100 + gap) } } } : {}),
    ...(markerSize ? { point: { r: markerSize * 2 / 3 } } : {}),
    onrendered(this: { internal?: ChartFrame }) {
      placePptxChart(this.internal, category, primary, labelsFor, styleFor, dataAxes, invertBar);
    },
    ...(model.title ? { title: { text: model.title } } : {}),
    interaction: { enabled: true },
  };
};
