import type {
  Align,
  CellHeaderStyleMethod,
  CellStyleMethod,
  Column,
  ConfigType,
  SpanMethod,
  VerticalAlign
} from 'e-virt-table'
import tinycolor from 'tinycolor2'
import type { FileViewerSpreadsheetOptions } from '@file-viewer/core'
import type { SheetCellMetadata, SheetComment, SheetModel, SheetRichTextRun } from './worker/type.js'
import {
  displayCellKey,
  getDataKey,
  getRowState,
  INDEX_COLUMN_KEY,
  ROW_KEY_FIELD,
  type CellBorderCache,
  type CellStyleCache,
  type SheetDefaults,
  type VirtualRow,
  type VirtualSheetState,
  RowState
} from './state.js'

export const INDEX_COLUMN_WIDTH = 68
export const SPREADSHEET_MIN_ZOOM = 0.25
export const SPREADSHEET_MAX_ZOOM = 2.5
const TABLE_FONT_FAMILY = 'Aptos, Calibri, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
const TABLE_FONT_SIZE = 11 * 96 / 72
const MIN_RENDERABLE_ROW_HEIGHT = 8
const HIDDEN_ROW_HEIGHT = 0.1
const CELL_PADDING = 2
const CELL_LINE_HEIGHT = 1.2
export const HEADER_HEIGHT = 34
export const RESIZABLE_COLUMN_MIN_WIDTH = 40
export const RESIZABLE_ROW_MIN_HEIGHT = 18
const EXCEL_HEADER_BG = '#f3f3f3'
const EXCEL_HEADER_TEXT = '#5f6368'
const EXCEL_GRID = '#d7dbe0'
const EXCEL_DARK_HEADER_BG = '#1f2937'
const EXCEL_DARK_HEADER_TEXT = '#cbd5e1'
const EXCEL_DARK_GRID = '#374151'
const EXCEL_DARK_BODY_BG = '#111827'
const EXCEL_DARK_BODY_TEXT = '#e5e7eb'
const EXCEL_GREEN = '#21a366'
const EXCEL_GREEN_SOFT = 'rgba(33, 163, 102, 0.1)'
const DATA_AREA_MIN_COL_INDEX = 1
const _BORDER_SIDE_KEYS = ['Top', 'Right', 'Bottom', 'Left'] as const
const DEFAULT_BORDER_COLOR = '#000000'
const BORDER_STYLE_PRIORITY: Record<string, number> = {
  double: 8,
  solid: 7,
  dashed: 5,
  dotted: 4
}

const HEADER_FONT = `bold 12px ${TABLE_FONT_FAMILY}`
const BODY_FONT = `${TABLE_FONT_SIZE}px ${TABLE_FONT_FAMILY}`
const MAX_OVERFLOW_SCAN_COLS = 32
const MIN_SCROLLABLE_PANE_WIDTH = 24
const VERTICAL_SCROLLBAR_TRACK_WIDTH = 14
interface TableConfigOptions {
  hostHeight: number
  darkMode?: boolean
  resizableColumns?: boolean
  resizableRows?: boolean
  comments?: SheetComment[]
  showComment?: (comment: SheetComment, anchor: HTMLElement, focus?: boolean) => void
  commentLabel?: (comment: SheetComment) => string
  copySelection?: (params: SpreadsheetCopyParams) => void
  searchCell?: (row: number, col: number) => 'active' | 'match' | undefined
  getRowPosition?: (row: number) => { top: number; bottom: number } | undefined
  getFrozenRowCount?: () => number
  requestMergeAnchor?: (row: number) => void
  sheetDefaults: SheetDefaults
  virtualState: VirtualSheetState
  zoomScale?: number
}

interface SpreadsheetCopyParams {
  focusCell?: unknown
  data: unknown
  xArr: number[]
  yArr: number[]
}

interface TextOverflowLayout {
  left: number
  width: number
  top?: number
  height?: number
}

interface TextOverflowMirror {
  value: unknown
  style: CellStyleCache
  overflowLayout: TextOverflowLayout
}

let measureCanvas: HTMLCanvasElement | undefined
const textWidthCache = new Map<string, number>()

const normalizeZoomScale = (scale = 1) => {
  return Number.isFinite(scale)
    ? Math.min(SPREADSHEET_MAX_ZOOM, Math.max(SPREADSHEET_MIN_ZOOM, scale))
    : 1
}

const scaleNumber = (value: number, zoomScale: number) => {
  return Math.max(1, Math.round(value * normalizeZoomScale(zoomScale)))
}

const scaleFont = (font: string | undefined, zoomScale: number) => {
  if (!font) {
    return font
  }
  const normalizedScale = normalizeZoomScale(zoomScale)
  return font.replace(/(\d+(?:\.\d+)?)px/g, (_, size: string) => {
    return `${Number(size) * normalizedScale}px`
  })
}

const scaleBorder = (border: CellBorderCache | undefined, zoomScale: number) => {
  if (!border) {
    return undefined
  }
  return {
    ...border,
    width: Math.max(0.5, border.width * normalizeZoomScale(zoomScale))
  }
}

const scaleRichText = (runs: SheetRichTextRun[] | undefined, zoomScale: number) => {
  if (!runs?.length) {
    return undefined
  }
  const normalizedScale = normalizeZoomScale(zoomScale)
  return runs.map(run => ({
    ...run,
    ...(run.fontSize ? { fontSize: run.fontSize * normalizedScale } : {})
  }))
}

const scaleCellStyle = (style: CellStyleCache | undefined, zoomScale: number) => {
  if (!style) {
    return undefined
  }
  return {
    ...style,
    font: scaleFont(style.font, zoomScale),
    richText: scaleRichText(style.richText, zoomScale),
    borderTop: scaleBorder(style.borderTop, zoomScale),
    borderRight: scaleBorder(style.borderRight, zoomScale),
    borderBottom: scaleBorder(style.borderBottom, zoomScale),
    borderLeft: scaleBorder(style.borderLeft, zoomScale)
  }
}

const getHeaderFont = (zoomScale: number) => scaleFont(HEADER_FONT, zoomScale) || HEADER_FONT
const getBodyFont = (zoomScale: number) => scaleFont(BODY_FONT, zoomScale) || BODY_FONT

const getIndexCellStyle = (zoomScale: number, darkMode = false): CellStyleCache => ({
  backgroundColor: darkMode ? EXCEL_DARK_HEADER_BG : EXCEL_HEADER_BG,
  color: darkMode ? EXCEL_DARK_HEADER_TEXT : EXCEL_HEADER_TEXT,
  font: getHeaderFont(zoomScale)
})

const getLoadingCellStyle = (zoomScale: number, darkMode = false): CellStyleCache => ({
  backgroundColor: darkMode ? '#18212f' : '#f4f7f9',
  color: darkMode ? '#94a3b8' : '#73808d',
  font: scaleFont(`italic ${TABLE_FONT_SIZE}px ${TABLE_FONT_FAMILY}`, zoomScale)
})

const cloneColumns = (columns: Column[]): Column[] => {
  return columns.map(column => ({
    ...column,
    ...(column.children?.length ? { children: cloneColumns(column.children) } : {})
  }))
}

const CSS_GENERIC_FONT_FAMILIES = new Set([
  'caption',
  'cursive',
  'emoji',
  'fangsong',
  'fantasy',
  'icon',
  'math',
  'menu',
  'message-box',
  'monospace',
  'sans-serif',
  'serif',
  'small-caption',
  'status-bar',
  'system-ui',
  'ui-monospace',
  'ui-rounded',
  'ui-sans-serif',
  'ui-serif'
])

