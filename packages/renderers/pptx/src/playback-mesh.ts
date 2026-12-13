import type { PptxSlideTransition } from './playback-types'

export type Point = readonly [number, number]
type Vec = [number, number, number]
export interface Face {
  polygon: Point[]
  center: Point
  order: number
}
export type Surface = {
  faces: Face[]
  translucentFold?: boolean
  vertex(face: Face, point: Point, t: number): Vec
  alpha(face: Face, t: number): number
  keyTimes?(face: Face): number[]
}
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const smooth = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
const tau = 2 * Math.PI
const drape = { rows: 12, start: 0.308, duration: 0.192, exponent: 1.27 } as const
const noise = (n: number) => {
  const x = Math.sin(7.73 + n * 127.1) * 43758.5453
  return x - Math.floor(x)
}
const rectangle = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h]
]

function clipToSlide(poly: Point[]) {
  for (const [axis, edge, sign] of [
    [0, 0, 1],
    [0, 1, -1],
    [1, 0, 1],
    [1, 1, -1]
  ] as const) {
    const input = poly
    poly = []
    for (let i = 0; i < input.length; i++) {
      const a = input[(i + input.length - 1) % input.length],
        b = input[i]
      const inside = (p: Point) => sign * (p[axis] - edge) >= 0
      if (inside(a) !== inside(b)) {
        const s = (edge - a[axis]) / (b[axis] - a[axis])
        poly.push([a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])])
      }
      if (inside(b)) poly.push(b)
    }
  }
  return poly.filter((p, i) => {
    const prev = poly[(i + poly.length - 1) % poly.length]
    return Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-7
  })
}

// Signed unit normal in physical slide space. Reflect only the portion
// beyond the crease. Both faces stay attached even when the crease cuts
// through a corner or the author reverses either axis.
export function peelFold(tr: PptxSlideTransition, aspect: number) {
  const slope = 0.83
  const unit = 1 / Math.hypot(1, slope)
  const nx = tr.mirrorX || tr.direction === 'right' ? -unit : unit
  const ny = (tr.mirrorY || tr.direction === 'down' ? -unit : unit) * slope
  const start = Math.min(0, nx) + Math.min(0, ny) * aspect
  const edge = (t: number) =>
    start + unit * (1 + slope * aspect) * (1.06 - 1.12 * smooth((t - 0.125) / 0.8))
  return { nx, ny, edge }
}

