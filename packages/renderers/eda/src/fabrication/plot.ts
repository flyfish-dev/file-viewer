import {
  bounds,
  extend,
  includeArc,
  TAU,
  type Bounds,
  type Point,
  type Vertex
} from './geometry.js'

/** A zero width draws a hairline. Omitted widths represent even-odd fills. */
export type Trace = { paths: Vertex[][]; width?: number; butt?: boolean }
// Repeat and block sequences replay their individual polarities. An aperture
// is a single mask, whose holes must leave existing content untouched.
export type Stamp = {
  image: Plot
  x: number
  y: number
  angle?: number
  sx?: number
  sy?: number
  sequence?: boolean
}
export type Mark = (Trace | Stamp) & { clear?: boolean }
export type Plot = { marks: Mark[]; box: Bounds; weight: number; depth: number; hasClear: boolean }
export type Layer = {
  name: string
  side: 'top' | 'bottom' | 'inner' | 'both'
  kind: 'copper' | 'mask' | 'ink' | 'paste' | 'outline' | 'drill' | 'other'
  plot: Plot
  warnings: number
}
export const plot = (): Plot => ({ marks: [], box: bounds(), weight: 0, depth: 0, hasClear: false })
export const MAX_WEIGHT = 600_000

export function draw(image: Plot, mark: Mark) {
  const box = image.box
  if ('image' in mark) {
    if (mark.image === image) throw new SyntaxError('Recursive image')
    if (!mark.image.marks.length) return
    if (mark.sequence && mark.image.hasClear) image.hasClear = true
    const { left, right, bottom, top } = mark.image.box
    const { sx = 1, sy = 1, angle = 0 } = mark
    const cos = Math.cos(angle),
      sin = Math.sin(angle)
    for (const x of [left * sx, right * sx]) {
      for (const y of [bottom * sy, top * sy]) {
        extend(box, mark.x + x * cos - y * sin, mark.y + x * sin + y * cos)
      }
    }
    image.weight += mark.image.weight + 1
    image.depth = Math.max(image.depth, mark.image.depth + 1)
  } else {
    const pad = Math.max(0, mark.width ?? 0) / 2
    for (const path of mark.paths) {
      image.weight += path.length + 1
      for (const v of path) {
        extend(box, v.x, v.y, pad)
        if (v.arc) includeArc(box, v.arc, pad)
      }
    }
  }
  if (image.weight > MAX_WEIGHT || image.depth > 12) throw new RangeError('Layer too complex')
  if (mark.clear) image.hasClear = true
  image.marks.push(mark)
}

export function disc(x: number, y: number, diameter: number): Vertex[] {
  if (diameter < 0) throw new SyntaxError('Negative diameter')
  const radius = diameter / 2
  return [
    { x: x + radius, y },
    { x: x + radius, y, arc: { cx: x, cy: y, radius, start: 0, sweep: TAU } }
  ]
}

export function rectangle(x: number, y: number, w: number, h: number): Point[] {
  const a = w / 2,
    b = h / 2
  return [
    { x: x - a, y: y - b },
    { x: x + a, y: y - b },
    { x: x + a, y: y + b },
    { x: x - a, y: y + b }
  ]
}

export function polygon(x: number, y: number, sides: number, diameter: number): Point[] {
  if (!Number.isInteger(sides) || sides < 3 || sides > 128) throw new RangeError('Invalid polygon')
  return Array.from({ length: sides }, (_, i) => ({
    x: x + (Math.cos((i * TAU) / sides) * diameter) / 2,
    y: y + (Math.sin((i * TAU) / sides) * diameter) / 2
  }))
}

const DETECT_LAYER_SIDE_RULES = [
  ['top', /\btop\b/, /^gt[lsopa]$/, null],
  ['bottom', /\bbot(?:tom)?\b/, /^gb[lsopa]$/, null],
  ['inner', /\binr\b/, null, null],
  ['top', null, null, /(?:^|[_.-])(?:f|top)[_.-]/],
  ['bottom', null, null, /(?:^|[_.-])(?:b|bot|bottom)[_.-]/]
] as const

function detectLayerSide(id: string, type: string, hint: string): Layer['side'] {
  for (const [result, hintRe, typeRe, idRe] of DETECT_LAYER_SIDE_RULES) {
    if (hintRe?.test(hint) || typeRe?.test(type) || idRe?.test(id)) return result
  }
  return 'both'
}

const DETECT_LAYER_KIND_RULES = [
  ['drill', /plated|drill|rout/, /^(drl|xln|exc|ncd|xnc|excellon|gdd)$/, null],
  ['outline', /profile|outline/, /^(gko|gm1|gml)$/, /edge[_-]?cuts/],
  ['ink', /legend|silk/, /^g[bt]o$/, /silk/],
  ['mask', /mask/, /^g[bt]s$/, /mask/],
  ['paste', /paste/, /^g[bt]p$/, /paste/],
  ['copper', /copper/, /^g[bt]l$/, /[_.-]cu\./]
] as const

function detectLayerKind(id: string, type: string, hint: string): Layer['kind'] {
  for (const [result, hintRe, typeRe, idRe] of DETECT_LAYER_KIND_RULES) {
    if (hintRe.test(hint) || typeRe.test(type) || idRe?.test(id)) return result
  }
  return 'other'
}

export function layerInfo(
  name: string,
  type: string,
  role: string
): Pick<Layer, 'name' | 'side' | 'kind'> {
  const id = name.toLowerCase()
  const hint = role.toLowerCase()
  return {
    name,
    side: detectLayerSide(id, type, hint),
    kind: detectLayerKind(id, type, hint)
  }
}
