import { createPptxCartesianChart } from './chart-config';
import { createPptxChartTextPlugin, mergePptxChartFonts, stylePptxChartText } from './chart-text';
import { createPptxChartLegend } from './chart-legend';
import type { PptxChartMessage, PptxChartType } from './chart-types';
export { renderSpecialChart } from './chart-special';
import type { PptxChartLibraries } from './chart';

/**
 * Billboard detects a hidden bind element, but its default visibility observer
 * cannot be cancelled when a slide is recycled. The chart owner instead waits
 * for the same lazy first draw, including visibility inherited from a slide or
 * an animation target. A hidden chart that is discarded never draws.
 */
function waitForPptxChartFirstDraw(surface: HTMLElement, draw: () => void): () => void {
  const view = surface.ownerDocument.defaultView!;
  let frame = 0, stopped = false;
  const schedule = () => {
    if (stopped || frame) return;
    frame = view.requestAnimationFrame(() => {
      frame = 0;
      if (stopped || !surface.isConnected) return;
      const { display, visibility } = view.getComputedStyle(surface);
      const { width, height } = surface.getBoundingClientRect();
      if (display === 'none' || visibility === 'hidden' || visibility === 'collapse' || width <= 0 || height <= 0) return;
      stop();
      draw();
    });
  };
  const mutations = view.MutationObserver && new view.MutationObserver(schedule);
  const resize = view.ResizeObserver && new view.ResizeObserver(schedule);
  const stop = () => {
    if (stopped) return;
    stopped = true;
    mutations?.disconnect();
    resize?.disconnect();
    view.removeEventListener('resize', schedule);
    if (frame) view.cancelAnimationFrame(frame);
  };
  // Watching only the bind element misses inherited visibility. Observe the
  // short ancestor chain (across the viewer shadow root), not every slide.
  if (mutations) {
    for (let node: Element | null = surface; node; ) {
      mutations.observe(node, { attributes: true, attributeFilter: [
        'class', 'style', 'hidden', 'data-pptx-playback-hidden', 'data-pptx-static-hidden',
      ] });
      node = node.parentElement || (node.getRootNode() as ShadowRoot).host || null;
    }
  }
  resize?.observe(surface);
  view.addEventListener('resize', schedule);
  schedule();
  return stop;
}

