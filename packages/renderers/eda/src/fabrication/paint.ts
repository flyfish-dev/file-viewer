import { TAU, type Arc, type Bounds, type Vertex } from './geometry.js'
import type { Layer, Plot, Trace } from './plot.js'
import type { projectToolpath } from './toolpath.js'

type Context = CanvasRenderingContext2D
function curve(c: Context, arc: Arc) {
  c.arc(arc.cx, arc.cy, arc.radius, arc.start, arc.start + arc.sweep, arc.sweep < 0)
}

function trace(c: Context, mark: Trace, scale: number) {
  c.beginPath()
  for (const path of mark.paths) {
    if (!path.length) continue
    c.moveTo(path[0].x, path[0].y)
    for (let i = 1; i < path.length; i++) {
      const p: Vertex = path[i]
      if (p.arc) curve(c, p.arc)
      else c.lineTo(p.x, p.y)
    }
    if (mark.width === undefined) c.closePath()
  }
  if (mark.width === undefined) c.fill('evenodd')
  else {
    c.lineCap = mark.butt ? 'butt' : 'round'
    c.lineWidth = Math.max(1 / scale, mark.width)
    c.stroke()
  }
}

export function context2d(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is unavailable')
  return ctx
}

// Cropped compositing isolates holes in a flash from underlying copper, and
// clear polarities in one layer from the other layers in the stack.
function viewport(c: Context, box: Bounds) {
  const m = c.getTransform()
  const x = (box.left + box.right) / 2,
    y = (box.top + box.bottom) / 2
  const w = (box.right - box.left) / 2,
    h = (box.top - box.bottom) / 2
  const dx = Math.abs(m.a * w) + Math.abs(m.c * h) + 2
  const dy = Math.abs(m.b * w) + Math.abs(m.d * h) + 2
  const cx = m.a * x + m.c * y + m.e,
    cy = m.b * x + m.d * y + m.f
  const left = Math.max(0, Math.floor(cx - dx)),
    top = Math.max(0, Math.floor(cy - dy))
  return {
    left,
    top,
    width: Math.min(c.canvas.width, Math.ceil(cx + dx)) - left,
    height: Math.min(c.canvas.height, Math.ceil(cy + dy)) - top,
    m
  }
}

export function paintPlot(c: Context, image: Plot, color: string, scale: number) {
  const buffers: HTMLCanvasElement[] = []
  let remainingPixels = 80_000_000
  function compose(target: Context, part: Plot, zoom: number, depth: number, remove: boolean) {
    const { left, top, width, height, m } = viewport(target, part.box)
    if (width < 1 || height < 1) return
    remainingPixels -= width * height
    if (remainingPixels < 0) throw new RangeError('Compositing limit exceeded')
    const canvas = (buffers[depth] ??= target.canvas.ownerDocument.createElement('canvas'))
    if (canvas.width < width || canvas.height < height) {
      canvas.width = width
      canvas.height = height
    }
    const isolated = context2d(canvas)
    isolated.setTransform(1, 0, 0, 1, 0, 0)
    isolated.clearRect(0, 0, width, height)
    isolated.setTransform(m.a, m.b, m.c, m.d, m.e - left, m.f - top)
    render(isolated, part, zoom, depth + 1)
    target.save()
    target.setTransform(1, 0, 0, 1, 0, 0)
    target.globalCompositeOperation = remove ? 'destination-out' : 'source-over'
    target.drawImage(canvas, 0, 0, width, height, left, top, width, height)
    target.restore()
  }
  function render(ctx: Context, part: Plot, zoom: number, depth: number, invert = false) {
    ctx.fillStyle = ctx.strokeStyle = color
    for (const mark of part.marks) {
      const clear = !!mark.clear !== invert
      ctx.globalCompositeOperation = clear ? 'destination-out' : 'source-over'
      if ('image' in mark) {
        ctx.save()
        ctx.translate(mark.x, mark.y)
        if (mark.angle) ctx.rotate(mark.angle)
        if (mark.sx !== undefined || mark.sy !== undefined) ctx.scale(mark.sx ?? 1, mark.sy ?? 1)
        const z = zoom * Math.abs(mark.sx ?? 1)
        // A solid stamp has no holes requiring an isolated buffer. Applying its
        // polarity directly also avoids allocating a mask per drill hit.
        if (mark.sequence || !mark.image.hasClear) render(ctx, mark.image, z, depth, clear)
        else compose(ctx, mark.image, z, depth, clear)
        ctx.restore()
      } else trace(ctx, mark, zoom)
    }
  }
  if (!image.marks.length) return
  c.save()
  try {
    if (image.hasClear) compose(c, image, scale, 0, false)
    else render(c, image, scale, 0)
  } finally {
    c.restore()
    for (const canvas of buffers) canvas.width = canvas.height = 0
  }
}

export const boardColors: Record<Layer['kind'], string> = {
  copper: '#f1a961',
  ink: '#f2f8fd',
  mask: '#45cfa0',
  paste: '#a6def6',
  outline: '#f9da84',
  drill: '#051118',
  other: '#9facba'
}

const palette = ['#6ce4bd', '#ffc077', '#80b7ff', '#ec96c8', '#d7e57f', '#b9a4ff']
export function paintPath(
  c: Context,
  view: ReturnType<typeof projectToolpath>,
  scale: number,
  showTravel: boolean
) {
  c.lineCap = 'round'
  c.lineJoin = 'round'
  // Batch adjacent moves by pen. Rapid travel stays underneath the tool cuts.
  for (const travel of [true, false]) {
    if (travel && !showTravel) continue
    c.lineWidth = (travel ? 1 : 1.65) / scale
    c.setLineDash(travel ? [5 / scale, 4 / scale] : [])
    let current = '',
      pending = 0
    for (const { path, arc, tool, travel: rapid } of view.paths) {
      if (rapid !== travel) continue
      const color = travel ? '#7790a2' : palette[Math.abs(Math.trunc(tool)) % palette.length]
      if (color !== current || pending >= 2048) {
        if (pending) c.stroke()
        pending = 0
        c.beginPath()
        c.strokeStyle = current = color
      }
      c.moveTo(path[0].x, path[0].y)
      if (arc) curve(c, arc)
      else for (let i = 1; i < path.length; i++) c.lineTo(path[i].x, path[i].y)
      pending++
    }
    if (pending) c.stroke()
  }
  c.setLineDash([])
  const first = view.paths[0].path[0]
  c.beginPath()
  c.arc(first.x, first.y, 3 / scale, 0, TAU)
  c.fillStyle = '#ffffff'
  c.fill()
}
