type Point = [number, number]
type Outline = { points: Point[]; closed: boolean }
const samplesPerContour = 64
const svgNS = 'http://www.w3.org/2000/svg'
const selector = 'path,rect,circle,ellipse,polygon,polyline,line'
function area(points: Point[]) {
  return (
    points.reduce((sum, [x, y], i) => {
      const b = points[(i + 1) % points.length]
      return sum + x * b[1] - y * b[0]
    }, 0) / 2
  )
}
function aligned(a: Outline, b: Outline) {
  const distance = (u: Point, v: Point) => (u[0] - v[0]) ** 2 + (u[1] - v[1]) ** 2
  const samples = b.points.slice(),
    n = samples.length
  if (!a.closed) {
    if (
      distance(a.points[0], samples[n - 1]) + distance(a.points[n - 1], samples[0]) <
      distance(a.points[0], samples[0]) + distance(a.points[n - 1], samples[n - 1])
    )
      samples.reverse()
    return samples
  }
  if (area(a.points) * area(samples) < 0) samples.reverse()
  let best = 0,
    cost = Infinity
  for (let shift = 0; shift < n; shift++) {
    let score = 0
    for (let i = 0; i < n && score < cost; i++) score += distance(a.points[i], samples[(i + shift) % n])
    if (score < cost) {
      cost = score
      best = shift
    }
  }
  return samples.slice(best).concat(samples.slice(0, best))
}

function viewBox(svg: SVGSVGElement) {
  const { x, y, width, height } = svg.viewBox.baseVal
  return width && height
    ? { x, y, w: width, h: height }
    : {
        x: 0,
        y: 0,
        w: svg.clientWidth || parseFloat(svg.style.width),
        h: svg.clientHeight || parseFloat(svg.style.height),
      }
}

// Split before taking any geometry measurements. A path with 16 rings costs
// 16 times as much as a single line, even if it has no compatible destination.
function contours(node: SVGGeometryElement) {
  if (node.localName !== 'path') return ['']
  const parts = node.getAttribute('d')?.match(/[Mm][^Mm]*/g) ?? []
  return parts.length <= 16 ? parts : []
}

function subpath(node: SVGGeometryElement, d: string, end: Point) {
  const path = node.ownerDocument.createElementNS(svgNS, 'path')
  // A relative move starts at the previous subpath endpoint. Additional
  // coordinate pairs in the same command are still relative lines.
  if (d[0] === 'm') {
    d = d.replace(
      /^m\s*([+-]?(?:\d*\.?\d+)(?:e[+-]?\d+)?)\s*,?\s*([+-]?(?:\d*\.?\d+)(?:e[+-]?\d+)?)\s*,?\s*/i,
      (m, x, y) =>
        'M' + (+x + end[0]) + ' ' + (+y + end[1]) +
        (/^[+\-.\d]/.test(d.slice(m.length)) ? ' l ' : ' ')
    )
  }
  path.setAttribute('d', d)
  return path
}

// Equal arc-length samples cut across vertices. If a short chord connects
// two straight runs, intersect their tangents and snap the nearer sample.
// The two distances must add up to one stride, otherwise keep the curve.
function preserveCorners(samples: Point[], stride: number, closed: boolean) {
  const n = samples.length
  const square = stride * stride
  let result = samples
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 2); i++) {
    const j = (i + 1) % n
    const [x, y] = samples[i]
    const dx = samples[j][0] - x,
      dy = samples[j][1] - y
    if (dx * dx + dy * dy >= square * 0.9999) continue
    const prev = samples[(i + n - 1) % n],
      next = samples[(j + 1) % n]
    const ux = x - prev[0],
      uy = y - prev[1]
    const vx = next[0] - samples[j][0],
      vy = next[1] - samples[j][1]
    if (
      Math.abs(ux * ux + uy * uy - square) > square * 0.0001 ||
      Math.abs(vx * vx + vy * vy - square) > square * 0.0001
    )
      continue
    const det = ux * vy - uy * vx
    if (Math.abs(det) < square * 0.001) continue
    const a = (dx * vy - dy * vx) / det
    const b = (ux * dy - uy * dx) / det
    if (a < 0 || b < 0 || Math.abs(a + b - 1) > 0.001) continue
    if (result === samples) result = samples.slice()
    result[a < b ? i : j] = [x + a * ux, y + a * uy]
  }
  return result
}

