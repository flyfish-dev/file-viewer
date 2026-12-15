import type { PptxChartMessage as ChartMessage, PptxChartRenderer } from './chart-types';

type ChartHandle = {
  destroy?: () => void;
};

export type PptxChartLibraries = {
  billboard: any;
  d3Format: typeof import('d3-format');
};

export type PptxChartLibraryLoader = () => Promise<PptxChartLibraries>;

let chartLibraryLoader: PptxChartLibraryLoader | null = null;
let chartRenderer: PptxChartRenderer | null = null;

/** Register a renderer receiving the preserved Worker model, without reopening the ZIP. */
export const registerPptxChartRenderer = (renderer: PptxChartRenderer | null) => {
  chartRenderer = renderer;
};

export const registerPptxChartLibraryLoader = (
  loader: PptxChartLibraryLoader | null
) => {
  chartLibraryLoader = loader;
};

export type PptxPostProcessingHandle = {
  destroy: () => void;
};

const asChartQueue = (charts: any): ChartMessage[] => {
  return Array.isArray(charts?.MsgQueue) ? charts.MsgQueue : [];
};

// A windowed slide sees the whole deck's queue. Traverse only its own subtree
// once, keeping the first match even for duplicate or selector-unsafe IDs.
const indexChartTargets = (root: ParentNode) => {
  const targets = new Map<string, HTMLElement>();
  if ('id' in root && typeof root.id === 'string') targets.set(root.id, root as HTMLElement);
  root.querySelectorAll<HTMLElement>('[id]').forEach(element => {
    if (!targets.has(element.id)) targets.set(element.id, element);
  });
  return targets;
};

export const findPptxChartTarget = (root: ParentNode, chartID: string) =>
  indexChartTargets(root).get(chartID) ?? null;

function notifyChartReady(target: HTMLElement) {
  if (!target.hasAttribute('data-pptx-playback-id')) return;
  const doc = target.ownerDocument;
  const view = doc.defaultView;
  // Detached HTML documents have no window. Use their own DOM realm even then.
  const event = view ? new view.Event('pptxchartready') : doc.createEvent('Event');
  if (!view) event.initEvent('pptxchartready', false, false);
  target.dispatchEvent(event);
}

const formatEastAsianNumber = (index: number): string => {
  const digits = '零一二三四五六七八九';
  const units: readonly (readonly [number, string])[] = [[1000, '千'], [100, '百'], [10, '十'], [1, '']];
  const group = (value: number, omitLeadingOne = true) => {
    let label = '';
    let gap = false;
    for (const [place, unit] of units) {
      const digit = Math.floor(value / place);
      value %= place;
      if (digit) {
        if (gap) label += digits[0];
        label += (place === 10 && digit === 1 && !label && omitLeadingOne ? '' : digits[digit]) + unit;
        gap = false;
      } else if (label && value) gap = true;
    }
    return label;
  };
  if (index < 10000) return group(index);
  const remainder = index % 10000;
  return digits[Math.floor(index / 10000)] + '万' +
    (remainder ? (remainder < 1000 ? digits[0] : '') + group(remainder, false) : '');
};

