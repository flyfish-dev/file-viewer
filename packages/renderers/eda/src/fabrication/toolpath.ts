import {
  bounds,
  centerArc,
  cooperate,
  extend,
  includeArc,
  radiusArc,
  readPlotText,
  TAU,
  type Arc
} from './geometry.js'

type XYZ = [number, number, number]
type Plane = readonly [number, number, number]
const XY: Plane = [0, 1, 2]
const ZX: Plane = [2, 0, 1]
const YZ: Plane = [1, 2, 0]
const axes = ['X', 'Y', 'Z']
const centers = ['I', 'J', 'K']

export type Move = {
  from: XYZ
  to: XYZ
  tool: number
  rapid: boolean
  arc?: Arc
  plane: Plane
  deposited?: boolean
}
export type Toolpath = Awaited<ReturnType<typeof parseToolpath>>

/** Read ordinary motion blocks for display. Never evaluate expressions, macros or files. */
export async function parseToolpath(buffer: ArrayBuffer, signal?: AbortSignal) {
  const text = readPlotText(buffer, signal)
  const moves: Move[] = []
  const tools = new Set<number>()
  const offsets: XYZ = [0, 0, 0]
  let current: XYZ = [0, 0, 0]
  let plane = XY,
    units = 1,
    mode = 0,
    relative = false,
    centerAbsolute = false
  let extrusion = 0,
    extruderRelative: boolean | undefined,
    hasExtrusion = false
  let tool = 0,
    count = 0,
    warnings = 0
  let segments = 0
  function add(to: XYZ, rapid: boolean, arc?: Arc, deposited?: boolean) {
    if (!arc && to.every((val, i) => val === current[i])) return
    if (to.some((val) => !Number.isFinite(val) || Math.abs(val) > 1e8))
      throw new RangeError('Invalid coordinate')
    if (arc && !Number.isFinite(arc.cx + arc.cy + arc.radius + arc.sweep))
      throw new RangeError('Invalid arc')
    segments += arc ? arcSteps(arc) : 1
    if (segments > 500_000 || moves.length >= 250_000) throw new RangeError('Toolpath too long')
    moves.push({ from: current, to, tool, rapid, arc, plane, deposited })
    tools.add(tool)
    current = to
  }

  for (const record of text.matchAll(/[^\n\r]+/g)) {
    if (++count % 4096 === 0) await cooperate(signal)
    if (record[0].length > 8192) throw new RangeError('G-code line too long')
    const block = record[0]
      .split(/[;*]/, 1)[0]
      .replace(/\([^()]*\)/g, '')
      .trim()
      .toUpperCase()
    if (!block || block === '%' || block.startsWith('/')) continue
    if (/[#\[\]()]|^O\d+/.test(block)) {
      warnings++
      continue
    }
    const words: Record<string, number> = Object.create(null)
    let offset = false,
      home = false,
      skip = false,
      end = false
    const commands: number[] = []
    for (const [, key, raw] of block.matchAll(/([A-Z])\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g)) {
      const n = Number(raw)
      if (!Number.isFinite(n)) throw new RangeError('Invalid number')
      if (key === 'G') commands.push(n)
      else if (key === 'M') {
        if (n === 2 || n === 30) end = true
        else if (n === 82 || n === 83) extruderRelative = n === 83
        else if (![3, 4, 5, 6, 7, 8, 9].includes(n)) skip = true
      } else words[key] = n
    }
    if (end) break
    if (skip) continue
    for (const g of commands) {
      switch (g) {
        case 0:
        case 1:
        case 2:
        case 3:
          mode = g
          break
        case 17:
          plane = XY
          break
        case 18:
          plane = ZX
          break
        case 19:
          plane = YZ
          break
        case 20:
          units = 25.4
          break
        case 21:
          units = 1
          break
        case 28:
          home = true
          break
        case 90:
        case 91:
          relative = g === 91
          break
        case 90.1:
        case 91.1:
          centerAbsolute = g === 90.1
          break
        case 92:
          offset = true
          break
        case 92.1:
          offsets.fill(0)
          skip = true
          break
        case 4:
          skip = true
          break
        case 80:
          mode = -1
          skip = true
          break
        case 40:
        case 49:
        case 94:
          break
        default:
          // An unsupported canned cycle owns subsequent coordinate-only rows
          // until explicitly cancelled or replaced by another motion command.
          if (g >= 81 && g <= 89) mode = -1
          warnings++
          skip = true
      }
    }
    if (skip) continue
    if (words.T !== undefined) tool = words.T
    if (offset) {
      axes.forEach((name, i) => {
        if (name in words) offsets[i] = current[i] - words[name] * units
      })
      if ('E' in words) extrusion = words.E * units
      continue
    }
    if (home) {
      // Machine coordinates and stored G28 points are not present in a file.
      // Use the displayed origin for homed axes and flag the approximation.
      const any = /[XYZ]/.test(block)
      const to: XYZ = [...current]
      axes.forEach((key, i) => {
        if (!any || block.includes(key)) {
          to[i] = 0
          offsets[i] = 0
        }
      })
      add(to, true)
      warnings++
      continue
    }
    let deposited: boolean | undefined
    if ('E' in words) {
      const next = words.E * units + ((extruderRelative ?? relative) ? extrusion : 0)
      deposited = next > extrusion
      extrusion = next
      if (deposited && mode !== 0) hasExtrusion = true
    }
    if (!axes.some((axis) => axis in words) && !(mode >= 2 && centers.some((k) => k in words)))
      continue
    if (mode < 0) {
      warnings++
      continue
    }
    const to: XYZ = [...current]
    axes.forEach((key, i) => {
      if (key in words) to[i] = words[key] * units + (relative ? current[i] : offsets[i])
    })
    let arc
    if (mode >= 2) {
      const [u, v] = plane
      const a = { x: current[u], y: current[v] },
        b = { x: to[u], y: to[v] }
      const center = (i: number) =>
        centers[i] in words
          ? words[centers[i]] * units + (centerAbsolute ? offsets[i] : current[i])
          : current[i]
      arc =
        'R' in words
          ? radiusArc(a, b, words.R * units, mode === 2)
          : centerArc(a, b, center(u), center(v), mode === 2)
      if (
        !arc ||
        Math.abs(Math.hypot(b.x - arc.cx, b.y - arc.cy) - arc.radius) >
          Math.max(0.01, 0.001 * arc.radius)
      ) {
        // Do not turn a malformed arc into a cutting move or corrupt the next start.
        warnings++
        current = to
        continue
      }
    }
    add(to, mode === 0, arc, deposited)
  }
  if (!moves.length) throw new SyntaxError('No motion blocks')
  return { moves, warnings, tools: [...tools], hasExtrusion }
}

const arcSteps = (arc: Arc) => Math.max(4, Math.ceil((128 * Math.abs(arc.sweep)) / TAU))

export function projectToolpath(toolpath: Toolpath, isometric: boolean) {
  const box = bounds()
  const project = (v: XYZ) =>
    isometric
      ? { x: ((v[0] - v[1]) * Math.sqrt(3)) / 2, y: (v[0] + v[1]) / 2 + v[2] }
      : { x: v[0], y: v[1] }
  const paths = toolpath.moves.map((move) => {
    const { from, to, arc, plane } = move
    const a = project(from),
      b = project(to)
    extend(box, a.x, a.y)
    extend(box, b.x, b.y)
    const path = [a]
    const flat = arc && !isometric && plane === XY ? arc : undefined
    if (flat) includeArc(box, flat)
    else if (arc) {
      const [u, v, w] = plane,
        steps = arcSteps(arc)
      const p: XYZ = [...from]
      for (let j = 1; j < steps; j++) {
        const f = j / steps,
          t = arc.start + arc.sweep * f
        p[u] = arc.cx + Math.cos(t) * arc.radius
        p[v] = arc.cy + Math.sin(t) * arc.radius
        p[w] = from[w] + (to[w] - from[w]) * f
        const point = project(p)
        extend(box, point.x, point.y)
        path.push(point)
      }
    }
    path.push(b)
    return {
      path,
      arc: flat,
      travel: move.rapid || (toolpath.hasExtrusion && !move.deposited),
      tool: move.tool
    }
  })
  return { paths, box }
}
