import type { PptxChartLibraries } from '@file-viewer/pptx'
import bb, { area, bar, donut, grid, line, pie, scatter } from 'billboard.js'
import * as d3Format from 'd3-format'

// Keep the chart types used by the native renderer, including mixed axes.
// Loading this module does not change a custom renderer registered by the host.
export const libraries: PptxChartLibraries = {
  billboard: { default: bb, area, bar, donut, grid, line, pie, scatter },
  d3Format
}
