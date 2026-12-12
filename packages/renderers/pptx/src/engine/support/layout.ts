const CSS_PX_PER_INCH = 96
const EMU_PER_INCH = 914_400

const emuToPx = (value: number) => value * CSS_PX_PER_INCH / EMU_PER_INCH

export const DRAWINGML_SINGLE_LINE_HEIGHT = 1.2

export const DRAWINGML_TABLE_CELL_DEFAULT_INSETS = Object.freeze({
  top: emuToPx(45_720),
  right: emuToPx(91_440),
  bottom: emuToPx(45_720),
  left: emuToPx(91_440),
})

export type DrawingMlTableCellInsetAttributes = Partial<Record<
  'marT' | 'marR' | 'marB' | 'marL',
  string | number
>>

export type DrawingMlTableGridColumn = string | number | undefined | null

const resolveInset = (value: string | number | undefined, fallback: number) => {
  if (value === undefined || value === null || value === '') {
    return fallback
  }
  const numeric = Number(value)
  return Number.isFinite(numeric) ? emuToPx(numeric) : fallback
}

/** Resolve the CT_TableCellProperties insets, including ECMA-376 defaults. */
export const resolveDrawingMlTableCellInsets = (
  attributes: DrawingMlTableCellInsetAttributes = {},
) => ({
  top: resolveInset(attributes.marT, DRAWINGML_TABLE_CELL_DEFAULT_INSETS.top),
  right: resolveInset(attributes.marR, DRAWINGML_TABLE_CELL_DEFAULT_INSETS.right),
  bottom: resolveInset(attributes.marB, DRAWINGML_TABLE_CELL_DEFAULT_INSETS.bottom),
  left: resolveInset(attributes.marL, DRAWINGML_TABLE_CELL_DEFAULT_INSETS.left),
})

/**
 * DrawingML defines a table's width as the sum of its grid-column widths.
 * The enclosing graphicFrame extent can be stale after a table is resized.
 */
export const resolveDrawingMlTableGridWidth = (
  columns: DrawingMlTableGridColumn[] = [],
) => {
  if (columns.length === 0) {
    return undefined
  }
  let width = 0
  for (const column of columns) {
    const numeric = Number(column)
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return undefined
    }
    width += numeric
  }
  return width > 0 ? width : undefined
}

export type DrawingMlTextDirection =
  | 'horz'
  | 'vert'
  | 'vert270'
  | 'eaVert'
  | 'mongolianVert'
  | 'wordArtVert'
  | 'wordArtVertRtl'
  | string

export interface DrawingMlTextRotationOptions {
  shapeRotation?: number
  textTransformRotation?: number
  bodyRotation?: number
  direction?: DrawingMlTextDirection
  upright?: boolean
  /** The shape's `a:xfrm/@flipV`; PowerPoint keeps the text readable by
   * rotating it 180 degrees inside a vertically flipped shape. */
  flipV?: boolean
}

export const normalizeDrawingMlRotation = (value: number) => {
  if (!Number.isFinite(value)) {
    return 0
  }
  const normalized = value % 360
  return normalized < 0 ? normalized + 360 : normalized
}

const directionRotation = (direction: DrawingMlTextDirection | undefined) => {
  switch (direction) {
    case 'vert270':
      return 270
    case 'vert':
    case 'eaVert':
    case 'mongolianVert':
    case 'wordArtVert':
    case 'wordArtVertRtl':
      return 90
    default:
      return 0
  }
}

/**
 * Compose the text frame, body and writing-direction rotations. `txXfrm`
 * replaces the shape transform for SmartArt text; it never implies 90 degrees
 * by itself. `upright` removes the inherited shape rotation while preserving
 * explicit text/body direction. A vertically flipped shape is mirrored by the
 * parent transform, so its text needs an extra 180 degrees to stay readable.
 */
export const resolveDrawingMlTextRotation = ({
  shapeRotation = 0,
  textTransformRotation,
  bodyRotation = 0,
  direction = 'horz',
  upright = false,
  flipV = false,
}: DrawingMlTextRotationOptions) => {
  const frameRotation = textTransformRotation ?? (upright ? 0 : shapeRotation)
  return normalizeDrawingMlRotation(
    frameRotation + bodyRotation + directionRotation(direction) + (flipV ? 180 : 0),
  )
}