function tessellate(tr: PptxSlideTransition, incoming: boolean): Face[] {
  const polys: Point[][] = []
  const { effect, pattern } = tr
  if (effect === 'fracture') {
    const center: Point = [0.5, 0.5]
    const count = 5
    const rim = (n: number): Point => {
      const side = Math.floor(n / count) % 4,
        step = n % count
      const a = (step + (step ? 0.89 * (noise(n) - 0.5) : 0)) / count
      return side === 0 ? [a, 0] : side === 1 ? [1, a] : side === 2 ? [1 - a, 1] : [0, 1 - a]
    }
    for (let i = 0; i < 4 * count; i++) polys.push([center, rim(i), rim(i + 1)])
  } else if (effect === 'warp' || effect === 'peelOff') {
    // Zoom is a planar projection. Tiling an affine plane into triangles
    // lets the ground colour leak through their antialiased edges.
    polys.push(rectangle(0, 0, 1, 1))
  } else if (effect === 'glitter' || effect === 'honeycomb') {
    const hex = pattern === 'hexagon' || effect === 'honeycomb'
    const upright = effect === 'honeycomb'
    // The arriving sheet fits nine columns across the page. Alternate
    // rows sit half a cell in, with the top and bottom sealed separately.
    const dx = upright ? 1 / (incoming ? 9 : 8.5) : 1 / 8,
      dy = upright ? dx * (9 / 8) : 1 / 5
    const outline = hex
      ? [
          [-2 / 3, 0],
          [-1 / 3, -0.5],
          [1 / 3, -0.5],
          [2 / 3, 0],
          [1 / 3, 0.5],
          [-1 / 3, 0.5]
        ]
      : [
          [-1, 0],
          [0, -0.5],
          [1, 0],
          [0, 0.5]
        ]
    for (let x = 0; x <= 8; x++)
      for (let y = -1; y <= (upright ? 9 : 5); y++) {
        polys.push(
          clipToSlide(
            outline.map(([u, v]) => {
              const alternate = y + (x % 2) / 2 + v
              return upright
                ? [0.5 + (alternate - (incoming ? 4.5 : 4.23)) * dx, 0.5 + (x + u - 4) * dy]
                : [(x + u) * dx, alternate * dy]
            })
          )
        )
      }
  } else if (effect === 'shred' && pattern !== 'rectangle') {
    // Rip neighbouring strips at different heights, with no common
    // horizontal seam or holes in the original sheet.
    const count = 22
    let left = 0
    for (let i = 0; i < count; i++) {
      const cut = 0.18 + 0.64 * noise(i)
      const right = i + 1 === count ? 1 : (i + 1 + 0.62 * (noise(i + count) - 0.5)) / count
      polys.push(rectangle(left, 0, right - left, cut), rectangle(left, cut, right - left, 1 - cut))
      left = right
    }
  } else if (effect === 'origami') {
    // Fold a diamond base along the breast, wing roots and tail. Each
    // neighbouring triangle uses the same crease vertices, including at
    // the two outer edges where the tips fold back onto the wings.
    const xs = [0, 0.25, 0.5, 0.75, 0.94, 1]
    const ys = [0, 0.375, 0.5, 0.625, 1]
    for (let row = 1; row < ys.length; row++) {
      for (let col = 1; col < xs.length; col++) {
        const [a, b, c, d] = rectangle(
          xs[col - 1],
          ys[row - 1],
          xs[col] - xs[col - 1],
          ys[row] - ys[row - 1]
        )
        if (row <= 2 === col <= 2) polys.push([a, b, c], [a, c, d])
        else polys.push([a, b, d], [b, c, d])
      }
    }
  } else if (effect === 'airplane') {
    // The outer offcuts slide apart. Only the four panels between the
    // cuts remain joined at the nose as the keel folds up.
    const nose: Point = [0.5, 0]
    const edge: Point[] = [0.1, 0.42, 0.5, 0.58, 0.9].map((x) => [x, 1])
    polys.push([nose, [0, 0], [0, 1], edge[0]])
    for (let i = 1; i < edge.length; i++) polys.push([nose, edge[i - 1], edge[i]])
    polys.push([nose, [1, 0], [1, 1], edge[4]])
  } else {
    const [cols, rows, triangles] = surfaceGrid(tr)
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const [a, b, c, d] = rectangle(i / cols, j / rows, 1 / cols, 1 / rows)
        if (triangles) polys.push([a, b, c], [a, c, d])
        else polys.push([a, b, c, d])
      }
  }
  // Asymmetric crease patterns must mirror the source cuts as well as
  // the subsequent motion. Keep every shared vertex in the same order.
  if (effect === 'airplane' || effect === 'origami') {
    const right = tr.mirrorX || tr.direction === 'right'
    const down = tr.mirrorY || tr.direction === 'down'
    if (right || down) {
      for (let i = 0; i < polys.length; i++)
        polys[i] = polys[i].map(([x, y]) => [right ? 1 - x : x, down ? 1 - y : y])
    }
  }
  return polys
    .filter((p) => p.length >= 3)
    .map((polygon, order) => ({
      polygon,
      order,
      center: polygon.reduce<[number, number]>(
        (p, q) => [p[0] + q[0] / polygon.length, p[1] + q[1] / polygon.length],
        [0, 0]
      )
    }))
}

