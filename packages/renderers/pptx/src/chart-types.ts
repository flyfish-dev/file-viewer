/** Serializable DrawingML metadata carried by the actual PPTX Worker. */
export type PptxChartType = 'lineChart' | 'barChart' | 'areaChart' | 'scatterChart' |
  'pieChart' | 'pie3DChart' | 'doughnutChart' | 'radarChart' | 'bubbleChart' |
  'line3DChart' | 'bar3DChart' | 'area3DChart' | 'stockChart';

export interface PptxChartFont {
  family?: string;
  eastAsianFamily?: string;
  complexScriptFamily?: string;
  sizePt?: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
}

export interface PptxChartLabels {
  font?: PptxChartFont;
  showValue?: boolean;
  showCategory?: boolean;
  showSeries?: boolean;
  showPercent?: boolean;
  deleted?: boolean;
  position?: string;
  offsetX?: number;
  offsetY?: number;
  formatCode?: string;
  sourceLinked?: boolean;
  points?: Record<string, PptxChartLabels>;
}

interface PptxChartStroke { color?: string; width?: number }

export interface PptxChartOptions {
  radarStyle?: 'standard' | 'marker' | 'filled';
  bubbleScale?: number;
  showNegativeBubbles?: boolean;
  sizeRepresents?: 'area' | 'w';
  gapDepth?: number;
  shape?: string;
  grouping?: 'standard' | 'clustered' | 'stacked' | 'percentStacked';
  holeSize?: number;
  firstSliceAngle?: number;
  gapWidth?: number;
  overlap?: number;
  legend?: { show?: boolean; position?: string; overlay?: boolean; font?: PptxChartFont };
  labels?: PptxChartLabels;
  series?: Array<{
    color?: string; points?: Record<string, string>; labels?: PptxChartLabels;
    stroke?: PptxChartStroke; markerSize?: number;
    invertIfNegative?: boolean; pointInversions?: Record<string, boolean>;
  }>;
}

export interface PptxChartSeries {
  key: string | number;
  values: Array<{ x: string | number | null; y: number | null; size?: number | null }>;
  xlabels: Record<string, string | number>;
  /** Original indexed hierarchy, from innermost to outermost category level. */
  categoryLevels?: Array<Record<string, string>>;
}

export interface PptxChartAxis {
  id: string;
  kind: 'category' | 'value' | 'date' | 'series';
  position?: 'l' | 'r' | 't' | 'b';
  deleted: boolean;
  reversed: boolean;
  min?: number;
  max?: number;
  logBase?: number;
  crossAxisId?: string;
  crosses?: 'autoZero' | 'min' | 'max';
  crossesAt?: number;
  numberFormat?: { code: string; sourceLinked?: boolean };
  title?: string;
  majorGridlines: boolean;
  labelRotation?: number;
  tickPosition?: 'low' | 'high' | 'nextTo' | 'none';
  hideTicks?: boolean;
  stroke?: PptxChartStroke;
  midCategory?: boolean;
  font?: PptxChartFont;
}

export interface PptxChartGroup {
  chartType: PptxChartType;
  barDirection?: 'bar' | 'col';
  axisIds: string[];
  series: PptxChartSeries[];
  options: PptxChartOptions;
}

export interface PptxChartModel {
  plot?: { x: number; y: number; width: number; height: number };
  view3D?: { rotX?: number; rotY?: number; perspective?: number; depthPercent?: number; rightAngleAxes?: boolean };
  schemaVersion: 1;
  groups: PptxChartGroup[];
  axes: PptxChartAxis[];
  title?: string;
  font?: PptxChartFont;
}

export interface PptxChartMessage {
  type?: string;
  data?: {
    chartID?: string;
    chartType?: PptxChartType | 'comboChart';
    barDirection?: string;
    chartData?: any;
    chartOptions?: PptxChartOptions;
    chartModel?: PptxChartModel;
  };
}

export interface PptxChartCollection {
  MsgQueue: PptxChartMessage[];
  isDone?: boolean;
}

export type PptxChartRenderer = (
  model: PptxChartModel,
  target: HTMLElement,
) => { destroy?: () => void } | void | Promise<{ destroy?: () => void } | void>;