const normalizeFontFamily = (value: unknown) => {
  const family = typeof value === 'string' ? value.trim() : ''
  if (!family) {
    return TABLE_FONT_FAMILY
  }
  if (family.includes(',') || CSS_GENERIC_FONT_FAMILIES.has(family.toLowerCase())) {
    return family
  }
  if ((family.startsWith('"') && family.endsWith('"')) || (family.startsWith("'") && family.endsWith("'"))) {
    return family
  }
  return `"${family.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

export const buildFont = (style: Record<string, any>) => {
  if (typeof style.font === 'string' && style.font.trim()) {
    return style.font
  }

  const hasFont =
    style.fontFamily !== undefined ||
    style.fontSize !== undefined ||
    style.fontWeight !== undefined ||
    style.fontStyle !== undefined

  if (!hasFont) {
    return undefined
  }

  const normalizedWeight = (() => {
    const { fontWeight } = style
    if (typeof fontWeight === 'number') {
      return fontWeight >= 600 ? 'bold' : 'normal'
    }
    if (typeof fontWeight === 'string') {
      const trimmed = fontWeight.trim()
      if (/^\d+$/.test(trimmed)) {
        return Number(trimmed) >= 600 ? 'bold' : 'normal'
      }
      return trimmed
    }
    return 'normal'
  })()

  return [
    style.fontStyle || 'normal',
    normalizedWeight,
    `${Number.parseFloat(style.fontSize) || TABLE_FONT_SIZE}px`,
    normalizeFontFamily(style.fontFamily)
  ].join(' ')
}

const alignFromClassName = (className?: string): Align | undefined => {
  if (!className) {
    return undefined
  }
  if (className.includes('htLeft')) {
    return 'left'
  }
  if (className.includes('htRight')) {
    return 'right'
  }
  if (className.includes('htCenter')) {
    return 'center'
  }
  return undefined
}

const verticalAlignFromClassName = (className?: string): VerticalAlign | undefined => {
  if (!className) {
    return undefined
  }
  if (className.includes('htTop')) {
    return 'top'
  }
  if (className.includes('htBottom')) {
    return 'bottom'
  }
  if (className.includes('htMiddle')) {
    return 'middle'
  }
  return undefined
}

const hasClassName = (className: string | undefined, value: string) => {
  return !!className?.split(/\s+/).includes(value)
}

const getColumnWidth = (
  widths: number | number[] | undefined,
  index: number,
  fallback: number
) => {
  if (typeof widths === 'number') {
    return widths
  }
  return widths?.[index] ?? fallback
}

const getRenderColumnWidth = (column: Column | undefined) => {
  const width = Number((column as any)?.width)
  return Number.isFinite(width) && width > 0 ? width : 0
}

const isVisibleDataColumn = (column: Column | undefined) => {
  return !!column && !(column as any).hide && getRenderColumnWidth(column) > 0
}

const getSheetColumnsMeta = (ws: SheetModel) => {
  return ws.structure?.columns?.length ? ws.structure.columns : ws.columns
}

const getSheetColWidths = (ws: SheetModel) => {
  return ws.structure?.colWidths ?? ws.colWidths
}

export const getRowHeight = (
  heights: number | number[] | undefined,
  index: number,
  fallback: number
) => {
  if (typeof heights === 'number') {
    return heights
  }
  return heights?.[index] ?? fallback
}

// Excel 已经给出了行高时，预览层不再二次猜测。
// 只有完全缺失时才回退到默认行高，同时给极小值留一个最小可渲染下限。
export const normalizeRowHeight = (height: number | undefined, fallback: number) => {
  if (typeof height === 'number' && Number.isFinite(height)) {
    if (height <= 0) {
      // e-virt-table 内部用 item._height || CELL_HEIGHT，0 会被误判为未设置。
      return HIDDEN_ROW_HEIGHT
    }
    return Math.max(Math.ceil(height), MIN_RENDERABLE_ROW_HEIGHT)
  }
  return Math.max(Math.ceil(fallback), MIN_RENDERABLE_ROW_HEIGHT)
}

const isPlainTextCell = (value: unknown) => {
  if (value === null || value === undefined) {
    return false
  }
  const text = `${value}`.trim()
  if (!text) {
    return false
  }
  return !/^\d+([./:-]\d+)*$/.test(text)
}

// Source row numbers are the default. The historical heuristic is retained only
// for explicitly requested record ordinals; it never changes data or addresses.
export const detectIndexOffset = (
  ws: SheetModel,
  mode: FileViewerSpreadsheetOptions['rowNumberMode'] = 'source'
): 0 | 1 => {
  if (mode !== 'legacy-records') return 0
  const meta = ws.meta
  const rows = ws.data || []
  if (!meta || rows.length < 2 || (ws.merge || []).length) return 0

  const firstRowValues = (rows[0] || []).filter(value => `${value ?? ''}`.trim() !== '')
  const secondRowValues = (rows[1] || []).filter(value => `${value ?? ''}`.trim() !== '')
  if (firstRowValues.length < Math.min(Math.max(Math.floor(meta.totalCols / 2), 3), 6)) return 0
  if (!firstRowValues.every(isPlainTextCell) || secondRowValues.length < 2) return 0
  return 1
}

export const buildColumns = (
  ws: SheetModel,
  mode: FileViewerSpreadsheetOptions['rowNumberMode'] = 'source'
) => {
  const columnsMeta = getSheetColumnsMeta(ws)
  const colWidths = getSheetColWidths(ws)
  const frozenColumns = ws.structure?.freeze?.columns || 0
  const columns: Column[] = [{
    key: INDEX_COLUMN_KEY,
    title: mode === 'legacy-records' ? '#' : '',
    type: 'index',
    fixed: 'left',
    width: INDEX_COLUMN_WIDTH,
    minWidth: INDEX_COLUMN_WIDTH,
    maxWidth: INDEX_COLUMN_WIDTH,
    widthFillDisable: true,
    headerAlign: 'center',
    align: 'center',
    headerVerticalAlign: 'middle',
    verticalAlign: 'middle',
    overflowTooltipShow: false,
    overflowTooltipHeaderShow: false
  }]

  const dataKeys: string[] = []
  for (let index = 0; index < (ws.meta?.totalCols || 0); index += 1) {
    const key = getDataKey(index)
    const column = columnsMeta?.[index]
    const width = getColumnWidth(colWidths, index, ws.defaults.colWidth)
    const hidden = !!column?.hidden || width <= 0
    const columnVerticalAlign = verticalAlignFromClassName(column?.className) || 'middle'
    dataKeys.push(key)
    columns.push({
      key,
      title: column?.title || `${index + 1}`,
      width: hidden ? 0 : Math.max(Math.ceil(width), 1),
      hide: hidden,
      ...(index < frozenColumns ? { fixed: 'left' } : {}),
      widthFillDisable: true,
      renderType: 'both',
      headerAlign: 'center',
      headerVerticalAlign: 'middle',
      align: alignFromClassName(column?.className) || 'left',
      verticalAlign: columnVerticalAlign,
      overflowTooltipShow: true,
      overflowTooltipHeaderShow: true
    })
  }

  return { columns, dataKeys }
}

const scaleColumn = (column: Column, zoomScale: number): Column => {
  const nextColumn = {
    ...column,
    ...(column.children?.length ? { children: column.children.map(child => scaleColumn(child, zoomScale)) } : {})
  }
  const width = Number((column as any).width)
  if (Number.isFinite(width) && width > 0) {
    ;(nextColumn as any).width = scaleNumber(width, zoomScale)
  }
  const minWidth = Number((column as any).minWidth)
  if (Number.isFinite(minWidth) && minWidth > 0) {
    ;(nextColumn as any).minWidth = scaleNumber(minWidth, zoomScale)
  }
  const maxWidth = Number((column as any).maxWidth)
  if (Number.isFinite(maxWidth) && maxWidth > 0) {
    ;(nextColumn as any).maxWidth = scaleNumber(maxWidth, zoomScale)
  }
  return nextColumn
}

// Excel 预览优先忠实还原原始列宽，不再为了“铺满容器”二次拉伸列宽。
export const getDisplayColumns = (columns: Column[], zoomScale = 1) => {
  const normalizedScale = normalizeZoomScale(zoomScale)
  if (normalizedScale === 1) {
    return cloneColumns(columns)
  }
  return columns.map(column => scaleColumn(column, normalizedScale))
}

/** Keep space for the scrolled pane without changing the saved worksheet split. */
export const getSpreadsheetDisplayColumns = (columns: Column[], zoomScale: number, viewportWidth: number) => {
  const display = getDisplayColumns(columns, zoomScale)
  const available = viewportWidth > 0
    ? Math.max(0, viewportWidth - VERTICAL_SCROLLBAR_TRACK_WIDTH - MIN_SCROLLABLE_PANE_WIDTH)
    : Infinity
  let fixedWidth = getRenderColumnWidth(display[0])
  let frozenColumns = 0
  for (let index = 1; index < display.length; index += 1) {
    const column = display[index]!
    if (column.fixed !== 'left') break
    const nextWidth = fixedWidth + (column.hide ? 0 : getRenderColumnWidth(column))
    if (frozenColumns === index - 1 && nextWidth <= available) {
      fixedWidth = nextWidth
      frozenColumns = index
    } else {
      delete column.fixed
    }
  }
  return { columns: display, frozenColumns }
}

export const getSearchColumnLeft = (columns: Column[], key: string): number | undefined => {
  let left = 0
  const visit = (list: Column[]): number | undefined => {
    for (const column of list) {
      if (column.hide) continue
      if (column.children?.length) {
        const childLeft = visit(column.children)
        if (childLeft !== undefined) return childLeft
      } else {
        if (`${column.key}` === key) return left
        left += Number(column.width) || 0
      }
    }
    return undefined
  }
  return visit(columns)
}

const toBorderWidth = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(value, 0)
  }
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value)
    return Number.isFinite(parsed) ? Math.max(parsed, 0) : 0
  }
  return 0
}

const toBorderStyle = (value: unknown) => {
  if (typeof value !== 'string') {
    return 'solid'
  }

  const style = value.trim()
  switch (style) {
    case 'double':
    case 'dashed':
    case 'dotted':
    case 'solid':
      return style
    default:
      return 'solid'
  }
}

const getBorderSide = (
  style: Record<string, any>,
  side: typeof _BORDER_SIDE_KEYS[number]
) => {
  const width = toBorderWidth(style[`border${side}Width`])
  if (!width) {
    return undefined
  }

  return {
    width,
    style: toBorderStyle(style[`border${side}Style`]),
    color: style[`border${side}Color`] || DEFAULT_BORDER_COLOR
  }
}

const hasBorder = (style?: CellStyleCache) => {
  if (!style) {
    return false
  }
  return !!(style.borderTop || style.borderRight || style.borderBottom || style.borderLeft)
}

const hasTextLayout = (style?: CellStyleCache) => {
  if (!style) {
    return false
  }
  return !!(style.horizontalAlign || style.verticalAlign || style.wrapText || style.shrinkToFit)
}

const shouldRenderTextInOverlay = (style: CellStyleCache | undefined, column?: Column) => {
  if (style?.richText?.length || style?.dataBar) {
    return true
  }
  if (!hasTextLayout(style)) {
    return false
  }

  // e-virt-table 的列级 align 可以交给 canvas；只有单元格级布局差异才用 DOM 覆盖层补齐。
  return !!(
    style?.wrapText ||
    style?.shrinkToFit ||
    (style?.horizontalAlign && style.horizontalAlign !== (column?.align || 'left')) ||
    (style?.verticalAlign && style.verticalAlign !== (column?.verticalAlign || 'middle'))
  )
}

const toFlexJustify = (align?: Align) => {
  switch (align) {
    case 'center':
      return 'center'
    case 'right':
      return 'flex-end'
    default:
      return 'flex-start'
  }
}

const toFlexAlign = (verticalAlign?: VerticalAlign) => {
  switch (verticalAlign) {
    case 'top':
      return 'flex-start'
    case 'bottom':
      return 'flex-end'
    default:
      return 'center'
  }
}

const toTextLayerLeft = (
  align: Align | undefined,
  ownWidth: number,
  overflowWidth: number,
  leftRoom: number
) => {
  switch (align) {
    case 'right':
      return ownWidth - overflowWidth
    case 'center':
      return -Math.min(leftRoom, Math.max((overflowWidth - ownWidth) / 2, 0))
    default:
      return 0
  }
}

const isHiddenVirtualRow = (row: VirtualRow) => {
  return typeof row._height === 'number' && row._height <= HIDDEN_ROW_HEIGHT
}

const getDataColumnIndex = (column: Column | undefined, fallbackColIndex: number) => {
  const key = column?.key
  if (typeof key === 'string' && key.startsWith('c')) {
    const index = Number(key.slice(1))
    if (Number.isInteger(index) && index >= 0) {
      return index
    }
  }
  return Math.max(fallbackColIndex - 1, 0)
}

const getCellCacheKey = (rowIndex: number, colIndex: number, column?: Column) => {
  return displayCellKey(rowIndex, getDataColumnIndex(column, colIndex) + 1)
}

const getCellKeyByDataColumn = (rowIndex: number, dataColIndex: number) => {
  return displayCellKey(rowIndex, dataColIndex + 1)
}

const getTextValue = (value: unknown) => {
  if (value === null || value === undefined) {
    return ''
  }
  return `${value}`
}

const hasRenderableValue = (value: unknown) => {
  return getTextValue(value).trim() !== ''
}

const isNumericLikeValue = (text: string) => {
  return /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%?$/.test(text.trim())
}

const measureTextWidth = (
  text: string,
  font: string,
  padding: number,
  documentRef?: Document
) => {
  const cacheKey = `${font}\n${padding}\n${text}`
  const cached = textWidthCache.get(cacheKey)
  if (cached !== undefined) {
    return cached
  }

  if (!measureCanvas && documentRef) {
    measureCanvas = documentRef.createElement('canvas')
  }

  const context = measureCanvas?.getContext('2d')
  if (!context) {
    return text.length * TABLE_FONT_SIZE
  }

  context.font = font
  const width = context.measureText(text).width + padding * 2
  textWidthCache.set(cacheKey, width)
  return width
}

const isBlankOverflowTarget = (
  virtualState: VirtualSheetState,
  row: VirtualRow,
  rowIndex: number,
  dataColIndex: number
) => {
  const column = virtualState.columns[dataColIndex + 1]
  if (!isVisibleDataColumn(column)) {
    return false
  }

  const cellKey = getCellKeyByDataColumn(rowIndex, dataColIndex)
  if (virtualState.mergeStartMap.has(cellKey) || virtualState.mergeCoveredMap.has(cellKey)) {
    return false
  }

  return !hasRenderableValue(row[getDataKey(dataColIndex)])
}

const getFrozenColumnCount = (state: VirtualSheetState) => state.visibleFrozenColumns ?? state.freeze?.columns ?? 0

const collectOverflowRoom = (
  virtualState: VirtualSheetState,
  row: VirtualRow,
  rowIndex: number,
  dataColIndex: number,
  direction: 1 | -1
) => {
  let room = 0
  const freeze = getFrozenColumnCount(virtualState)
  const insideFrozenPane = dataColIndex < freeze
  for (let step = 1; step <= MAX_OVERFLOW_SCAN_COLS; step += 1) {
    const nextColIndex = dataColIndex + step * direction
    if (nextColIndex < 0 || nextColIndex >= virtualState.totalCols ||
        (nextColIndex < freeze) !== insideFrozenPane) {
      break
    }
    if (!isBlankOverflowTarget(virtualState, row, rowIndex, nextColIndex)) {
      break
    }
    room += getRenderColumnWidth(virtualState.columns[nextColIndex + 1])
  }
  return room
}

const getExcelOverflowLayout = (
  virtualState: VirtualSheetState,
  row: VirtualRow,
  rowIndex: number,
  dataColIndex: number,
  column: Column | undefined,
  style: CellStyleCache | undefined,
  value: unknown,
  zoomScale: number,
  documentRef?: Document
): TextOverflowLayout | undefined => {
  const text = getTextValue(value)
  if (!text || style?.wrapText || style?.shrinkToFit || isNumericLikeValue(text)) {
    return undefined
  }

  const cellKey = getCellKeyByDataColumn(rowIndex, dataColIndex)
  if (virtualState.mergeStartMap.has(cellKey) || virtualState.mergeCoveredMap.has(cellKey)) {
    return undefined
  }

  const ownWidth = getRenderColumnWidth(column)
  if (!ownWidth) {
    return undefined
  }

  const font = style?.font || getBodyFont(zoomScale)
  const measuredWidth = Math.ceil(measureTextWidth(text, font, scaleNumber(CELL_PADDING, zoomScale), documentRef))
  if (measuredWidth <= ownWidth) {
    return undefined
  }

  const align = style?.horizontalAlign || column?.align || 'left'
  const leftRoom = align === 'right' || align === 'center'
    ? collectOverflowRoom(virtualState, row, rowIndex, dataColIndex, -1)
    : 0
  const rightRoom = align !== 'right'
    ? collectOverflowRoom(virtualState, row, rowIndex, dataColIndex, 1)
    : 0
  const maxWidth = ownWidth + leftRoom + rightRoom
  if (maxWidth <= ownWidth) {
    return undefined
  }

  const width = Math.min(measuredWidth, maxWidth)
  return {
    left: toTextLayerLeft(align, ownWidth, width, leftRoom),
    width
  }
}

const getDataColumnSpanWidth = (
  virtualState: VirtualSheetState,
  startDataColIndex: number,
  endDataColIndex: number
) => {
  let width = 0
  for (let index = startDataColIndex; index < endDataColIndex; index += 1) {
    width += getRenderColumnWidth(virtualState.columns[index + 1])
  }
  return width
}

const getLeftOverflowMirror = (
  virtualState: VirtualSheetState,
  row: VirtualRow,
  rowIndex: number,
  targetDataColIndex: number,
  zoomScale: number,
  documentRef?: Document
): TextOverflowMirror | undefined => {
  if (!isBlankOverflowTarget(virtualState, row, rowIndex, targetDataColIndex)) {
    return undefined
  }

  const targetColumn = virtualState.columns[targetDataColIndex + 1]
  const targetWidth = getRenderColumnWidth(targetColumn)
  if (!targetWidth) {
    return undefined
  }

  const freeze = getFrozenColumnCount(virtualState)
  const firstPaneColumn = targetDataColIndex < freeze ? 0 : freeze
  for (let step = 1; step <= MAX_OVERFLOW_SCAN_COLS; step += 1) {
    const sourceDataColIndex = targetDataColIndex - step
    if (sourceDataColIndex < firstPaneColumn) {
      break
    }

    const sourceColumn = virtualState.columns[sourceDataColIndex + 1]
    if (!isVisibleDataColumn(sourceColumn)) {
      break
    }

    const sourceValue = row[getDataKey(sourceDataColIndex)]
    if (!hasRenderableValue(sourceValue)) {
      if (!isBlankOverflowTarget(virtualState, row, rowIndex, sourceDataColIndex)) {
        break
      }
      continue
    }

    const sourceCellKey = getCellKeyByDataColumn(rowIndex, sourceDataColIndex)
    const rawSourceStyle = virtualState.cellCache.get(sourceCellKey)
    const sourceStyle: CellStyleCache = {
      ...(scaleCellStyle(rawSourceStyle, zoomScale) || {}),
      horizontalAlign: rawSourceStyle?.horizontalAlign || sourceColumn?.align,
      verticalAlign: rawSourceStyle?.verticalAlign || sourceColumn?.verticalAlign
    }
    const sourceLayout = getExcelOverflowLayout(
      virtualState,
      row,
      rowIndex,
      sourceDataColIndex,
      sourceColumn,
      sourceStyle,
      sourceValue,
      zoomScale,
      documentRef
    )
    if (!sourceLayout) {
      return undefined
    }

    const targetOffset = getDataColumnSpanWidth(
      virtualState,
      sourceDataColIndex,
      targetDataColIndex
    )
    const sourceTextLeft = sourceLayout.left
    const sourceTextRight = sourceLayout.left + sourceLayout.width
    const targetLeft = targetOffset
    const targetRight = targetOffset + targetWidth
    if (sourceTextLeft < targetRight && sourceTextRight > targetLeft) {
      return {
        value: sourceValue,
        style: sourceStyle,
        overflowLayout: {
          left: sourceLayout.left - targetOffset,
          width: sourceLayout.width
        }
      }
    }
    return undefined
  }

  return undefined
}

const getBorderScore = (border?: CellBorderCache) => {
  if (!border) {
    return 0
  }
  return border.width * 100 + (BORDER_STYLE_PRIORITY[border.style] || 1)
}

const getCollapsedBorderStyle = (
  virtualState: VirtualSheetState,
  rowIndex: number,
  dataColIndex: number,
  style: CellStyleCache,
  zoomScale: number
) => {
  const previousRow = scaleCellStyle(virtualState.cellCache.get(displayCellKey(rowIndex - 1, dataColIndex + 1)), zoomScale)
  const nextRow = scaleCellStyle(virtualState.cellCache.get(displayCellKey(rowIndex + 1, dataColIndex + 1)), zoomScale)
  const previousCol = scaleCellStyle(virtualState.cellCache.get(displayCellKey(rowIndex, dataColIndex)), zoomScale)
  const nextCol = scaleCellStyle(virtualState.cellCache.get(displayCellKey(rowIndex, dataColIndex + 2)), zoomScale)

  const borderTop = getBorderScore(style.borderTop) >= getBorderScore(previousRow?.borderBottom)
    ? style.borderTop
    : undefined
  const borderBottom = getBorderScore(style.borderBottom) > getBorderScore(nextRow?.borderTop)
    ? style.borderBottom
    : undefined
  const borderLeft = getBorderScore(style.borderLeft) >= getBorderScore(previousCol?.borderRight)
    ? style.borderLeft
    : undefined
  const borderRight = getBorderScore(style.borderRight) > getBorderScore(nextCol?.borderLeft)
    ? style.borderRight
    : undefined

  return {
    ...style,
    borderTop,
    borderRight,
    borderBottom,
    borderLeft
  }
}

const createBorderLine = (
  documentRef: Document,
  side: 'top' | 'right' | 'bottom' | 'left',
  border: NonNullable<CellStyleCache['borderTop']>
) => {
  const line = documentRef.createElement('span')
  const half = border.width / 2

  Object.assign(line.style, {
    position: 'absolute',
    pointerEvents: 'none',
    boxSizing: 'border-box'
  } satisfies Partial<CSSStyleDeclaration>)

  if (side === 'top' || side === 'bottom') {
    Object.assign(line.style, {
      left: `${-half}px`,
      width: `calc(100% + ${border.width}px)`,
      height: '0'
    })
    line.style[side] = `${-half}px`
    line.style.borderTop = `${border.width}px ${border.style} ${border.color}`
  } else {
    Object.assign(line.style, {
      top: `${-half}px`,
      height: `calc(100% + ${border.width}px)`,
      width: '0'
    })
    line.style[side] = `${-half}px`
    line.style.borderLeft = `${border.width}px ${border.style} ${border.color}`
  }

  return line
}

const splitRichTextLines = (runs: SheetRichTextRun[]) => {
  const lines: SheetRichTextRun[][] = [[]]
  let pendingCR = false
  for (const run of runs) {
    for (const part of run.text.split(/(\r\n|\r|\n)/)) {
      if (!part) continue
      if (part === '\n' && pendingCR) {
        pendingCR = false
        continue
      }
      pendingCR = part === '\r'
      if (part === '\r' || part === '\n' || part === '\r\n') lines.push([])
      else lines[lines.length - 1]!.push({ ...run, text: part })
    }
  }
  return lines
}

// Workbook and Worker caches keep the original ink. In dark previews, choose
// readable ordinary/automatic ink for the painted surface. An authored
// foreground/background pair belongs to the source cell, not a blank cell
// into which its text overflows. Preserve authored colors and data bars.
const previewInk = (
  color: string | undefined,
  surface: CellStyleCache,
  darkMode: boolean,
  source: CellStyleCache = surface
) => {
  if (!darkMode || surface.dataBar) return color
  if (color && color !== '#000000' && color !== '#202124') return color
  if (!surface.backgroundColor) return EXCEL_DARK_BODY_TEXT
  if (color && source.backgroundColor) return color
  const paper = tinycolor(surface.backgroundColor)
  const darkInk = color || '#202124'
  // Perceived brightness alone misclassifies saturated red/orange fills.
  // Compare WCAG contrast against the actual painted surface instead.
  return tinycolor.readability(paper, EXCEL_DARK_BODY_TEXT) > tinycolor.readability(paper, darkInk)
    ? EXCEL_DARK_BODY_TEXT
    : darkInk
}

export const createTextLayer = (
  documentRef: Document,
  value: unknown,
  style: CellStyleCache,
  padding: number,
  darkMode = false,
  surface: CellStyleCache = style
) => {
  const text = documentRef.createElement('span')

  Object.assign(text.style, {
    position: 'relative',
    zIndex: '1',
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: toFlexAlign(style.verticalAlign),
    justifyContent: toFlexJustify(style.horizontalAlign),
    padding: `0 ${padding}px`,
    overflow: 'hidden',
    textOverflow: style.wrapText ? 'clip' : 'ellipsis',
    whiteSpace: style.wrapText ? 'pre-wrap' : 'nowrap',
    wordBreak: style.wrapText ? 'break-word' : 'normal',
    lineHeight: `${CELL_LINE_HEIGHT}`,
    textAlign: style.horizontalAlign || 'left',
    color: previewInk(style.color, surface, darkMode, style) || 'inherit',
    font: style.font || BODY_FONT,
    transform: style.shrinkToFit ? 'scale(0.92)' : 'none',
    transformOrigin: `${style.horizontalAlign || 'left'} center`
  } satisfies Partial<CSSStyleDeclaration>)

  if (style.richText?.length) {
    const content = documentRef.createElement('span')
    content.dataset.fileViewerRichText = 'true'
    Object.assign(content.style, {
      display: 'inline-block',
      maxWidth: '100%',
      minWidth: '0',
      whiteSpace: 'inherit',
      wordBreak: 'inherit'
    } satisfies Partial<CSSStyleDeclaration>)

    const multiline = !!style.wrapText && style.richText.some(run => /[\r\n]/.test(run.text))
    const lines = multiline ? splitRichTextLines(style.richText) : [style.richText]
    for (const runs of lines) {
      const line = multiline ? documentRef.createElement('span') : content
      if (multiline) {
        line.dataset.fileViewerRichTextLine = 'true'
        // Inline runs, not the cell's base font, determine each explicit line's height.
        Object.assign(line.style, { display: 'block', lineHeight: '0' })
        content.appendChild(line)
      }
      for (const run of runs.length || !multiline ? runs : [{ text: '\u00a0' }]) {
        const segment = documentRef.createElement('span')
        segment.textContent = run.text
        segment.dataset.fileViewerRichTextRun = 'true'
        if (multiline) segment.style.lineHeight = String(CELL_LINE_HEIGHT)
        if (run.fontFamily) {
          segment.style.fontFamily = run.fontFamily
        }
        if (run.fontSize) {
          segment.style.fontSize = `${run.fontSize}px`
        }
        if (run.color) {
          segment.style.color = previewInk(run.color, surface, darkMode, style) || run.color
        }
        if (run.bold) {
          segment.style.fontWeight = 'bold'
        }
        if (run.italic) {
          segment.style.fontStyle = 'italic'
        }
        const decorations = [
          run.underline ? 'underline' : '',
          run.strike ? 'line-through' : ''
        ].filter(Boolean)
        if (decorations.length) {
          segment.style.textDecoration = decorations.join(' ')
        }
        if (run.verticalAlign) {
          segment.style.verticalAlign = run.verticalAlign
        }
        line.appendChild(segment)
      }
    }
    text.appendChild(content)
  } else {
    text.textContent = getTextValue(value)
  }

  return text
}

/** Use exactly the cell text renderer's width/font/wrapping, with natural height. */
export const createAutoHeightProbe = (
  documentRef: Document, value: unknown, style: CellStyleCache, width: number, zoom: number
) => {
  const scaled: CellStyleCache = scaleCellStyle(style, zoom) || {}
  const probe = createTextLayer(documentRef, value, { ...scaled, font: scaled.font || getBodyFont(zoom) }, scaleNumber(CELL_PADDING, zoom))
  Object.assign(probe.style, { width: `${width}px`, height: 'auto', minHeight: '0', overflow: 'visible', alignItems: 'flex-start', transform: 'none' })
  return probe
}

const applyOverflowLayout = (text: HTMLSpanElement, overflowLayout?: TextOverflowLayout) => {
  if (!overflowLayout) {
    return
  }

  Object.assign(text.style, {
    position: 'absolute',
    left: `${overflowLayout.left}px`,
    top: `${overflowLayout.top ?? 0}px`,
    width: `${overflowLayout.width}px`,
    height: overflowLayout.height === undefined ? '100%' : `${overflowLayout.height}px`,
    overflow: 'hidden',
    textOverflow: 'clip'
  } satisfies Partial<CSSStyleDeclaration>)
}

// e-virt-table 的普通样式接口不支持 Excel 式四边边框和单元格级换行/垂直对齐，
// 这里借助官方的 BODY_CELL_RENDER_METHOD，只在可视区补轻量 DOM 覆盖层。
const renderCellOverlay = (
  cellEl: HTMLDivElement,
  borderStyle: CellStyleCache,
  textStyle: CellStyleCache,
  textValue: unknown,
  renderText: boolean,
  overflowLayout: TextOverflowLayout | undefined,
  zoomScale: number,
  hideDataBar: boolean,
  darkMode: boolean
) => {
  const documentRef = cellEl.ownerDocument
  cellEl.replaceChildren()
  Object.assign(cellEl.style, {
    pointerEvents: 'none',
    // Borders are centered on shared gridlines, half outside the cell. Clip
    // only the text rectangle; clipping the container drops whole one-pixel
    // borders when the real anchor scrolls offscreen at DPR 1.
    overflow: 'visible',
    background: 'transparent'
  } satisfies Partial<CSSStyleDeclaration>)

  const fragment = documentRef.createDocumentFragment()
  const dataBar = hideDataBar ? undefined : borderStyle.dataBar
  if (dataBar) {
    const fill = documentRef.createElement('div')
    fill.dataset.fileViewerDataBar = 'true'
    fill.setAttribute('aria-hidden', 'true')
    Object.assign(fill.style, {
      position: 'absolute',
      top: '0',
      bottom: '0',
      left: `${dataBar.start}%`,
      right: `${100 - dataBar.end}%`,
      pointerEvents: 'none',
      background: dataBar.gradient
        ? `linear-gradient(to right, ${dataBar.color}, ${dataBar.color}33)`
        : dataBar.color
    } satisfies Partial<CSSStyleDeclaration>)
    fragment.appendChild(fill)
  }
  if (renderText) {
    // Overflow mirrors paint source text on the destination's surface. Search
    // highlights already supply a light background and their own foreground.
    const text = createTextLayer(documentRef, textValue, textStyle, scaleNumber(CELL_PADDING, zoomScale), darkMode && !hideDataBar, borderStyle)
    applyOverflowLayout(text, overflowLayout)
    if (overflowLayout) {
      const clip = documentRef.createElement('div')
      Object.assign(clip.style, { position: 'absolute', inset: '0', overflow: 'hidden' })
      clip.appendChild(text)
      fragment.appendChild(clip)
    } else fragment.appendChild(text)
  }
  if (borderStyle.borderTop) {
    fragment.appendChild(createBorderLine(documentRef, 'top', borderStyle.borderTop))
  }
  if (borderStyle.borderRight) {
    fragment.appendChild(createBorderLine(documentRef, 'right', borderStyle.borderRight))
  }
  if (borderStyle.borderBottom) {
    fragment.appendChild(createBorderLine(documentRef, 'bottom', borderStyle.borderBottom))
  }
  if (borderStyle.borderLeft) {
    fragment.appendChild(createBorderLine(documentRef, 'left', borderStyle.borderLeft))
  }

  cellEl.appendChild(fragment)
}

const normalizeRichTextRuns = (value: unknown): SheetRichTextRun[] | undefined => {
  if (!Array.isArray(value)) {
    return undefined
  }
  const runs = value.flatMap((candidate): SheetRichTextRun[] => {
    if (!candidate || typeof candidate !== 'object') {
      return []
    }
    const run = candidate as Partial<SheetRichTextRun>
    if (typeof run.text !== 'string' || !run.text) {
      return []
    }
    const fontSize = typeof run.fontSize === 'number' && Number.isFinite(run.fontSize) && run.fontSize > 0
      ? run.fontSize
      : undefined
    return [{
      text: run.text,
      ...(typeof run.fontFamily === 'string' && run.fontFamily ? { fontFamily: run.fontFamily } : {}),
      ...(fontSize ? { fontSize } : {}),
      ...(typeof run.color === 'string' && run.color ? { color: run.color } : {}),
      ...(run.bold ? { bold: true } : {}),
      ...(run.italic ? { italic: true } : {}),
      ...(run.underline ? { underline: true } : {}),
      ...(run.strike ? { strike: true } : {}),
      ...(run.verticalAlign === 'sub' || run.verticalAlign === 'super'
        ? { verticalAlign: run.verticalAlign }
        : {})
    }]
  })
  return runs.length ? runs : undefined
}

export const normalizeCellStyle = (
  meta: SheetCellMetadata | undefined
) => {
  if (!meta) {
    return undefined
  }

  const style = meta.style || {}
  const nextStyle: CellStyleCache = {}
  const dataBar = meta.dataBar
  if (dataBar && /^#[0-9a-f]{6}$/i.test(dataBar.color) &&
    Number.isFinite(dataBar.start) && Number.isFinite(dataBar.end) &&
    dataBar.start >= 0 && dataBar.end <= 100 && dataBar.start < dataBar.end
  ) {
    nextStyle.dataBar = dataBar
  }
  const richText = normalizeRichTextRuns(meta.richText)
  if (richText) {
    nextStyle.richText = richText
  }

  if (style.backgroundColor) {
    nextStyle.backgroundColor = style.backgroundColor
  }
  if (style.color) {
    nextStyle.color = style.color
  } else if (style.backgroundColor && tinycolor(style.backgroundColor).isDark()) {
    nextStyle.color = '#ffffff'
  }

  const font = buildFont(style)
  if (font) {
    nextStyle.font = font
  } else if (style.backgroundColor && tinycolor(style.backgroundColor).isDark()) {
    nextStyle.font = `bold ${TABLE_FONT_SIZE}px ${TABLE_FONT_FAMILY}`
  }

  const borderTop = getBorderSide(style, 'Top')
  if (borderTop) {
    nextStyle.borderTop = borderTop
  }
  const borderRight = getBorderSide(style, 'Right')
  if (borderRight) {
    nextStyle.borderRight = borderRight
  }
  const borderBottom = getBorderSide(style, 'Bottom')
  if (borderBottom) {
    nextStyle.borderBottom = borderBottom
  }
  const borderLeft = getBorderSide(style, 'Left')
  if (borderLeft) {
    nextStyle.borderLeft = borderLeft
  }

  const horizontalAlign = alignFromClassName(meta.className)
  if (horizontalAlign) {
    nextStyle.horizontalAlign = horizontalAlign
  }
  const verticalAlign = verticalAlignFromClassName(meta.className)
  if (verticalAlign) {
    nextStyle.verticalAlign = verticalAlign
  }
  if (hasClassName(meta.className, 'htWrap')) {
    nextStyle.wrapText = true
  }
  if (hasClassName(meta.className, 'htShrink')) {
    nextStyle.shrinkToFit = true
  }

  if (!nextStyle.richText?.length && !nextStyle.dataBar && !nextStyle.backgroundColor && !nextStyle.color && !nextStyle.font && !hasBorder(nextStyle) && !hasTextLayout(nextStyle)) {
    return undefined
  }

  return nextStyle
}

export const createTableConfig = ({
  hostHeight,
  darkMode = false,
  resizableColumns = false,
  resizableRows = false,
  comments = [],
  showComment,
  commentLabel,
  copySelection,
  searchCell,
  getRowPosition,
  getFrozenRowCount,
  requestMergeAnchor,
  sheetDefaults,
  virtualState,
  zoomScale = 1
}: TableConfigOptions): ConfigType => {
  const commentsByCell = new Map(comments.map(comment => [displayCellKey(comment.row, comment.col + 1), comment]))
  const normalizedScale = normalizeZoomScale(zoomScale)
  const scaledPadding = scaleNumber(CELL_PADDING, normalizedScale)
  const scaledHeaderHeight = scaleNumber(HEADER_HEIGHT, normalizedScale)
  const scaledCellHeight = scaleNumber(normalizeRowHeight(sheetDefaults.rowHeight, sheetDefaults.rowHeight), normalizedScale)
  const scaledCellWidth = scaleNumber(sheetDefaults.colWidth, normalizedScale)
  const headerStyle = getIndexCellStyle(normalizedScale, darkMode)
  const loadingStyle = getLoadingCellStyle(normalizedScale, darkMode)
  const frozenColumns = getFrozenColumnCount(virtualState)
  // Prefix counts map workbook ranges to the compact leaf header indexes
  // used by e-virt-table, without scanning a wide merge for every rendered cell.
  const columnCount = virtualState.columns.length
  const visibleColumnCounts = new Uint32Array(columnCount + 1)
  for (let col = 0; col < columnCount; col += 1) {
    visibleColumnCounts[col + 1] = visibleColumnCounts[col]! + (isVisibleDataColumn(virtualState.columns[col]) ? 1 : 0)
  }
  // e-virt-table replaces this array each time it lays out the header. Every
  // cell in that paint sees the same ordered columns, including frozen ones.
  let measuredLeafColumns: Column[] | undefined
  let firstVisibleColumn = frozenColumns + 1
  let firstVisibleRow = 0
  let frozenRows = 0
  const hasVisibleRows = (start: number, end: number) => {
    for (let index = start; index < end; index += 1) {
      const row = virtualState.rows[index]
      if (!row || !isHiddenVirtualRow(row)) return true
    }
    return false
  }

  // Each pane paints a single representative of the part it can display.
  // Geometry and content still come from the full merge at its original anchor.
  const getProjectedMerge = (rowIndex: number, colIndex: number, column: Column) => {
    const cellKey = getCellCacheKey(rowIndex, colIndex, column)
    const anchorKey = virtualState.mergeCoveredMap.get(cellKey) || cellKey
    const merge = virtualState.mergeStartMap.get(anchorKey)
    if (!merge) return undefined

    const mergeBottom = merge.row + merge.rowspan
    const inFrozenRows = rowIndex < frozenRows
    const bottom = inFrozenRows ? Math.min(frozenRows, mergeBottom) : mergeBottom
    let top = inFrozenRows ? merge.row : Math.max(merge.row, firstVisibleRow, frozenRows)
    const row = virtualState.rows[rowIndex]
    if (rowIndex < top || rowIndex >= bottom || (row && isHiddenVirtualRow(row))) return undefined
    while (top < rowIndex) {
      const candidate = virtualState.rows[top]
      if (!candidate || !isHiddenVirtualRow(candidate)) break
      top += 1
    }
    if (rowIndex !== top) return undefined

    const displayCol = getDataColumnIndex(column, colIndex) + 1
    const mergeRight = Math.min(merge.col + merge.colspan, columnCount)
    const inFrozenColumns = displayCol <= frozenColumns
    const right = inFrozenColumns ? Math.min(frozenColumns + 1, mergeRight) : mergeRight
    const paneStart = inFrozenColumns ? merge.col : Math.max(merge.col, firstVisibleColumn, frozenColumns + 1)
    // A hidden workbook anchor still supplies the value. Only the first
    // visible column of this pane can stand in for it in the compact grid.
    if (displayCol < paneStart || displayCol >= right ||
      visibleColumnCounts[displayCol] !== visibleColumnCounts[paneStart] ||
      visibleColumnCounts[displayCol] === visibleColumnCounts[displayCol + 1]) return undefined
    const rowspan = bottom - top
    const colspan = visibleColumnCounts[right]! - visibleColumnCounts[displayCol]!
    if (rowspan === merge.rowspan && colspan === merge.colspan) return undefined

    return {
      merge, anchorKey, top, bottom, left: displayCol, rowspan, colspan,
      atTopEdge: !hasVisibleRows(merge.row, top),
      atBottomEdge: !hasVisibleRows(bottom, mergeBottom),
      atLeftEdge: visibleColumnCounts[displayCol] === visibleColumnCounts[merge.col],
      atRightEdge: visibleColumnCounts[right] === visibleColumnCounts[mergeRight]
    }
  }

  const getProjectedLayout = (projected: NonNullable<ReturnType<typeof getProjectedMerge>>): TextOverflowLayout => {
    const { merge, top, left, rowspan } = projected
    let width = 0
    let offsetLeft = 0
    for (let col = merge.col; col < Math.min(merge.col + merge.colspan, columnCount); col += 1) {
      const sourceColumn = virtualState.columns[col]
      const scaledWidth = isVisibleDataColumn(sourceColumn)
        ? scaleNumber(getRenderColumnWidth(sourceColumn), normalizedScale)
        : 0
      width += scaledWidth
      if (col < left) offsetLeft += scaledWidth
    }
    if (rowspan === merge.rowspan) return { left: -offsetLeft, width }

    const first = getRowPosition?.(merge.row)
    const visible = getRowPosition?.(top)
    const last = getRowPosition?.(merge.row + merge.rowspan - 1)
    if (first && visible && last) {
      return { left: -offsetLeft, width, top: first.top - visible.top, height: last.bottom - first.top }
    }

    let height = 0
    let offsetTop = 0
    for (let row = merge.row; row < merge.row + merge.rowspan; row += 1) {
      const rowHeight = virtualState.rows[row]?._height ?? scaledCellHeight
      height += rowHeight
      if (row < top) offsetTop += rowHeight
    }
    return { left: -offsetLeft, width, top: -offsetTop, height }
  }

  const spanMethod: SpanMethod = ({ row, rowIndex, colIndex, column, visibleLeafColumns, headIndex }) => {
    firstVisibleRow = Math.max(headIndex ?? 0, 0)
    frozenRows = getFrozenRowCount?.() ?? 0
    if (visibleLeafColumns?.length && visibleLeafColumns !== measuredLeafColumns) {
      measuredLeafColumns = visibleLeafColumns
      const visibleDataColumns = visibleLeafColumns.filter(item =>
        item.key !== INDEX_COLUMN_KEY && !item.fixed && isVisibleDataColumn(item)
      )
      if (visibleDataColumns.length) {
        firstVisibleColumn = Math.min(...visibleDataColumns.map(item => getDataColumnIndex(item, 1) + 1))
      }
    }
    if (colIndex === 0) {
      return
    }

    const key = getCellCacheKey(rowIndex, colIndex, column)
    const projected = getProjectedMerge(rowIndex, colIndex, column)
    if (projected) {
      return { rowspan: projected.rowspan, colspan: projected.colspan }
    }
    if (virtualState.mergeCoveredMap.has(key)) {
      return { rowspan: 0, colspan: 0 }
    }

    const merge = virtualState.mergeStartMap.get(key)
    if (!merge) {
      return
    }
    if (isHiddenVirtualRow(row as VirtualRow) || !isVisibleDataColumn(virtualState.columns[merge.col])) {
      return { rowspan: 0, colspan: 0 }
    }

    return {
      rowspan: merge.rowspan,
      colspan: merge.colspan
    }
  }

  const headerStyleMethod: CellHeaderStyleMethod = () => headerStyle

  const styleMethod: CellStyleMethod = ({ row, rowIndex, colIndex, column }) => {
    if (colIndex === 0) {
      return headerStyle
    }

    const currentRow = row as VirtualRow
    if (isHiddenVirtualRow(currentRow)) {
      return undefined
    }

    const projected = getProjectedMerge(rowIndex, colIndex, column)
    const sourceRowIndex = projected?.merge.row ?? rowIndex
    const sourceRow = sourceRowIndex === rowIndex ? currentRow : virtualState.rows[sourceRowIndex]
    if (getRowState(sourceRow) !== RowState.Loaded) {
      return loadingStyle
    }

    const style = scaleCellStyle(virtualState.cellCache.get(projected?.anchorKey || getCellCacheKey(rowIndex, colIndex, column)), normalizedScale)
    const match = searchCell?.(sourceRowIndex, projected ? projected.merge.col - 1 : getDataColumnIndex(column, colIndex))
    if (match) return { ...style, backgroundColor: match === 'active' ? '#ffbf47' : '#fff1a8', color: '#202124' }
    // scaleCellStyle returns a display copy; never write preview ink into the cell cache.
    if (darkMode && style) style.color = previewInk(style.color, style, darkMode)
    return style
  }

  const renderMethod = ({
    row,
    rowIndex,
    colIndex,
    column,
    value
  }: {
    row: unknown,
    rowIndex: number,
    colIndex: number,
    column: Column,
    value: unknown
  }) => {
    const currentRow = row as VirtualRow
    if (colIndex === 0 || isHiddenVirtualRow(currentRow)) {
      return undefined
    }

    const ownCellKey = getCellCacheKey(rowIndex, colIndex, column)
    const projected = getProjectedMerge(rowIndex, colIndex, column)
    if (virtualState.mergeCoveredMap.has(ownCellKey) && !projected) {
      return undefined
    }
    const sourceRowIndex = projected?.merge.row ?? rowIndex
    const sourceRow = sourceRowIndex === rowIndex ? currentRow : virtualState.rows[sourceRowIndex]
    if (!sourceRow || getRowState(sourceRow) !== RowState.Loaded) {
      if (sourceRowIndex !== rowIndex) requestMergeAnchor?.(sourceRowIndex)
      return undefined
    }

    const cellKey = projected?.anchorKey || ownCellKey
    const style = scaleCellStyle(virtualState.cellCache.get(cellKey), normalizedScale)
    const dataColIndex = projected ? projected.merge.col - 1 : getDataColumnIndex(column, colIndex)
    const renderValue = projected ? sourceRow[getDataKey(dataColIndex)] : value
    const measureDocument = typeof document === 'undefined' ? undefined : document
    const overflowLayout = projected ? getProjectedLayout(projected) : getExcelOverflowLayout(
      virtualState,
      currentRow,
      rowIndex,
      dataColIndex,
      column,
      style,
      renderValue,
      normalizedScale,
      measureDocument
    )
    const mirror = !projected && !hasRenderableValue(renderValue)
      ? getLeftOverflowMirror(
        virtualState,
        currentRow,
        rowIndex,
        dataColIndex,
        normalizedScale,
        measureDocument
      )
      : undefined
    const match = searchCell?.(sourceRowIndex, dataColIndex)
    // Blank but formatted cells are common across whole workbooks. Their text
    // layer paints nothing; border, bar, background, comment and search paints
    // are independent. Keep whitespace, zero, rich runs and overflow mirrors.
    const hasText = renderValue !== undefined && renderValue !== null && renderValue !== ''
    const needsTextOverlay = shouldRenderTextInOverlay(style, column) || !!overflowLayout || !!mirror || !!match
    // Keep the host and active highlight even for an empty match: e-virt-table
    // composites its selection surface differently for custom-rendered cells.
    const renderText = needsTextOverlay && (hasText || !!style?.richText?.length || !!mirror || !!match)
    let comment = commentsByCell.get(cellKey)
    if (comment && projected) {
      // Suppress a duplicate only when the frozen pane can actually paint a
      // representative. A hidden anchor alone cannot display its comment.
      const hasFrozenColumn = projected.merge.col <= frozenColumns && projected.left > frozenColumns &&
        visibleColumnCounts[Math.min(frozenColumns + 1, columnCount)]! > visibleColumnCounts[projected.merge.col]!
      const hasFrozenRow = projected.merge.row < frozenRows && projected.top >= frozenRows &&
        hasVisibleRows(projected.merge.row, frozenRows)
      if (hasFrozenColumn || hasFrozenRow) comment = undefined
    }
    if (!style?.dataBar && !hasBorder(style) && !needsTextOverlay && !comment) {
      return undefined
    }

    return ((cellEl: HTMLDivElement) => {
      const baseStyle: CellStyleCache = {
        ...(style || {}),
        font: style?.font || getBodyFont(normalizedScale),
        color: match ? '#202124' : style?.color,
        horizontalAlign: style?.horizontalAlign || column?.align,
        verticalAlign: style?.verticalAlign || column?.verticalAlign
      }
      const collapsedStyle = hasBorder(style)
        ? getCollapsedBorderStyle(virtualState, sourceRowIndex, dataColIndex, baseStyle, normalizedScale)
        : baseStyle
      const borders = projected ? {
        ...collapsedStyle,
        borderTop: projected.atTopEdge ? collapsedStyle.borderTop : undefined,
        borderBottom: projected.atBottomEdge ? collapsedStyle.borderBottom : undefined,
        borderLeft: projected.atLeftEdge ? collapsedStyle.borderLeft : undefined,
        borderRight: projected.atRightEdge ? collapsedStyle.borderRight : undefined
      } : collapsedStyle
      renderCellOverlay(
        cellEl,
        borders,
        mirror?.style || collapsedStyle,
        mirror ? mirror.value : renderValue,
        renderText,
        mirror?.overflowLayout || overflowLayout,
        normalizedScale,
        !!match,
        darkMode
      )
      if (comment) {
        cellEl.style.pointerEvents = 'auto'
        const indicator = cellEl.ownerDocument.createElement('button')
        indicator.type = 'button'
        indicator.className = 'excel-comment-indicator'
        indicator.dataset.cell = comment.address
        indicator.dataset.kind = comment.kind
        indicator.dataset.resolved = String(comment.resolved)
        indicator.setAttribute('aria-label', commentLabel?.(comment) || comment.address)
        const open = (event: Event) => { event.stopPropagation(); showComment?.(comment, indicator) }
        indicator.addEventListener('pointerdown', event => event.stopPropagation())
        indicator.addEventListener('click', open)
        indicator.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(event) }
        })
        let hoverTimer: ReturnType<typeof setTimeout> | undefined
        indicator.addEventListener('pointerenter', () => {
          hoverTimer = setTimeout(() => {
            if (indicator.isConnected) showComment?.(comment, indicator, false)
          }, 250)
        })
        indicator.addEventListener('pointerleave', () => clearTimeout(hoverTimer))
        cellEl.append(indicator)
      }
      cellEl.style.boxShadow = match === 'active' ? 'inset 0 0 0 2px #9a5700' : ''
      if (match) {
        cellEl.dataset.spreadsheetSearch = match
        cellEl.dataset.spreadsheetRow = `${sourceRowIndex}`
        cellEl.dataset.spreadsheetCol = `${dataColIndex}`
        cellEl.style.background = match === 'active' ? '#ffbf47' : '#fff1a8'
      } else {
        delete cellEl.dataset.spreadsheetSearch
        delete cellEl.dataset.spreadsheetRow
        delete cellEl.dataset.spreadsheetCol
      }
    }) as unknown as string
  }

  return {
    ROW_KEY: ROW_KEY_FIELD,
    DISABLED: true,
    HEIGHT: hostHeight > 0 ? hostHeight : 240,
    MAX_HEIGHT: hostHeight > 0 ? hostHeight : 240,
    HEADER_HEIGHT: scaledHeaderHeight,
    CELL_HEIGHT: scaledCellHeight,
    CELL_WIDTH: scaledCellWidth,
    CELL_PADDING: scaledPadding,
    CELL_LINE_HEIGHT,
    COLUMNS_VERTICAL_ALIGN: 'middle',
    HEADER_FONT: getHeaderFont(normalizedScale),
    BODY_FONT: getBodyFont(normalizedScale),
    BORDER_RADIUS: 0,
    BORDER_COLOR: darkMode ? EXCEL_DARK_GRID : EXCEL_GRID,
    HEADER_BG_COLOR: darkMode ? EXCEL_DARK_HEADER_BG : EXCEL_HEADER_BG,
    BODY_BG_COLOR: darkMode ? EXCEL_DARK_BODY_BG : '#ffffff',
    HEADER_TEXT_COLOR: darkMode ? EXCEL_DARK_HEADER_TEXT : EXCEL_HEADER_TEXT,
    BODY_TEXT_COLOR: darkMode ? EXCEL_DARK_BODY_TEXT : '#202124',
    READONLY_COLOR: darkMode ? EXCEL_DARK_BODY_BG : '#ffffff',
    READONLY_TEXT_COLOR: darkMode ? EXCEL_DARK_BODY_TEXT : '#202124',
    EDIT_BG_COLOR: darkMode ? '#18212f' : '#ffffff',
    PLACEHOLDER_COLOR: darkMode ? '#94a3b8' : '#8a94a3',
    SCROLLER_COLOR: darkMode ? '#475569' : '#c1c7d0',
    SCROLLER_TRACK_SIZE: VERTICAL_SCROLLBAR_TRACK_WIDTH,
    SCROLLER_FOCUS_COLOR: darkMode ? '#64748b' : '#9aa0a6',
    SELECT_ROW_COL_BG_COLOR: EXCEL_GREEN_SOFT,
    SELECT_AREA_COLOR: 'rgba(33, 163, 102, 0.14)',
    SELECT_BORDER_COLOR: EXCEL_GREEN,
    AUTOFILL_POINT_BORDER_COLOR: EXCEL_GREEN,
    ENABLE_SELECTOR: true,
    ENABLE_SELECTOR_SINGLE: false,
    ENABLE_SELECTOR_SPAN_COL: true,
    ENABLE_SELECTOR_SPAN_ROW: true,
    ENABLE_SELECTOR_ALL_ROWS: true,
    ENABLE_SELECTOR_ALL_COLS: true,
    SELECTOR_AREA_MIN_X: DATA_AREA_MIN_COL_INDEX,
    ENABLE_CONTEXT_MENU: false,
    ENABLE_HEADER_CONTEXT_MENU: false,
    ENABLE_AUTOFILL: true,
    ENABLE_AUTOFILL_SPAN_COL: true,
    ENABLE_AUTOFILL_SPAN_ROW: true,
    ENABLE_PASTER: false,
    ENABLE_HISTORY: false,
    ENABLE_RESIZE_COLUMN: resizableColumns,
    ENABLE_RESIZE_COLUMN_TEXT: resizableColumns,
    RESIZE_COLUMN_LINE_COLOR: EXCEL_GREEN,
    RESIZE_COLUMN_TEXT_BG_COLOR: EXCEL_GREEN,
    RESIZE_COLUMN_MIN_WIDTH: RESIZABLE_COLUMN_MIN_WIDTH,
    ENABLE_RESIZE_ROW: resizableRows,
    RESIZE_ROW_LINE_COLOR: EXCEL_GREEN,
    RESIZE_ROW_MIN_HEIGHT: scaleNumber(RESIZABLE_ROW_MIN_HEIGHT, normalizedScale),
    ENABLE_KEYBOARD: true,
    // The table finder only indexes loaded rows and competes with the viewer's
    // workbook-wide search shortcut. Keep one search owner for all integrations.
    ENABLE_FINDER: false,
    ENABLE_COPY: true,
    BEFORE_COPY_METHOD: copySelection
      ? (params) => {
        copySelection(params as SpreadsheetCopyParams)
        return undefined
      }
      : undefined,
    // 预览态只开放“拖动扩选”的交互，不允许真正写回单元格内容。
    BEFORE_AUTOFILL_DATA_METHOD: () => [],
    SPAN_METHOD: spanMethod,
    HEADER_CELL_STYLE_METHOD: headerStyleMethod,
    BODY_CELL_STYLE_METHOD: styleMethod,
    BODY_CELL_RENDER_METHOD: renderMethod as any,
    BODY_CELL_FORMATTER_METHOD: ({ row, rowIndex, colIndex, column, value }) => {
      if (isHiddenVirtualRow(row as VirtualRow)) {
        return ''
      }
      if (colIndex === 0) {
        const displayIndex = rowIndex + 1 - virtualState.indexOffset
        return displayIndex > 0 ? `${displayIndex}` : ''
      }
      if (getRowState(row as VirtualRow) !== RowState.Loaded) {
        return ''
      }
      if (getProjectedMerge(rowIndex, colIndex, column)) {
        return ''
      }
      const currentRow = row as VirtualRow
      const style = scaleCellStyle(virtualState.cellCache.get(getCellCacheKey(rowIndex, colIndex, column)), normalizedScale)
      const dataColIndex = getDataColumnIndex(column, colIndex)
      const measureDocument = typeof document === 'undefined' ? undefined : document
      const overflowLayout = getExcelOverflowLayout(
        virtualState,
        currentRow,
        rowIndex,
        dataColIndex,
        column,
        style,
        value,
        normalizedScale,
        measureDocument
      )
      const mirror = !hasRenderableValue(value)
        ? getLeftOverflowMirror(
          virtualState,
          currentRow,
          rowIndex,
          dataColIndex,
          normalizedScale,
          measureDocument
        )
        : undefined
      if (shouldRenderTextInOverlay(style, column) || overflowLayout || mirror || searchCell?.(rowIndex, dataColIndex)) {
        return ''
      }
      if (value === null || value === undefined) {
        return ''
      }
      return `${value}`
    }
  }
}