// Use continuous triangles only for bending material. A rigid panel is
// a single textured element, regardless of the output resolution.
function surfaceGrid({ effect, orientation }: PptxSlideTransition): [number, number, boolean] {
  const vertical = orientation === 'vertical'
  switch (effect) {
    case 'curtains':
      return [20, 3, true]
    case 'wind':
      return [10, 6, true]
    case 'drape':
      return [2, drape.rows, true]
    case 'pageCurl':
      return [16, 1, false]
    case 'checker':
      return vertical ? [5, 7, false] : [7, 5, false]
    case 'comb':
      return vertical ? [7, 1, false] : [1, 7, false]
    case 'blinds':
    case 'blinds3d':
    case 'doors':
    case 'window': {
      const count = effect === 'blinds' ? 18 : effect === 'blinds3d' ? 8 : 2
      return vertical ? [count, 1, false] : [1, count, false]
    }
    default:
      return [7, 5, effect === 'ripple' || effect === 'crush' || effect === 'prestige']
  }
}

function spin(p: Vec, ax: number, ay: number, az: number): Vec {
  const [x, y, z] = p
  const v = Math.cos(ax) * y - Math.sin(ax) * z,
    w = Math.sin(ax) * y + Math.cos(ax) * z
  const u = Math.cos(ay) * x + Math.sin(ay) * w
  return [
    Math.cos(az) * u - Math.sin(az) * v,
    Math.sin(az) * u + Math.cos(az) * v,
    -Math.sin(ay) * x + Math.cos(ay) * w
  ]
}

// Ripple's direction is the destination corner, opposite the wave source.
export function waveOrigin(variant?: string): Point {
  return variant ? [variant.includes('l') ? 1 : 0, variant.includes('u') ? 1 : 0] : [0.5, 0.5]
}

// Cache the scatter schedule, not a vertex array for every frame. Adjacent
// columns are staggered to avoid clearing a whole ring in a single frame.
export function honeycombSheet(tr: PptxSlideTransition, aspect: number, incoming: boolean) {
  const faces = tessellate(tr, incoming)
  const end = faces.map(({ order, polygon, center: [x, y] }) => {
    const n = noise(order)
    if (incoming) {
      // The clipped perimeter closes only as the rest of the page
      // becomes continuous. Never scatter those offcuts into the scene.
      if (polygon.length < 6) return 0.045
      return 0.097 + 0.642 * n ** 0.98
    }
    const ring = clamp(Math.hypot(x - 0.5, (y - 0.5) * aspect) * 12)
    const band = Math.round(x * 17 + 1) % 3
    // The last visible tiles pass the near plane together. Holding their
    // capped projection on screen makes the retreating sheet look stuck.
    return Math.min(5 / 12, 0.18 + ring * (0.02 + 0.3 * ((band + n) / 3) ** 0.64))
  })
  const scale = (t: number) => 1 - 0.103 * smooth(t / 0.0625)
  const alpha = (face: Face, t: number) => 1 - smooth((t / end[face.order] - 0.91) / 0.09)
  const vertex = (face: Face, [x, y]: Point, t: number): Vec => {
    const [cx, cy] = face.center
    const k = scale(t)
    return [cx + (x - cx) * k, cy + (y - cy) * k, 0]
  }
  return { faces, alpha, vertex, scale, last: Math.max(...end) }
}