/** DrawingML numbering, including the authored suffix punctuation. */
export const getNumericBulletText = (type: string, index: number) => {
  if (!Number.isInteger(index) || index < 1 || index > 32767) {
    return String(index);
  }
  if (type === 'ea1JpnChsDbPeriod') {
    return `${formatEastAsianNumber(index)}． `;
  }
  const match = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain)$/.exec(type);
  if (!match) {
    return String(index);
  }
  let label = String(index);
  if (match[1].startsWith('alpha')) {
    label = '';
    for (let remaining = index; remaining > 0; remaining = Math.floor((remaining - 1) / 26)) {
      label = String.fromCharCode(65 + (remaining - 1) % 26) + label;
    }
  } else if (match[1].startsWith('roman')) {
    label = '';
    let remaining = index;
    const digits: readonly (readonly [number, string])[] = [
      [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
      [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
    ];
    for (const [value, symbol] of digits) {
      label += symbol.repeat(Math.floor(remaining / value));
      remaining %= value;
    }
  }
  if (match[1].endsWith('Lc')) label = label.toLowerCase();
  switch (match[2]) {
    case 'Period': return `${label}. `;
    case 'ParenR': return `${label}) `;
    case 'ParenBoth': return `(${label}) `;
    default: return label;
  }
};

const restoreNumericBullets = (root: ParentNode) => {
  const scopes = [
    ...Array.from(root.querySelectorAll('.block')),
    ...Array.from(root.querySelectorAll('table td')),
  ];

  for (const scope of scopes) {
    const bullets = Array.from(scope.querySelectorAll<HTMLElement>('.numeric-bullet-style'));
    const counters = new Map<string, number>();

    for (const bullet of bullets) {
      const type = String(bullet.dataset.bulltname || 'arabicPeriod');
      const level = String(bullet.dataset.bulltlvl || '0');
      const key = `${level}:${type}`;
      const startAt = Number(bullet.dataset.bulltstartat);
      const nextIndex = Number.isInteger(startAt) && startAt >= 1 && startAt <= 32767
        ? startAt
        : (counters.get(key) || 0) + 1;
      counters.set(key, nextIndex);
      bullet.textContent = getNumericBulletText(type, nextIndex);
    }
  }
};

const TEXT_FIT_MIN_SCALE = 0.7;
const TEXT_FIT_MAX_PASSES = 8;
const TEXT_FIT_TOLERANCE = 1;

type ScalableStyleProperty =
  | 'fontSize'
  | 'lineHeight'
  | 'marginTop'
  | 'marginBottom'
  | 'marginLeft'
  | 'marginRight'
  | 'paddingTop'
  | 'paddingBottom'
  | 'paddingLeft'
  | 'paddingRight';

const getFitDataKey = (property: ScalableStyleProperty) =>
  `pptxFit${property.charAt(0).toUpperCase()}${property.slice(1)}`;

const readOriginalPx = (
  element: HTMLElement,
  property: ScalableStyleProperty,
  computed = getComputedStyle(element),
) => {
  const key = getFitDataKey(property);
  const existing = Number(element.dataset[key]);
  if (Number.isFinite(existing) && existing > 0) {
    return existing;
  }

  const value = parseFloat(computed[property]);
  if (!Number.isFinite(value) || value <= 0) {
    return undefined;
  }

  element.dataset[key] = String(value);
  return value;
};

const setScaledPx = (
  element: HTMLElement,
  property: ScalableStyleProperty,
  scale: number,
  computed = getComputedStyle(element),
) => {
  const original = readOriginalPx(element, property, computed);
  if (original === undefined) {
    return;
  }

  element.style[property] = `${original * scale}px`;
};

const collectTextFitElements = (block: HTMLElement) => {
  const elements = new Set<HTMLElement>();

  block.querySelectorAll<HTMLElement>('.text-block, .numeric-bullet-style').forEach(element => {
    elements.add(element);
  });

  block.querySelectorAll<HTMLElement>('.slide-prgrph').forEach(paragraph => {
    Array.from(paragraph.children).forEach(child => {
      if (!(child instanceof HTMLElement) || child.querySelector('.text-block')) {
        return;
      }

      const computed = getComputedStyle(child);
      const fontSize = parseFloat(computed.fontSize);
      if (Number.isFinite(fontSize) && fontSize > 0) {
        elements.add(child);
      }
    });
  });

  return elements;
};

const applyTextFitScale = (block: HTMLElement, scale: number) => {
  block.dataset.pptxTextFitScale = String(scale);

  for (const element of collectTextFitElements(block)) {
    const computed = getComputedStyle(element);
    setScaledPx(element, 'fontSize', scale, computed);
    setScaledPx(element, 'lineHeight', scale, computed);
    setScaledPx(element, 'paddingLeft', scale, computed);
    setScaledPx(element, 'paddingRight', scale, computed);
  }

  block.querySelectorAll<HTMLElement>('.slide-prgrph').forEach(paragraph => {
    const computed = getComputedStyle(paragraph);
    setScaledPx(paragraph, 'lineHeight', scale, computed);
    setScaledPx(paragraph, 'marginTop', scale, computed);
    setScaledPx(paragraph, 'marginBottom', scale, computed);
    setScaledPx(paragraph, 'paddingTop', scale, computed);
    setScaledPx(paragraph, 'paddingBottom', scale, computed);
  });

  block.querySelectorAll<HTMLElement>('.slide-prgrph > *').forEach(child => {
    const computed = getComputedStyle(child);
    setScaledPx(child, 'marginLeft', scale, computed);
    setScaledPx(child, 'marginRight', scale, computed);
    setScaledPx(child, 'paddingLeft', scale, computed);
    setScaledPx(child, 'paddingRight', scale, computed);
  });
};

const hasTextOverflow = (block: HTMLElement, fitWidth = true) =>
  block.scrollHeight > block.clientHeight + TEXT_FIT_TOLERANCE ||
  (fitWidth && block.scrollWidth > block.clientWidth + TEXT_FIT_TOLERANCE);

const fitOverflowingTextBlock = (block: HTMLElement, fitWidth = true) => {
  // noAutofit/spAutoFit preserve authored typography. Only normal AutoFit may
  // shrink text; unmarked legacy/table content retains its existing policy.
  const mode = block.dataset.pptxAutofit;
  if (mode && mode !== 'normal') return;
  if (block.dataset.pptxWrap === 'none') fitWidth = false;
  if (!block.querySelector('.text-block') || block.clientWidth <= 0 || block.clientHeight <= 0) {
    return;
  }

  let scale = Number(block.dataset.pptxTextFitScale) || 1;
  if (!hasTextOverflow(block, fitWidth)) {
    return;
  }

  for (let pass = 0; pass < TEXT_FIT_MAX_PASSES && hasTextOverflow(block, fitWidth); pass += 1) {
    const heightRatio = block.scrollHeight > 0
      ? Math.min(1, block.clientHeight / block.scrollHeight)
      : 1;
    const widthRatio = fitWidth && block.scrollWidth > 0
      ? Math.min(1, block.clientWidth / block.scrollWidth)
      : 1;
    const ratio = Math.min(heightRatio, widthRatio, 0.98);
    const nextScale = Math.max(TEXT_FIT_MIN_SCALE, scale * Math.max(ratio, 0.95));

    if (nextScale >= scale - 0.002) {
      scale = Math.max(TEXT_FIT_MIN_SCALE, scale * 0.97);
    } else {
      scale = nextScale;
    }

    applyTextFitScale(block, scale);

    if (scale <= TEXT_FIT_MIN_SCALE && hasTextOverflow(block, fitWidth)) {
      break;
    }
  }
};

const fitOverflowingTextBlocks = (root: ParentNode) => {
  root
    .querySelectorAll<HTMLElement>('.slide div.content, .slide div.content-rtl')
    .forEach(block => fitOverflowingTextBlock(block));
  root
    .querySelectorAll<HTMLElement>('.slide .pptx-table-cell-content')
    .forEach(block => fitOverflowingTextBlock(block, false));
};

type ChartRuntime = [PptxChartLibraries, typeof import('./chart-runtime.js')];
const loadChartAdapter = () => import('./chart-runtime.js');

const renderChart = async (
  message: ChartMessage, root: ParentNode, chartTarget: HTMLElement, load: (() => Promise<ChartRuntime>) | null,
) => {
  const payload = message.data;
  if (!payload?.chartID || !payload.chartType || !payload.chartData) {
    return;
  }

  if (chartRenderer && payload.chartModel) {
    const handle = await chartRenderer(payload.chartModel, chartTarget);
    if (root.contains(chartTarget)) notifyChartReady(chartTarget);
    return handle;
  }

  if (payload.chartModel && ['radarChart', 'bubbleChart', 'stockChart'].includes(payload.chartType)) {
    const { renderSpecialChart } = await loadChartAdapter();
    if (!root.contains(chartTarget)) return;
    const handle = renderSpecialChart(payload.chartModel, chartTarget);
    if (handle) notifyChartReady(chartTarget);
    return handle;
  }

  if (!load) {
    chartTarget.dataset.fileViewerMissingCapability = 'pptx-charts';
    chartTarget.setAttribute(
      'title',
      'PPTX chart rendering requires @file-viewer/capability-pptx-charts. Run `npx file-viewer-cli add pptx-charts --write`, then `npx file-viewer-cli install --yes`.'
    );
    console.warn(
      '[file-viewer] PPTX chart rendering requires @file-viewer/capability-pptx-charts. Run `npx file-viewer-cli add pptx-charts --write`, then `npx file-viewer-cli install --yes`.'
    );
    return;
  }
  const [libraries, { renderBillboardChart }] = await load();
  // A slide may have been recycled while the optional capability loaded.
  if (!root.contains(chartTarget)) return;
  return renderBillboardChart(payload, chartTarget, libraries, notifyChartReady);
};

export const renderPptxPostProcessing = async (
  charts: unknown,
  root: ParentNode,
): Promise<PptxPostProcessingHandle> => {
  restoreNumericBullets(root);
  fitOverflowingTextBlocks(root);

  const queue = asChartQueue(charts);
  const chartInstances: ChartHandle[] = [];

  if (queue.length) {
    const targets = indexChartTargets(root);
    const loader = chartLibraryLoader;
    // Start the adapter and libraries together, once, on the first matching target.
    let runtime: Promise<ChartRuntime> | undefined;
    const load = loader && (() => runtime ??= Promise.all([loader(), loadChartAdapter()]));
    const pending = [];
    for (const message of queue) {
      const id = message?.data?.chartID;
      const target = id && targets.get(id);
      if (target) pending.push(renderChart(message, root, target, load));
    }
    const results = await Promise.allSettled(pending);
    for (const result of results) {
      if (result.status === 'fulfilled') {
        if (result.value) {
          chartInstances.push(result.value);
        }
      } else {
        console.warn('PPTX chart rendering skipped:', result.reason);
      }
    }
  }

  let destroyed = false;
  return {
    destroy() {
      if (destroyed) {
        return;
      }
      destroyed = true;
      for (const chart of chartInstances) {
        try {
          chart.destroy?.();
        } catch {
          // The DOM may already be detached during framework unmount.
        }
      }
      chartInstances.length = 0;
    },
  };
};