function measure(svg: SVGSVGElement, node: SVGGeometryElement, parts: string[]): Outline[] {
  const box = viewBox(svg),
    rootMatrix = svg.getScreenCTM(),
    matrix = node.getScreenCTM()
  if (!box.w || !box.h || !rootMatrix || !matrix) return []
  const rel = rootMatrix.inverse().multiply(matrix)
  const outlines: Outline[] = []
  const count = samplesPerContour
  let end: Point = [0, 0]
  for (const d of parts) {
    const closed = d ? /[zZ]\s*$/.test(d) : !['line', 'polyline'].includes(node.localName)
    const geometry = parts.length === 1 ? node : subpath(node, d, end)
    const length = geometry.getTotalLength()
    if (!Number.isFinite(length) || length <= 0) return []
    const stride = length / (closed ? count : count - 1)
    const samples = Array.from({ length: count }, (_, i): Point => {
      const p = geometry.getPointAtLength(i * stride)
      return [p.x, p.y]
    })
    // Copy in path coordinates before normalization mutates the samples.
    end = [...samples[closed ? 0 : count - 1]]
    const points = preserveCorners(samples, stride, closed)
    for (const p of points) {
      const [x, y] = p
      p[0] = (rel.a * x + rel.c * y + rel.e - box.x) / box.w
      p[1] = (rel.b * x + rel.d * y + rel.f - box.y) / box.h
    }
    if (!points.every((p) => p.every(Number.isFinite))) return []
    outlines.push({ points, closed })
  }
  return outlines
}