// Coordinates are slide fractions. Depth uses slide width so the camera and
// tessellation have the same scale at any playback zoom or aspect ratio.
export function buildSurface(tr: PptxSlideTransition, aspect: number, incoming = false): Surface {
  if (tr.effect === 'honeycomb') return honeycombSheet(tr, aspect, incoming)
  const faces = tessellate(tr, incoming),
    { effect } = tr
  const fold = effect === 'peelOff' && peelFold(tr, aspect)
  const mirrorX = tr.mirrorX || tr.direction === 'right',
    mirrorY = tr.mirrorY || tr.direction === 'down'
  const flip = (x: number, mirror: boolean | undefined) => (mirror ? 1 - x : x)
  const origin = waveOrigin(tr.variant)
  const directional = (x: number, y: number) =>
    tr.direction === 'up' || tr.direction === 'down' ? y : x
  const stripDuration = (x: number) => (incoming ? 0.373 - 0.06 * x : 0.61 - 0.042 * x)
  function phase(f: Face, t: number) {
    const [x, y] = f.center,
      n = noise(f.order)
    switch (effect) {
      case 'ripple':
        return clamp((t - Math.hypot(x - origin[0], (y - origin[1]) * aspect) * 0.43) / 0.47)
      case 'glitter':
        return clamp((t - 0.33 * directional(flip(x, mirrorX), flip(y, mirrorY)) - 0.18 * n) / 0.49)
      case 'shred':
        return clamp((t - 0.023 * n) / stripDuration(x))
      case 'vortex':
        return clamp((t - 0.18 * n) / 0.8)
      default:
        return t
    }
  }
  function vertex(f: Face, point: Point, t: number): Vec {
    const x = flip(point[0], mirrorX),
      y = flip(point[1], mirrorY)
    const cx = flip(f.center[0], mirrorX),
      cy = flip(f.center[1], mirrorY)
    const v: Vec = [x, y * aspect, 0]
    const put = (a: number, b: number, c: number): Vec => [
      flip(a, mirrorX),
      flip(b / aspect, mirrorY),
      c
    ]
    const p = phase(f, t),
      s = smooth(p),
      n = noise(f.order)
    if (effect === 'comb') {
      const side = f.order % 2 ? 1 : -1
      // Each pair of strips shares one leading edge. The wave starts at
      // the last tooth and accelerates towards the other side of the slide.
      const lag = 0.25 * (1 - f.order / (faces.length - 1))
      const shift = clamp(((incoming ? 1 - t : t) - lag) / 0.71) ** 2.55
      const offset = side * (incoming ? 1 - shift : -shift)
      return tr.orientation === 'vertical'
        ? put(x, (y + offset) * aspect, 0)
        : put(x + offset, y * aspect, 0)
    }
    if (effect === 'checker' || effect === 'blinds') {
      const horizontal =
        effect === 'checker' ? tr.orientation === 'vertical' : tr.orientation !== 'vertical'
      const mid = horizontal ? cy : cx
      const delta = (horizontal ? y : x) - mid
      // A blind is a triangular prism, a checker is a flat two-sided card.
      // Use one clock for both textures so the leading edges stay welded.
      const blind = effect === 'blinds'
      const crossing = blind
        ? 0.25 + Math.abs(mid - 0.5) * 0.7 + (mid - 0.5) * 0.05
        : 0.5 + (mid - 0.5) * 0.246 + (n - 0.5) * 0.159
      const travel = ((incoming ? 1 - t : t) - crossing) / (blind ? 0.48 : 0.49)
      const angle = (blind ? tau / 3 : Math.PI) * (smooth(travel + 0.5) - Number(incoming))
      const radius = blind ? 1 / (2 * faces.length * Math.sqrt(3)) : 0
      const coord = mid + delta * Math.cos(angle) - radius * Math.sin(angle)
      const z = delta * Math.sin(angle) + radius * (Math.cos(angle) - 1)
      return put(
        horizontal ? x : coord,
        (horizontal ? coord : y) * aspect,
        z * (horizontal ? aspect : 1)
      )
    }
    if (effect === 'pageCurl' && tr.doublePage) {
      // The right-hand leaf turns about the binding. The back of that leaf
      // carries the left half of the *next* spread, not a mirrored copy.
      const u = (incoming ? 1 - x : x) - 0.5
      if (u <= 0) return [point[0], point[1], 0]
      const theta = Math.PI * smooth(t) + 0.22 * (0.5 - u) * Math.sin(Math.PI * t)
      const edge = u * Math.cos(theta)
      return put(0.5 + (incoming ? -edge : edge), y * aspect, 0.21 * u * Math.sin(theta))
    }
    if (fold) {
      const { nx, ny, edge } = fold
      const d = Math.max(0, nx * point[0] + ny * point[1] * aspect - edge(t))
      return [point[0] - 2 * nx * d, point[1] - (2 * ny * d) / aspect, 0]
    }
    if (effect === 'pageCurl') {
      // The loose sheet bows up from the binding before the trailing
      // edge moves. A travelling ridge keeps the printed face visible.
      const travel = clamp((t - 0.18) / 0.6) ** 2.6 * 1.05
      const crest = 1.35 * t - 0.33
      const bend = Math.exp(-(((x - crest) / 0.32) ** 2)) * Math.sin(Math.PI * t)
      return put(x - travel - 0.04 * bend, v[1], 0.23 * bend)
    }
    if (effect === 'crush') {
      // Pull the corners further in than the edge midpoints, rolling
      // the perimeter into the creases. All folds share their vertices.
      const fold = smooth((t - 0.03) / 0.53)
      const u = x - 0.5,
        v = y - 0.5
      const k = Math.round(x * 7) + 8 * Math.round(y * 5)
      const rim = Math.max(Math.abs(u), Math.abs(v)) * 2
      const roughness = 0.195 - 0.128 * rim
      const pinch = Math.sin(Math.PI * fold)
      const fall = Math.max(0, t - 0.61)
      return put(
        x +
          ((0.4 * Math.sqrt(1 - 2 * v * v) - 1) * u + (noise(k) - 0.65) * roughness) * fold -
          0.04 * pinch,
        aspect *
          (y +
            ((0.56 * Math.sqrt(1 - 2 * u * u) - 1) * v +
              (noise(k + 61) - 0.42) * roughness +
              0.075 * u) *
              fold +
            0.034 * pinch +
            5.85 * fall * fall),
        fold * (noise(k + 137) - 0.45) * 0.115
      )
    }
    if (effect === 'prestige') {
      // Pull from a handhold in the middle. The wave reaches the free
      // corners later, so they hang below the crease as the sheet gathers.
      const pull = clamp((t - 0.4) / 0.39)
      const gather = smooth((t - 0.51) / 0.28)
      const ridge = 1 - Math.abs(2 * x - 1)
      const wave = Math.sin(Math.PI * clamp((t - 0.38 - 0.08 * y) / 0.46))
      const lift = pull ** 3.6
      return put(
        x + (0.5 - x) * gather * (y * 0.98 - 0.47) + 0.13 * lift ** 2,
        aspect * (y - lift * (1.07 - 0.27 * x + 0.32 * lift ** 3) - 0.34 * ridge * wave ** 2),
        0.14 * wave * (ridge - 0.25) + 0.12 * lift
      )
    }
    if (effect === 'wind') {
      // One billowing sheet. Deflection is a function of the shared vertex,
      // never the face, so adjacent panels cannot tear apart in the gust.
      // Integrate a ramp in wind speed. The top of the trailing edge
      // lags behind the hem as the sheet is lifted out of the frame.
      const ramp = clamp((t - 0.285) / 0.23)
      const gust = 2.5 * (0.115 * ramp * ramp + Math.max(0, t - 0.515))
      const rise = 1.56 * Math.max(0, t - 0.225) ** 1.6
      const wave = Math.sin(tau * (x * 1.82 + y * 0.39 - 1.18 * t))
      const pressure = Math.sin(Math.PI * smooth((t - 0.06) / 0.74))
      return put(
        x + gust + pressure * (0.021 * wave + 0.16 * ramp * (y - 0.32) - 0.063 * x),
        aspect * (y - rise + pressure * (0.038 * wave + 0.11 * (x - 0.66) + 0.025 * (y - 1))),
        pressure * (0.022 * wave - 0.047 * x) + rise * 0.055
      )
    }
    if (effect === 'drape') {
      // The incoming fabric unrolls from the top, with a damped rebound
      // along the free edge. Incoming meshes run from t=1 back to t=0.
      const fall = 1 - t
      // The printed side above the crease is fixed. Below it, the back
      // of the same sheet rises towards the viewer, reversing its print.
      const drop = clamp((fall - drape.start) / drape.duration) ** drape.exponent
      const swing = clamp((fall - 0.5) * 2)
      const tension = (1 - swing) * drop
      const trail = (1 - x) * tension
      const rebound = Math.sin(4 * Math.PI * swing) * tension
      const fold = Math.max(0, y - drop)
      const roll = Math.min(0.06, fold)
      const lift = roll * (1 - roll / 0.12) + 0.1 * fold
      return put(
        x + y * (0.067 * trail * Math.sin(Math.PI * swing) - 0.013 * rebound),
        aspect *
          (y -
            2 * fold -
            0.03 * (1 - drop) -
            y ** 2 * (0.072 * trail + 0.02 * tension - 0.018 * rebound)),
        aspect * (lift + 0.032 * y * rebound)
      )
    }
    if (effect === 'curtains') {
      const left = cx < 0.5,
        u = left ? x : 1 - x
      const draw = 0.44 * smooth(t / 0.34) - 0.07 * smooth((t - 0.38) / 0.19)
      const exit = smooth((t - 0.595 - 0.055 * y) / 0.25)
      const swing = 0.205 * Math.sin(((t - 0.297) * Math.PI) / 0.232) * smooth(t / 0.15)
      const pull =
        draw + 0.93 * y * swing * (1 - exit) + 0.115 * (1 - y) ** 3 * Math.sin(Math.PI * t) ** 4
      const wave = Math.sin(18 * Math.PI * u)
      const a = u * (1 - pull) - 0.38 * exit
      return put(
        left ? a : 1 - a,
        aspect * (y - 0.13 * exit * y * (1 - u) + 0.035 * pull * wave * y),
        0.05 * wave * draw + 0.15 * y * swing
      )
    }
    if (effect === 'origami') {
      // Creases converge at the tail and bill. Rotate the two wings about
      // the body independently of the climb, keeping their roots joined.
      const u = 2 * x - 1
      const v = 2 * y - 1
      const root = 1 - 0.99 * Math.abs(u)
      const fold = smooth((t - 0.025) / 0.13)
      const bank = smooth((t - 0.18) / 0.27)
      const fly = smooth((t - 0.36) / 0.645)
      const scale = 1 - 0.44 * fly
      const flap = smooth((t - 0.28) / 0.1) * Math.sin((t - 0.32) * 11 * Math.PI)
      const wing = Math.max(0, (Math.abs(v) - 0.25) / 0.75)
      const angle = 0.1 + (v < 0 ? 0.83 : 0.65) * flap
      const hinge = Math.min(0.25, Math.abs(v)) * 0.26
      const span = wing * (0.34 * root ** 2 + (v < 0 ? -0.13 : 0.36) * Math.max(0, -u) * root)
      const bill = 0.52 * Math.max(0, u - 0.88) - 0.21 * Math.max(0, u - 0.5)
      const [a, b, c] = spin(
        [
          0.34 * u + 0.03 * (v + 1) * root,
          (Math.sign(v) * (hinge * root + span * Math.cos(angle)) + bill) * aspect,
          (span * Math.sin(angle) - root * hinge - 0.03 * root) * aspect
        ],
        0.08,
        -0.1 * bank,
        -0.29 - 0.03 * bank - 0.27 * fly
      )
      const close = smooth((t - 0.025) / 0.11)
      return put(
        x + (0.5 + a * scale - x) * close + 0.78 * fly,
        (y + (0.5 - y) * fold + 0.14 * bank - 0.82 * smooth((t - 0.47) / 0.56)) * aspect +
          b * scale * fold,
        c * scale * fold
      )
    }
    if (effect === 'airplane') {
      if (f.polygon.length === 4)
        return put(x + Math.sign(cx - 0.5) * 0.52 * (t / 0.3) ** 2, y * aspect, 0)
      const u = x - 0.5
      const crease = Math.min(Math.abs(u), 0.08 * y)
      const fold = smooth((t - 0.23) / 0.3)
      const bank = smooth((t - 0.13) / 0.32)
      const glide = smooth((t - 0.32) / 0.45)
      const launch = clamp((t - 0.78) / 0.22)
      const climb = smooth(launch * 1.6)
      const scale = 1 - 0.05 * bank - 0.09 * glide - 0.26 * climb
      const [a, b, c] = spin(
        [
          (u - Math.sign(u) * crease * fold) * (1 - 0.19 * fold),
          y * aspect,
          (0.08 * y - crease - Math.abs(u) * 0.38) * fold
        ],
        -0.04 * bank - 1.39 * climb,
        0.05 * fold,
        0.78 * bank + 0.14 * glide - 1.08 * climb
      )
      return put(
        0.5 + 0.07 * smooth((t - 0.12) / 0.22) - 0.09 * glide + 1.55 * launch ** 2 + a * scale,
        (0.35 * smooth((t - 0.14) / 0.28) + 0.14 * glide - 2.54 * launch ** 2) * aspect + b * scale,
        c * scale
      )
    }
    if (effect === 'doors' || effect === 'window' || effect === 'blinds3d') {
      const horizontal = tr.orientation !== 'vertical',
        u = horizontal ? y : x,
        mid = horizontal ? cy : cx
      const count = effect === 'blinds3d' ? 8 : 2,
        index = Math.min(count - 1, Math.floor(mid * count))
      const hinge = effect === 'blinds3d' ? (index + 0.5) / count : index === 0 ? 0 : 1
      // Walk through the opening. Merely rotating panels on fixed outer
      // hinges leaves both rails visible long after the camera passes them.
      if (effect !== 'blinds3d') {
        const advance = Math.min(t, 0.66)
        const angle = advance * 0.94
        const coord = hinge + (u - hinge) * Math.cos(angle)
        const depth = 1.8 * (1.54 * advance ** 2 + 0.72 * Math.abs(u - hinge) * Math.sin(angle))
        return put(horizontal ? x : coord, (horizontal ? coord : y) * aspect, depth)
      }
      const angle = s * 0.5 * Math.PI * (index % 2 ? -1 : 1)
      const coord = hinge + (u - hinge) * Math.cos(angle)
      return put(
        horizontal ? x : coord,
        (horizontal ? coord : y) * aspect,
        (u - hinge) * Math.sin(angle) * (horizontal ? aspect : 1)
      )
    }
    if (effect === 'warp') {
      const enlarge = incoming !== !!tr.inward
      const scale = 1 + (enlarge ? 0.75 : -0.39) * s
      return [
        0.5 + (point[0] - 0.5) * scale,
        0.5 + (point[1] - 0.5) * scale,
        (enlarge ? 0.41 : -0.41) * s
      ]
    }
    if (effect === 'ripple') {
      const [ox, oy] = origin
      const dx = point[0] - ox,
        dy = (point[1] - oy) * aspect,
        dist = Math.hypot(dx, dy)
      const envelope = Math.sin(Math.PI * t) * Math.exp(-45 * (dist - 0.95 * t) ** 2) * 0.065
      const displacement = envelope * Math.sin(44 * (dist - 0.95 * t))
      return [point[0] + dx * displacement, point[1] + (dy / aspect) * displacement, displacement]
    }
    const dx = x - cx,
      dy = (y - cy) * aspect
    let centerX = cx,
      centerY = cy * aspect,
      depth = 0,
      ax = 0,
      ay = 0,
      az = 0,
      scale = 1
    switch (effect) {
      case 'fracture': {
        // First the cracks open near the impact. The rim then follows
        // the same accelerating fall, with slight independent rotation.
        const crack = smooth((t - 0.07) / 0.33)
        centerX += (cx - 0.5) * (0.045 * crack + 0.26 * t)
        centerY += (1.55 * t ** 2.48 + (cy - 0.5) * 0.077 * crack + (n - 0.28) * t * 0.128) * aspect
        depth = (n - 0.5) * 0.13 * crack
        ax = (n - 0.5) * 0.75 * s
        ay = (noise(f.order + 2) - 0.5) * 0.76 * s
        az = (n - 0.5) * (0.18 * crack + 0.67 * s)
        break
      }
      case 'glitter':
        ay = Math.PI * s * 1.5
        ax = (n - 0.5) * 2 * s
        depth = 0.14 * Math.sin(Math.PI * s)
        scale = 1 - s
        break
      case 'shred': {
        const sign = tr.inward === false ? 1 : -1
        // Tip the whole sheet around its top edge before the strips pull
        // apart. Project both halves in the same plane up to the tear.
        const drift = p * p
        const plunge = smooth((p - 0.82) / 0.18)
        const tilt = 0.24 * p + 0.76 * drift
        const edge = Math.cos((n - 0.5) * Math.PI * smooth(p * 1.57))
        const a = cx + dx * edge + (n - 0.5) * p * 0.051
        const shift = (0.093 - 0.21 * a * y) * tilt
        return put(
          a - 0.019 * drift + 0.155 * plunge,
          aspect * (y + shift + sign * (0.07 + 0.28 * n) * plunge),
          -tilt * (0.25 + 0.095 * a + 0.31 * y) + 0.18 * plunge
        )
      }
      case 'vortex': {
        const angle = 4.4 * s,
          distance = 1 - s,
          xx = cx - 0.5,
          yy = (cy - 0.5) * aspect
        const vertical = tr.direction === 'up' || tr.direction === 'down'
        centerX =
          0.5 + distance * (xx * Math.cos(angle) - yy * Math.sin(angle)) - (vertical ? 0 : s * 0.42)
        centerY =
          (0.5 - (vertical ? s * 0.42 : 0)) * aspect +
          distance * (xx * Math.sin(angle) + yy * Math.cos(angle))
        depth = -0.65 * s
        az = angle
        ay = 2 * s
        scale = distance
        break
      }
    }
    const [a, b, c] = spin([dx * scale, dy * scale, 0], ax, ay, az)
    return put(centerX + a, centerY + b, depth + c)
  }
  const alpha = (face: Face, t: number) => {
    const p = phase(face, t)
    if (effect === 'doors') return 1 - clamp(t / 0.69) ** 2.6
    if (effect === 'window') return 1 - smooth((t - 0.34) / 0.32)
    if (
      effect === 'ripple' ||
      effect === 'blinds' ||
      effect === 'checker' ||
      effect === 'comb' ||
      (effect === 'pageCurl' && tr.doublePage)
    )
      return 1
    if (effect === 'warp') return 1 - smooth(t)
    if (effect === 'drape' || effect === 'crush' || effect === 'fracture') return 1
    if (effect === 'airplane') return face.polygon.length === 4 && t >= 0.31 ? 0 : 1
    if (effect === 'shred') return 1 - smooth((p - 0.97) / 0.03)
    if (effect === 'glitter' || effect === 'vortex') return 1 - smooth((p - 0.5) * 2)
    return 1 - smooth((t - 0.82) / 0.18)
  }
  // At the tear, an entire strip crosses the near plane in a fraction
  // of a frame interval. Align samples to its motion and opacity keys.
  function stripTimes(face: Face) {
    const start = 0.023 * noise(face.order)
    const duration = stripDuration(face.center[0])
    const keys = [0.15, 0.3, 0.45, 0.6, 0.72, 0.82, 0.87, 0.92, 0.97, 1]
    return [0, ...keys.map((p) => start + p * duration), 1]
  }
  if (effect === 'drape') {
    // Follow every row as the fold passes it. Otherwise a whole strip
    // can leap from the back face to the front between two keyframes.
    const times = [0, 0.08, 0.16, 0.25, 0.32, 0.39, 0.455, 0.5]
    for (let i = drape.rows - 1; i >= 0; i--) {
      const arrival = drape.start + drape.duration * (i / drape.rows) ** (1 / drape.exponent)
      times.push(1 - arrival)
    }
    times.push(1)
    return { faces, vertex, alpha, translucentFold: true, keyTimes: () => times }
  }
  if (effect === 'origami') {
    // Concentrate keys on the fast initial fold and the wing reversals.
    const times = [
      0,
      0.03,
      0.065,
      0.096,
      0.113,
      0.128,
      0.145,
      0.16,
      0.28,
      ...Array.from({ length: 14 }, (_, i) => 0.32 + i / 22),
      1
    ]
    return { faces, vertex, alpha, keyTimes: () => times }
  }
  if (effect === 'airplane') {
    const times = [
      0, 0.04, 0.1, 0.16, 0.22, 0.28, 0.33, 0.4, 0.46, 0.57, 0.7, 0.78, 0.82, 0.85, 0.88, 0.92, 1
    ]
    return { faces, vertex, alpha, keyTimes: () => times }
  }
  return { faces, vertex, alpha, keyTimes: effect === 'shred' ? stripTimes : undefined }
}