// Keep the optional Billboard layout engine out of text-only previews and
// custom chart renderers. All DOM writes stay after the owner's recycle check.
export function renderBillboardChart(
  payload: NonNullable<PptxChartMessage['data']>,
  chartTarget: HTMLElement,
  { billboard, d3Format }: PptxChartLibraries,
  notifyChartReady: (target: HTMLElement) => void,
) {
  if (!payload.chartType || !payload.chartData) return;
  const bb = billboard.default || billboard;
  const { area, bar, line, pie, donut, scatter } = billboard;
  // Billboard 4 exposes grid focus as a separately registered ESM module.
  // Bundled or custom loaders may already provide it without this export.
  if (typeof billboard.grid === 'function') {
    billboard.grid();
  }
  const chart: Record<string, any> = {
    // A selector makes Billboard query the main document. That misses chart
    // placeholders inside the viewer Shadow DOM and makes it fall back to body.
    bindto: chartTarget,
    // Keep lazy rendering, but never leave a library-owned observer alive
    // after this viewer has recycled an unrendered slide.
    render: { observe: false },
    // The slide timeline owns animation. Billboard's default interpolation can
    // be interrupted by the size correction and leave axes between positions.
    transition: { duration: 0 },
  };
  const chartData = payload.chartData;
  const axis = {
    x: {
      tick: {
        format(index: number) {
          return chartData[0]?.xlabels?.[index] ?? index;
        },
      },
    },
  };

  // Project 3D groups for the 2D adapter only. Custom renderers retain
  // the original family, series order, depth and camera metadata.
  const flat: Partial<Record<PptxChartType, PptxChartType>> = {
    bar3DChart: 'barChart', line3DChart: 'lineChart', area3DChart: 'areaChart',
  };
  let model = payload.chartModel;
  if (model?.groups.some(group => flat[group.chartType])) {
    model = { ...model, groups: model.groups.map(group => ({
      ...group, chartType: flat[group.chartType] ?? group.chartType,
    })) };
    payload = { ...payload, chartModel: model,
      chartType: model.groups.length > 1 ? 'comboChart' : model.groups[0].chartType };
  }
  const chartType = payload.chartType;
  if (!chartType) return;
  const cartesian = model ? createPptxCartesianChart(model, billboard) : null;
  if (cartesian) Object.assign(chart, cartesian);
  else switch (payload.chartType) {
    case 'doughnutChart': {
      const series = chartData[0];
      const columns: Array<[string, number]> = [];
      const names: Record<string, string> = {};
      const colors: Record<string, string> = {};
      for (const [index, point] of (series?.values || []).entries()) {
        // Keep one library id per indexed point, not per label. Duplicate/empty
        // labels are valid and must never merge sectors. Null is not zero.
        if (typeof point.y !== 'number' || !Number.isFinite(point.y) || point.y === 0) continue;
        const id = `point-${index}`;
        columns.push([id, Math.abs(point.y)]);
        names[id] = String(series.xlabels?.[index] ?? point.x ?? index);
        const fill = payload.chartOptions?.series?.[0]?.points?.[point.x] ?? payload.chartOptions?.series?.[0]?.color;
        if (fill && /^(?:#[\da-f]{6}(?:[\da-f]{2})?|transparent)$/i.test(fill)) colors[id] = fill;
      }
      const hole = payload.chartOptions?.holeSize;
      const holeRatio = (typeof hole === 'number' && Number.isFinite(hole) && hole >= 10 && hole <= 90 ? hole : 50) / 100;
      const angle = payload.chartOptions?.firstSliceAngle;
      let adjustingWidth = false;
      Object.assign(chart, {
        data: { columns, names, colors, type: donut(), order: null },
        donut: {
          startingAngle: typeof angle === 'number' && Number.isFinite(angle) ? angle * Math.PI / 180 : 0,
          expand: false,
          label: { show: false },
        },
        onrendered(this: any) {
          // Billboard accepts an absolute ring width, while DrawingML specifies
          // a ratio. Read its finished SVG geometry and update through the public
          // config API. This also tracks library resize without private state or
          // assumptions about legend/font layout. The re-entrancy guard bounds
          // the corrective redraw to one pass per changed radius.
          if (adjustingWidth || typeof this.config !== 'function') return;
          let radius = 0;
          for (const arc of chartTarget.querySelectorAll<SVGPathElement>('.bb-arc')) {
            const match = /[Aa]([\d.+eE-]+)[ ,]+([\d.+eE-]+)/.exec(arc.getAttribute('d') || '');
            if (match) radius = Math.max(radius, Number(match[1]));
          }
          if (!(radius > 0) || !Number.isFinite(radius)) return;
          const width = radius * (1 - holeRatio);
          if (Math.abs(Number(this.config('donut.width')) - width) <= 0.01) return;
          adjustingWidth = true;
          try { this.config('donut.width', width, true); } finally { adjustingWidth = false; }
        },
      });
      break;
    }
    case 'lineChart':
      Object.assign(chart, {
        data: {
          columns: chartData.map((item: any) => [item.key, ...item.values.map(({ y }: any) => y)]),
          type: line(),
        },
        axis,
        interaction: { enabled: true },
      });
      break;
    case 'barChart':
      Object.assign(chart, {
        data: {
          columns: chartData.map((item: any) => [item.key, ...item.values.map(({ y }: any) => y)]),
          type: bar(),
        },
        axis: {
          rotated: payload.barDirection === 'bar',
          x: {
            tick: {
              multiline: true,
              format(index: number) {
                return chartData[0]?.xlabels?.[index] ?? index;
              },
            },
          },
        },
      });
      break;
    case 'pieChart':
    case 'pie3DChart':
      Object.assign(chart, {
        data: {
          columns: Object.values(chartData[0]?.xlabels || {}).map((value, index) => [
            value,
            chartData[0]?.values?.[index]?.y,
          ]),
          type: pie(),
        },
      });
      break;
    case 'areaChart':
      Object.assign(chart, {
        data: {
          columns: chartData.map((item: any) => [item.key, ...item.values.map(({ y }: any) => y)]),
          type: area(),
        },
        axis,
        interaction: { enabled: true },
      });
      break;
    case 'scatterChart':
      Object.assign(chart, {
        data: {
          xs: { y: 'x' },
          columns: chartData.map((item: any, index: number) => [index ? 'y' : 'x', ...item]),
          type: scatter(),
        },
        axis: {
          x: {
            label: 'X',
            showDist: true,
            tick: {
              format: d3Format.format('.02f'),
            },
          },
          y: {
            label: 'Y',
            showDist: true,
            tick: {
              format: d3Format.format('.02f'),
            },
          },
        },
      });
      break;
    default:
      return;
  }

  if (chart.data) {
    const options = payload.chartOptions;
    if (options?.legend) {
      chart.legend = {
        show: options.legend.show !== false,
        position: options.legend.position === 'b' ? 'bottom' : 'right',
        // The chart library cannot measure an empty SVG text node. Use an
        // invisible measuring character only in legend presentation; names and
        // tooltip data still retain the document's actual empty string.
        format: (label: string) => label === '' ? '\u200b' : label,
      };
    }
    if (!cartesian && ['barChart', 'areaChart', 'lineChart'].includes(chartType)) {
      // Distinct series can legitimately share a display name. Billboard groups
      // by id, so disambiguate only duplicate ids and preserve authored labels.
      const used = new Set<string>();
      const reserved = new Set<string>(chart.data.columns.map((column: any[]) => String(column[0])));
      const names: Record<string, string> = {};
      chart.data.columns.forEach((column: any[], index: number) => {
        const label = String(column[0]);
        let id = label;
        if (used.has(id)) {
          id = `pptx-series-${index}`;
          while (reserved.has(id) || used.has(id)) id += '-';
          column[0] = id;
        }
        used.add(id);
        Object.defineProperty(names, id, { value: label, enumerable: true });
      });
      chart.data.names = names;
      if (options?.grouping === 'stacked' || options?.grouping === 'percentStacked') {
        chart.data.groups = [chart.data.columns.map((column: any[]) => column[0])];
        if (options.grouping === 'percentStacked') chart.data.stack = { normalize: true };
        chart.data.order = null;
      }
      const colors: Record<string, string> = {};
      chartData.forEach((item: any, index: number) => {
        const fill = options?.series?.[index]?.color;
        if (fill && /^(?:#[\da-f]{6}(?:[\da-f]{2})?|transparent)$/i.test(fill)) Object.defineProperty(colors, String(chart.data.columns[index][0]), { value: fill, enumerable: true });
      });
      if (Object.keys(colors).length) chart.data.colors = colors;
    }
    // Label text is not a series identity. Assign bounded numeric classes
    // after the real chart columns (including missing slices) are known.
    const hasTimeline = chartTarget.hasAttribute('data-pptx-playback-id');
    if (hasTimeline) {
      const sectors = ['doughnutChart', 'pieChart', 'pie3DChart'].includes(chartType);
      const columns = chart.data.columns.filter(([id]: [string]) => id !== chart.data.x);
      chart.data.classes = Object.fromEntries(columns.map(([id]: [string], index: number) => {
        const slice = payload.chartType === 'doughnutChart' && /^point-\d+$/.test(id) ? Number(id.slice(6)) : index;
        return [id, sectors ? 'fv-c' + slice : 'fv-s' + index];
      }));
    }
    // Billboard resets the bind target's position to relative. Keep DrawingML
    // placement on the outer frame; only let the library own its inner surface.
    const surface = chartTarget.ownerDocument.createElement('div');
    surface.className = 'pptx-chart-surface';
    surface.style.cssText = 'width:100%;height:100%;min-width:0;min-height:0;flex:1 1 auto';
    chartTarget.replaceChildren(surface);
    chart.bindto = surface;
    const legend = createPptxChartLegend(surface, chart, options?.legend,
      mergePptxChartFonts(payload.chartModel?.font, options?.legend?.font));
    const fontStyle = stylePptxChartText(surface, payload.chartModel, chart, payload.chartOptions?.legend?.font);
    const textPlugin = createPptxChartTextPlugin(surface);
    if (textPlugin) {
      chart.plugins = [...(chart.plugins || []), textPlugin];
      // Billboard's maximum-tick layout otherwise reads viewport rectangles.
      // Supply logical glyph sizes before it computes axis margins.
      if (chart.axis) chart.axis.evalTextSize = textPlugin.evalTextSize;
    }
    // DrawingML fixes the chart's size in slide coordinates. Billboard's
    // automatic measurement uses transformed screen rectangles (or a visible
    // ancestor for hidden slides), which applies presentation scaling twice.
    // Keep fractional authored dimensions; the viewer scales the whole slide.
    const logicalSize = [chartTarget.style?.width || '', chartTarget.style?.height || '']
      .map(value => /^\d+(?:\.\d+)?px$/.test(value) ? Number.parseFloat(value) : NaN);
    if (logicalSize.every(value => Number.isFinite(value) && value > 0)) {
      const plotSize = legend?.size();
      chart.size = plotSize && plotSize.width > 0 && plotSize.height > 0 ? plotSize : { width: logicalSize[0], height: logicalSize[1] };
      chart.resize = { auto: false };
      // An inner manual layout is measured from the entire chart frame. A
      // separate title/legend already consumes space in the automatic layout.
      const box = model?.plot;
      if (cartesian && box && !model?.title && options?.legend?.show === false) {
        const { width, height } = chart.size;
        const rotated = chart.axis.rotated;
        // Billboard reserves 4px above vertical plots and 1–2px at hidden axes.
        chart.padding = {
          left: box.x * width,
          top: Math.max(0, box.y * height - (rotated ? 0 : 4)),
          right: Math.max(0, (1 - box.x - box.width) * width - (rotated ? 2 : chart.axis.y2?.show ? 0 : 1)),
          bottom: Math.max(0, (1 - box.y - box.height) * height - (rotated && !chart.axis.y.show ? 1 : 0)),
        };
      }
    }
    let instance: { destroy?: () => void; flush?: () => void } | undefined;
    let cancelFirstDraw: (() => void) | undefined, disposed = false;
    const destroy = () => {
      if (disposed) return;
      disposed = true;
      cancelFirstDraw?.();
      try {
        legend?.destroy();
      } finally {
        try { instance?.destroy?.(); } finally { surface.remove(); fontStyle?.remove(); }
      }
    };
    try {
      instance = bb.generate(chart);
      const ready = () => {
        legend?.bind(instance);
        notifyChartReady(chartTarget);
      };
      if (instance?.flush && !surface.querySelector('svg') && surface.ownerDocument.defaultView) {
        cancelFirstDraw = waitForPptxChartFirstDraw(surface, () => {
          if (disposed) return;
          instance!.flush!();
          // The player consumes this event once to bind series/point cues.
          if (!disposed && surface.querySelector('svg')) ready();
        });
      } else ready();
      return { destroy };
    } catch (error) {
      destroy();
      throw error;
    }
  }
}
