type Point = [number, number]
type Outline = { points: Point[]; closed: boolean }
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

function contours(node: SVGGeometryElement) {
  const source = node.getAttribute('d')
  if (node.localName !== 'path' || !source)
    return [{ geometry: node, closed: !['line', 'polyline'].includes(node.localName) }]
  const groups = source.match(/[Mm][^Mm]*/g) ?? []
  if (!groups.length || groups.length > 16) return []
  let end: Point = [0, 0]
  return groups.map((d, index) => {
    const closed = /[zZ]\s*$/.test(d)
    if (groups.length === 1) return { geometry: node, closed }
    const path = node.ownerDocument.createElementNS(svgNS, 'path')
    if (index && d[0] === 'm') {
      // Lowercase moveto is relative to the preceding subpath endpoint;
      // following coordinate pairs still describe relative lineto commands.
      d = d.replace(
        /^m\s*([+-]?(?:\d*\.?\d+)(?:e[+-]?\d+)?)\s*,?\s*([+-]?(?:\d*\.?\d+)(?:e[+-]?\d+)?)/i,
        (m, x, y, offset, whole) =>
          'M' +
          (+x + end[0]) +
          ' ' +
          (+y + end[1]) +
          (/^\s*,?\s*[+\-.\d]/.test(whole.slice(offset + m.length)) ? ' l ' : ' ')
      )
    }
    path.setAttribute('d', d)
    const point = path.getPointAtLength(path.getTotalLength())
    end = [point.x, point.y]
    return { geometry: path, closed }
  })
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

function measure(svg: SVGSVGElement, node: SVGGeometryElement, count: number): Outline[] {
  const box = viewBox(svg),
    rootMatrix = svg.getScreenCTM(),
    matrix = node.getScreenCTM()
  if (!box.w || !box.h || !rootMatrix || !matrix) return []
  const rel = rootMatrix.inverse().multiply(matrix)
  const outlines: Outline[] = []
  for (const { geometry, closed } of contours(node)) {
    const length = geometry.getTotalLength()
    if (!Number.isFinite(length) || length <= 0) return []
    const stride = length / (closed ? count : count - 1)
    const samples = Array.from({ length: count }, (_, i): Point => {
      const p = geometry.getPointAtLength(i * stride)
      return [p.x, p.y]
    })
    const points = preserveCorners(samples, stride, closed)
    for (const p of points) {
      const [x, y] = p
      p[0] = (rel.a * x + rel.c * y + rel.e - box.x) / box.w
      p[1] = (rel.b * x + rel.d * y + rel.f - box.y) / box.h
    }
    if (!points.every((p) => p.every(Number.isFinite))) return []
    outlines.push({ points, closed })
  }
  return outlines.sort((a, b) => Math.abs(area(b.points)) - Math.abs(area(a.points)))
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
  node.style.setProperty('visibility', 'hidden', 'important')
  svg.append(layer)
  return {
    layer,
    remove: () => {
      layer.remove()
      if (previous) node.style.setProperty('visibility', previous, priority)
      else node.style.removeProperty('visibility')
    },
  }
}

/** Each contour retains its own move/close commands and winding. One clock
 * serves the whole transition, including pauses and seeks. */
export function animateContours(
  pairs: readonly (readonly [Element, Element])[],
  clock: Animation,
  duration: number
) {
  const draw: ((t: number) => void)[] = [],
    remove: (() => void)[] = []
  let budget = 8192
  const view = pairs[0]?.[0].ownerDocument.defaultView
  if (!view) return
  const clean = () => {
    for (const restore of remove) restore()
  }
  try {
    for (const [old, current] of pairs) {
      if (old.localName !== 'svg' || current.localName !== 'svg' || budget < 128) continue
      const src = old as SVGSVGElement,
        dst = current as SVGSVGElement
      const a = visibleGeometry(src),
        b = visibleGeometry(dst)
      if (!a.length || a.length !== b.length || a.length > 32) continue
      for (let i = 0; i < a.length && budget >= 128; i++) {
        if (a[i].ownerSVGElement !== src || b[i].ownerSVGElement !== dst) continue
        // Moving a repeated, unchanged drawing only needs the outer WAAPI
        // transform. Avoid 128 path samples for each identical icon.
        if (a[i].parentNode === src && b[i].parentNode === dst &&
            src.getAttribute('viewBox') === dst.getAttribute('viewBox') &&
            src.style.width === dst.style.width && src.style.height === dst.style.height &&
            a[i].isEqualNode(b[i])) continue
        budget -= 128
        const first = measure(src, a[i], 64),
          last = measure(dst, b[i], 64)
        if (
          !first.length ||
          first.length !== last.length ||
          first.some((c, j) => c.closed !== last[j].closed) ||
          (first.length - 1) * 128 > budget
        )
          continue
        budget -= (first.length - 1) * 128
        const to = first.map((c, j) => aligned(c, last[j]))
        if (
          first.every((c, j) =>
            c.points.every((p, k) => Math.hypot(p[0] - to[j][k][0], p[1] - to[j][k][1]) < 0.0001)
          )
        )
          continue
        const brush = [overlay(a[i], src), overlay(b[i], dst)]
        const boxes = [viewBox(src), viewBox(dst)]
        const [aBox, bBox] = boxes
        const sameBox =
          aBox.x === bBox.x && aBox.y === bBox.y && aBox.w === bBox.w && aBox.h === bBox.h
        remove.push(...brush.map((v) => v.remove))
        const paints = brush.map((v) => v.layer.style)
        for (const property of ['fill', 'stroke', 'stroke-width']) {
          const from = paints[0].getPropertyValue(property),
            end = paints[1].getPropertyValue(property)
          if (from === end || !from || !end || from.includes('url(') || end.includes('url('))
            continue
          for (const v of brush) {
            const key = property === 'stroke-width' ? 'strokeWidth' : property
            const animation = v.layer.animate([{ [key]: from }, { [key]: end }], {
              duration,
              fill: 'both',
              easing: clock.effect?.getTiming().easing
            })
            if (clock.playState === 'paused') animation.pause()
            if (clock.playState !== 'paused' && clock.startTime != null)
              animation.startTime = clock.startTime
            else animation.currentTime = clock.currentTime
            remove.push(() => animation.cancel())
          }
        }
        draw.push((t) => {
          for (let side = 0; side < 2; side++) {
            const box = boxes[side]
            const path = first
              .map(
                (curve, j) =>
                  curve.points
                    .map((p, k) => {
                      const q = to[j][k],
                        x = (p[0] + (q[0] - p[0]) * t) * box.w + box.x,
                        y = (p[1] + (q[1] - p[1]) * t) * box.h + box.y
                      return (k ? 'L' : 'M') + +x.toFixed(2) + ' ' + +y.toFixed(2)
                    })
                    .join('') + (curve.closed ? 'Z' : '')
              )
              .join('')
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
