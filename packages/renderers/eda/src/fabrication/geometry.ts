/** Display coordinates are millimetres, with positive y pointing up. */
export type Point = { x: number; y: number }
export type Arc = { cx: number; cy: number; radius: number; start: number; sweep: number }
export type Vertex = Point & { arc?: Arc }
export type Bounds = { left: number; bottom: number; right: number; top: number }
export const TAU = 2 * Math.PI

export const bounds = (): Bounds => ({
  left: Infinity,
  right: -Infinity,
  top: -Infinity,
  bottom: Infinity
})

export function extend(box: Bounds, x: number, y: number, padding = 0) {
  if (!Number.isFinite(x + y + padding) || Math.max(Math.abs(x), Math.abs(y), padding) > 1e8) {
    throw new RangeError('Invalid geometry')
  }
  box.left = Math.min(box.left, x - padding)
  box.right = Math.max(box.right, x + padding)
  box.bottom = Math.min(box.bottom, y - padding)
  box.top = Math.max(box.top, y + padding)
}

export function includeArc(box: Bounds, arc: Arc, pad = 0) {
  // The extremum may be between the two endpoints, even on a short arc.
  const { start, sweep, cx, cy, radius } = arc
  for (let i = 0; i < 4; i++) {
    const angle = (Math.PI / 2) * i
    const span = ((angle - start) * Math.sign(sweep) + 2 * TAU) % TAU
    if (span <= Math.abs(sweep) + 1e-9)
      extend(box, cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius, pad)
  }
}

export function centerArc(
  a: Point,
  b: Point,
  cx: number,
  cy: number,
  clockwise: boolean
): Arc | undefined {
  const radius = Math.hypot(a.x - cx, a.y - cy)
  if (!radius || !Number.isFinite(radius)) return
  const start = Math.atan2(a.y - cy, a.x - cx)
  const delta = Math.atan2(b.y - cy, b.x - cx) - start
  const sweep = clockwise ? (delta < 0 ? delta : delta - TAU) : delta > 0 ? delta : delta + TAU
  return { cx, cy, radius, start, sweep }
}

export function radiusArc(a: Point, b: Point, r: number, clockwise: boolean) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  if (!length || length > 2 * Math.abs(r) + 1e-6) return
  const h =
    (Math.sqrt(Math.max(0, r * r - (length * length) / 4)) / length) *
    (clockwise !== r < 0 ? -1 : 1)
  return centerArc(a, b, (a.x + b.x) / 2 - dy * h, (a.y + b.y) / 2 + dx * h, clockwise)
}

export function check(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Preview cancelled', 'AbortError')
}

/** Cancellable, bounded parsing without a Worker bootstrap for each tiny board file. */
export function readPlotText(buffer: ArrayBuffer, signal?: AbortSignal) {
  check(signal)
  if (buffer.byteLength > 16 * 1024 * 1024) throw new RangeError('Layer exceeds preview limit')
  const text = new TextDecoder().decode(buffer)
  if (text.includes('\0')) throw new Error('Expected a text layer')
  return text
}

export function cooperate(signal?: AbortSignal) {
  return new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => check(signal))
}