// Area ordering alone swaps holes when one grows and the other shrinks.
// Pair the closest normalized bounds first, without reusing a destination.
// At most 16 subpaths are considered, with no matching work for simple icons.
function matchOutlines(from: Outline[], to: Outline[]) {
  if (from.length === 1) return from[0].closed === to[0].closed ? to : []
  const bounds = ({ points }: Outline) => {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    for (const [x, y] of points) {
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
    return [left, top, right, bottom]
  }
  const targets = to.map(bounds)
  const options: { i: number; j: number; cost: number }[] = []
  for (const [i, outline] of from.entries()) {
    const box = bounds(outline)
    for (const [j, target] of targets.entries()) {
      if (outline.closed !== to[j].closed) continue
      const cost = box.reduce((sum, x, k) => sum + (x - target[k]) ** 2, 0)
      options.push({ i, j, cost })
    }
  }
  const matched: Outline[] = []
  const used = new Set<number>()
  for (const { i, j } of options.sort((a, b) => a.cost - b.cost)) {
    if (matched[i] || used.has(j)) continue
    matched[i] = to[j]
    used.add(j)
  }
  return used.size === from.length ? matched : []
}

function visibleGeometry(svg: SVGSVGElement) {
  return Array.from(svg.querySelectorAll<SVGGeometryElement>(selector)).filter(
    (n) => !n.closest('defs,clipPath,mask,marker,pattern,symbol') && !n.closest('[data-pptx-morph-path]')
  )
}
function overlay(node: SVGGeometryElement, svg: SVGSVGElement) {
  const layer = svg.ownerDocument.createElementNS(svgNS, 'path')
  const style = svg.ownerDocument.defaultView!.getComputedStyle(node)
  for (const key of [
    'fill',
    'fill-rule',
    'fill-opacity',
    'stroke',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-dasharray',
    'stroke-dashoffset',
    'stroke-opacity',
    'opacity',
    'vector-effect',
    'marker-start',
    'marker-end',
  ]) {
    layer.style.setProperty(key, style.getPropertyValue(key))
  }
  layer.dataset.pptxMorphPath = ''
  const previous = node.style.getPropertyValue('visibility'),
    priority = node.style.getPropertyPriority('visibility')
  // Samples are in the root viewBox. Place the overlay at its original
  // paint position, undoing only the ancestors' transform for nested paths.
  const parent = node.parentNode as SVGGraphicsElement
  if (parent !== svg) {
    const group = parent.getScreenCTM?.(), root = svg.getScreenCTM()
    if (!group || !root) return
    const { a, b, c, d, e, f } = group.inverse().multiply(root)
    if (![a, b, c, d, e, f].every(Number.isFinite)) return
    layer.setAttribute('transform', `matrix(${a} ${b} ${c} ${d} ${e} ${f})`)
  }
  return {
    layer,
    mount: () => {
      node.after(layer)
      node.style.setProperty('visibility', 'hidden', 'important')
    },
    remove: () => {
      layer.remove()
      if (previous) node.style.setProperty('visibility', previous, priority)
      else node.style.removeProperty('visibility')
    },
  }
}

function paintFrames(source: SVGPathElement, target: SVGPathElement) {
  const start: Keyframe = {}, end: Keyframe = {}
  for (const property of ['fill', 'stroke', 'stroke-width']) {
    const a = source.style.getPropertyValue(property), b = target.style.getPropertyValue(property)
    if (a === b || !a || !b || a.includes('url(') || b.includes('url(')) continue
    const key = property === 'stroke-width' ? 'strokeWidth' : property
    start[key] = a
    end[key] = b
  }
  return Object.keys(start).length ? [start, end] : null
}

/** Each contour retains its own move/close commands and winding. One clock
 * serves the whole transition, including pauses and seeks. */
export function animateContours(
  pairs: readonly (readonly [Element, Element])[],
  clock: Animation,
  duration: number
) {
  const mount: (() => void)[] = [],
    draw: ((t: number) => void)[] = [],
    remove: (() => void)[] = []
  const pairCost = samplesPerContour * 2
  let budget = 8192
  const view = pairs[0]?.[0].ownerDocument.defaultView
  if (!view) return
  const clean = () => {
    for (const restore of remove) restore()
  }
  try {
    for (const [old, current] of pairs) {
      if (old.localName !== 'svg' || current.localName !== 'svg' || budget < pairCost) continue
      const src = old as SVGSVGElement,
        dst = current as SVGSVGElement
      const a = visibleGeometry(src),
        b = visibleGeometry(dst)
      if (!a.length || a.length !== b.length || a.length > 32) continue
      for (let i = 0; i < a.length && budget >= pairCost; i++) {
        if (a[i].ownerSVGElement !== src || b[i].ownerSVGElement !== dst) continue
        // Moving a repeated, unchanged drawing only needs the outer WAAPI
        // transform. Avoid 128 path samples for each identical icon.
        if (a[i].parentNode === src && b[i].parentNode === dst &&
            src.getAttribute('viewBox') === dst.getAttribute('viewBox') &&
            src.style.width === dst.style.width && src.style.height === dst.style.height &&
            a[i].isEqualNode(b[i])) continue
        const start = contours(a[i]), end = contours(b[i])
        const cost = start.length * pairCost
        if (!cost || start.length !== end.length || cost > budget) continue
        budget -= cost
        let first: Outline[], last: Outline[]
        try {
          first = measure(src, a[i], start)
          if (!first.length) continue
          last = measure(dst, b[i], end)
        } catch {
          // A degenerate path can throw in WebKit. Leave this pair untouched.
          continue
        }
        if (first.length !== last.length) continue
        const matched = matchOutlines(first, last)
        if (!matched.length) continue
        const to = first.map((c, j) => aligned(c, matched[j]))
        if (
          first.every((c, j) =>
            c.points.every((p, k) => Math.hypot(p[0] - to[j][k][0], p[1] - to[j][k][1]) < 0.0001)
          )
        )
          continue
        const outgoing = overlay(a[i], src), incoming = overlay(b[i], dst)
        if (!outgoing || !incoming) continue
        const brush = [outgoing, incoming]
        const boxes = [viewBox(src), viewBox(dst)]
        const [aBox, bBox] = boxes
        const sameBox =
          aBox.x === bBox.x && aBox.y === bBox.y && aBox.w === bBox.w && aBox.h === bBox.h
        const paints = paintFrames(brush[0].layer, brush[1].layer)
        mount.push(() => {
          for (const path of brush) {
            path.mount()
            remove.push(path.remove)
            if (paints) {
              // Geometry uses the clock's eased progress. Sample a single linear
              // paint track on that same clock, including pauses and backwards seeks.
              const motion = path.layer.animate(paints, { duration, fill: 'both' })
              motion.pause()
              draw.push(t => { motion.currentTime = t * duration })
              remove.push(() => motion.cancel())
            }
          }
        })
        draw.push((t) => {
          for (let side = 0; side < 2; side++) {
            const box = boxes[side]
            let path = ''
            for (let j = 0; j < first.length; j++) {
              const curve = first[j]
              for (let k = 0; k < curve.points.length; k++) {
                const p = curve.points[k], q = to[j][k]
                const x = (p[0] + (q[0] - p[0]) * t) * box.w + box.x
                const y = (p[1] + (q[1] - p[1]) * t) * box.h + box.y
                path += (k ? 'L' : 'M') + Math.round(x * 100) / 100 + ' ' + Math.round(y * 100) / 100
              }
              if (curve.closed) path += 'Z'
            }
            brush[side].layer.setAttribute('d', path)
            if (sameBox) {
              brush[1].layer.setAttribute('d', path)
              break
            }
          }
        })
      }
    }
    if (!draw.length) return
    // Finish CTM, path and style reads before mutating either slide.
    for (const apply of mount) apply()
    let frame = 0,
      previous = -1
    const tick = () => {
      const time = clock.effect?.getComputedTiming().progress ??
        Math.max(0, Math.min(1, Number(clock.currentTime ?? 0) / duration))
      if (time !== previous) {
        for (const paint of draw) paint(time)
        previous = time
      }
      frame = view.requestAnimationFrame(tick)
    }
    tick()
    return () => {
      view.cancelAnimationFrame(frame)
      clean()
    }
  } catch {
    clean()
    return
  }
}
