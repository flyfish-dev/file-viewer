/** Chart-family metadata, kept separate from the existing cache message contract. */
import { extractChartFont } from './chart-font.js';
import { decodeXmlText } from './txml.js';
const many = value => value == null ? [] : Array.isArray(value) ? value : [value];
const valueOf = (node, key) => node?.[key]?.attrs?.val;
// CT_Boolean defaults val to true only when the element itself is present.
export function chartBoolean(node, key) {
  if (node?.[key] == null) return undefined;
  const value = valueOf(node, key);
  return value == null || value === true || value === 1 || value === '1' || value === 'true';
}

export function chartFill(properties, resolveColor) {
  if (properties?.['a:noFill'] != null) return 'transparent';
  if (!properties?.['a:solidFill']) return undefined;
  const color = resolveColor?.(properties['a:solidFill']);
  return /^(?:[\da-f]{6}|[\da-f]{8})$/i.test(String(color)) ? `#${color}` : undefined;
}

export function chartStroke(properties, resolveColor) {
  const line = properties?.['a:ln'];
  const width = unsigned(line?.attrs?.w, 0, 20116800, undefined);
  const color = chartFill(line, resolveColor);
  if (color || width != null) return { color, width: width == null ? undefined : width / 9525 };
}

const labelOffset = (node, axis) => {
  if (valueOf(node, axis + 'Mode') === 'edge') return undefined;
  const offset = Number(valueOf(node, axis));
  return Number.isFinite(offset) && Math.abs(offset) <= 1 ? offset : undefined;
};
const unsigned = (value, min, max, fallback) => {
  if (!/^\d+$/.test(String(value))) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
};

export function extractChartLabels(node, resolveColor, resolveFont) {
  if (!node) return undefined;
  const boolean = key => chartBoolean(node, key);
  const layout = node['c:layout']?.['c:manualLayout'];
  const position = valueOf(node, 'c:dLblPos');
  const format = node?.['c:numFmt']?.attrs;
  return {
    ...(node['c:txPr'] ? { font: extractChartFont(node['c:txPr'], resolveColor, resolveFont) } : {}),
    showValue: boolean('c:showVal'), showCategory: boolean('c:showCatName'),
    showSeries: boolean('c:showSerName'), showPercent: boolean('c:showPercent'),
    deleted: boolean('c:delete'),
    position: ['bestFit', 'b', 'ctr', 'inBase', 'inEnd', 'l', 'outEnd', 'r', 't'].includes(position) ? position : undefined,
    formatCode: typeof format?.formatCode === 'string' ? decodeXmlText(format.formatCode.slice(0, 512)) : undefined,
    ...(layout ? { offsetX: labelOffset(layout, 'c:x'), offsetY: labelOffset(layout, 'c:y') } : {}),
    sourceLinked: format?.sourceLinked == null ? undefined : ['1', 'true'].includes(String(format.sourceLinked)),
    ...(node['c:dLbl'] ? { points: Object.fromEntries(many(node['c:dLbl']).flatMap(point => {
      const index = unsigned(valueOf(point, 'c:idx'), 0, Number.MAX_SAFE_INTEGER, undefined);
      // Do not recursively accept nested per-point label collections.
      return index === undefined ? [] : [[index, extractChartLabels({ ...point, 'c:dLbl': undefined }, resolveColor, resolveFont)]];
    })) } : {}),
  };
}

export function extractChartOptions(group, chart, resolveColor, resolveFont) {
  const grouping = valueOf(group, 'c:grouping');
  const legend = chart?.['c:legend'];
  const position = valueOf(legend, 'c:legendPos');
  const safeColor = properties => chartFill(properties, resolveColor);
  return {
    grouping: ['standard', 'clustered', 'stacked', 'percentStacked'].includes(grouping) ? grouping : undefined,
    holeSize: unsigned(valueOf(group, 'c:holeSize'), 10, 90, 50),
    firstSliceAngle: unsigned(valueOf(group, 'c:firstSliceAng'), 0, 360, 0),
    gapWidth: unsigned(valueOf(group, 'c:gapWidth'), 0, 500, undefined),
    overlap: /^-?\d+$/.test(String(valueOf(group, 'c:overlap'))) && Math.abs(Number(valueOf(group, 'c:overlap'))) <= 100 ? Number(valueOf(group, 'c:overlap')) : undefined,
    legend: {
      show: legend != null, position: ['l', 'r', 't', 'b', 'tr'].includes(position) ? position : 'r',
      ...(legend?.['c:overlay'] ? { overlay: chartBoolean(legend, 'c:overlay') } : {}),
      ...(legend?.['c:txPr'] ? { font: extractChartFont(legend['c:txPr'], resolveColor, resolveFont) } : {}),
    },
    // Indexed point fills must not move when labels are repeated or blank.
    series: many(group?.['c:ser']).map(series => ({
      color: safeColor(series?.['c:spPr']) ?? safeColor(series?.['c:spPr']?.['a:ln']),
      stroke: chartStroke(series?.['c:spPr'], resolveColor),
      markerSize: unsigned(valueOf(series?.['c:marker'], 'c:size'), 2, 72, undefined),
      invertIfNegative: chartBoolean(series, 'c:invertIfNegative'),
      ...(series?.['c:dPt'] ? { pointInversions: Object.fromEntries(many(series['c:dPt']).flatMap(point => {
        const index = unsigned(valueOf(point, 'c:idx'), 0, Number.MAX_SAFE_INTEGER, undefined);
        return index == null ? [] : [[index, chartBoolean(point, 'c:invertIfNegative') ?? true]];
      })) } : {}),
      ...(series?.['c:dLbls'] ? { labels: extractChartLabels(series['c:dLbls'], resolveColor, resolveFont) } : {}),
      points: Object.fromEntries(many(series?.['c:dPt']).flatMap(point => {
        const index = unsigned(valueOf(point, 'c:idx'), 0, Number.MAX_SAFE_INTEGER, undefined);
        const color = safeColor(point?.['c:spPr']);
        return index == null || !color ? [] : [[index, color]];
      })),
    })),
  };
}
