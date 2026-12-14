import { macroAperture, radians, standardAperture, type Aperture } from './aperture.js'
import { centerArc, cooperate, readPlotText, type Point, type Vertex } from './geometry.js'
import { draw, layerInfo, plot, rectangle, type Layer, type Plot } from './plot.js'

type Frame = { image: Plot; id: number; pen: Pen }
type Repeat = { parent: Plot; nx: number; ny: number; dx: number; dy: number }

function newPen() {
  return {
    point: { x: 0, y: 0 },
    tool: 0,
    op: 2,
    mode: 1,
    single: false,
    clear: false,
    mirrorX: 1,
    mirrorY: 1,
    angle: 0,
    scale: 1
  }
}
type Pen = ReturnType<typeof newPen>

function coordinate(value: string, spec: string, trailing: boolean, unit: number) {
  if (value.includes('.')) return Number(value) * unit
  const sign = value.startsWith('-') ? -1 : 1
  const digits = value.replace(/^[+-]/, '')
  const raw = trailing ? digits.padEnd(+spec[0] + +spec[1], '0') : digits
  return (sign * Number(raw) * unit) / 10 ** +spec[1]
}

function interpolate(pen: Pen, to: Point, i: number, j: number) {
  const a = pen.point
  if (!pen.single) return centerArc(a, to, a.x + i, a.y + j, pen.mode === 2)
  // Deprecated G74 encodes unsigned centre offsets. Only one quadrant fits.
  let best,
    error = Infinity
  for (const x of [a.x + i, a.x - i])
    for (const y of [a.y + j, a.y - j]) {
      const arc = centerArc(a, to, x, y, pen.mode === 2)
      if (!arc || Math.abs(arc.sweep) > Math.PI / 2 + 1e-4) continue
      const delta = Math.abs(Math.hypot(to.x - x, to.y - y) - arc.radius)
      if (delta < error) {
        best = arc
        error = delta
      }
    }
  return best
}

function repeat(frame: Repeat, pattern: Plot) {
  const { parent, nx, ny, dx, dy } = frame
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      draw(parent, { image: pattern, x: i * dx, y: j * dy, sequence: true })
    }
  return parent
}

export async function parseGerber(
  buffer: ArrayBuffer,
  name: string,
  type: string,
  signal?: AbortSignal
): Promise<Layer> {
  const text = readPlotText(buffer, signal)
  const tools = new Map<number, Aperture>()
  const macros = new Map<string, string[]>()
  const frames: Frame[] = []
  let unit = 1,
    fx = '24',
    fy = '24',
    trailing = false,
    relative = false
  let role = '',
    warnings = 0,
    pen = newPen(),
    image = plot()
  let region: Vertex[][] | undefined, grid: Repeat | undefined
  let commandCount = 0,
    macroCost = 0,
    points = 0,
    seenHeader = false
  let gridDepth = 0
  const attribute = (token: string) => {
    if (token.startsWith('TF.FileFunction,')) role = token.slice(16)
  }
  function extended(body: string) {
    const commands = body.trim().split('*')
    if (commands[0].startsWith('AM')) {
      if (body.length > 65536) throw new RangeError('Aperture macro too large')
      macros.set(commands[0].slice(2).trim(), commands.slice(1))
      return
    }
    for (const item of commands) {
      const cmd = item.trim()
      if (!cmd) continue
      if (/^T[FAOD]/.test(cmd)) {
        attribute(cmd)
        continue
      }
      const spec = /^FS([LTD]?)([AI])[^XY]*X(\d\d)Y(\d\d)/.exec(cmd)
      if (spec) {
        seenHeader = true
        trailing = spec[1] === 'T'
        relative = spec[2] === 'I'
        fx = spec[3]
        fy = spec[4]
        continue
      }
      if (cmd === 'MOMM' || cmd === 'MOIN') {
        unit = cmd === 'MOIN' ? 25.4 : 1
        seenHeader = true
        continue
      }
      if (cmd === 'LPD' || cmd === 'LPC') {
        pen.clear = cmd === 'LPC'
        continue
      }
      if (cmd.startsWith('LM')) {
        pen.mirrorX = cmd.includes('X') ? -1 : 1
        pen.mirrorY = cmd.includes('Y') ? -1 : 1
        continue
      }
      if (cmd.startsWith('LR')) {
        pen.angle = radians(+cmd.slice(2))
        continue
      }
      if (cmd.startsWith('LS')) {
        pen.scale = +cmd.slice(2)
        continue
      }
      if (cmd.startsWith('AB')) {
        if (cmd === 'AB') {
          const frame = frames.pop()
          if (!frame || (grid && frames.length < gridDepth))
            throw new SyntaxError('Mismatched block')
          tools.set(frame.id, { image, block: true })
          image = frame.image
          pen = frame.pen
        } else {
          if (frames.length >= 10 || !/^ABD\d+$/.test(cmd)) throw new RangeError('Invalid block')
          frames.push({ image, id: +cmd.slice(3), pen })
          image = plot()
          pen = newPen()
        }
        continue
      }
      if (cmd.startsWith('SR')) {
        if (grid && frames.length !== gridDepth) throw new SyntaxError('Mismatched repeat')
        if (grid) image = repeat(grid, image)
        gridDepth = frames.length
        grid = undefined
        if (cmd !== 'SR') {
          const nx = Number(/X(\d+)/.exec(cmd)?.[1] ?? 1),
            ny = Number(/Y(\d+)/.exec(cmd)?.[1] ?? 1)
          if (nx < 1 || ny < 1 || nx * ny > 16384) throw new RangeError('Too many repeats')
          grid = {
            parent: image,
            nx,
            ny,
            dx: Number(/I([+\d.-]+)/.exec(cmd)?.[1] ?? 0) * unit,
            dy: Number(/J([+\d.-]+)/.exec(cmd)?.[1] ?? 0) * unit
          }
          image = plot()
        }
        continue
      }
      const add = /^ADD(\d+)([^,\s\d][^,]*)(?:,(.*))?$/.exec(cmd)
      if (add) {
        const macro = macros.get(add[2])
        const args = add[3] ? add[3].split(/[xX]/).map(Number) : []
        if (macro) {
          for (const line of macro) macroCost += line.length + 1
          if (macroCost > 2_000_000) throw new RangeError('Aperture expansion too large')
        }
        try {
          tools.set(
            +add[1],
            macro ? macroAperture(macro, args, unit) : standardAperture(add[2], args, unit)
          )
        } catch (error) {
          if (!(error instanceof SyntaxError)) throw error
          tools.delete(+add[1])
          warnings++
        }
        continue
      }
      if (!/^(?:IN|LN|IPPOS|ASAXBY|IR0|OFA0B0)/.test(cmd)) warnings++
    }
  }

  function operation(cmd: string) {
    if (/^G0?4(?!\d)/.test(cmd)) {
      const attr = cmd.indexOf('#@!')
      if (attr >= 0) attribute(cmd.slice(attr + 3).trim())
      return
    }
    let x: number | undefined,
      y: number | undefined,
      i = 0,
      j = 0,
      explicit = false
    for (const [, letter, value] of cmd.matchAll(/([A-Z])\s*([+-]?[\d.]+)/g)) {
      const n = +value
      switch (letter) {
        case 'G':
          if (n >= 1 && n <= 3) pen.mode = n
          else if (n === 36) region = []
          else if (n === 37) {
            const paths = region?.filter((p) => p.length > 1)
            if (paths?.length) draw(image, { paths, clear: pen.clear })
            region = undefined
          } else if (n === 74 || n === 75) pen.single = n === 74
          else if (n === 70 || n === 71) unit = n === 70 ? 25.4 : 1
          else if (n === 90 || n === 91) relative = n === 91
          else if (n !== 54 && n !== 55) warnings++
          break
        case 'D':
          if (n >= 10) pen.tool = n
          else if (n >= 1 && n <= 3) {
            pen.op = n
            explicit = true
          }
          break
        case 'X':
          x = coordinate(value, fx, trailing, unit)
          break
        case 'Y':
          y = coordinate(value, fy, trailing, unit)
          break
        case 'I':
          i = coordinate(value, fx, trailing, unit)
          break
        case 'J':
          j = coordinate(value, fy, trailing, unit)
          break
      }
    }
    if (!explicit && x === undefined && y === undefined && !i && !j) return
    const a = pen.point
    const b: Vertex = {
      x: x === undefined ? a.x : x + (relative ? a.x : 0),
      y: y === undefined ? a.y : y + (relative ? a.y : 0)
    }
    if (++points > 350_000) throw new RangeError('Too many layer points')
    const tool = tools.get(pen.tool)
    const clear = pen.clear
    if (pen.op === 1) {
      if (pen.mode !== 1) {
        b.arc = interpolate(pen, b, i, j)
        if (!b.arc) warnings++
      }
      if (region) {
        if (!region.length) region.push([a])
        region[region.length - 1].push(b)
      } else if (tool?.diameter !== undefined) {
        draw(image, { paths: [[a, b]], width: tool.diameter * pen.scale, clear })
      } else if (tool?.rectangle && !b.arc && !pen.angle && (a.x === b.x || a.y === b.y)) {
        const [w, h] = tool.rectangle
        draw(image, {
          paths: [
            rectangle(
              (a.x + b.x) / 2,
              (a.y + b.y) / 2,
              Math.abs(b.x - a.x) + w * pen.scale,
              Math.abs(b.y - a.y) + h * pen.scale
            )
          ],
          clear
        })
      } else warnings++
    } else if (pen.op === 2) {
      if (region) region.push([b])
    } else if (tool) {
      draw(image, {
        image: tool.image,
        sequence: tool.block,
        x: b.x,
        y: b.y,
        sx: pen.scale * pen.mirrorX,
        sy: pen.scale * pen.mirrorY,
        angle: pen.angle,
        clear
      })
    } else warnings++
    pen.point = { x: b.x, y: b.y }
  }

  for (let at = 0; at < text.length;) {
    if (text.charCodeAt(at) <= 32) {
      at++
      continue
    }
    const ext = text[at] === '%'
    const end = text.indexOf(ext ? '%' : '*', at + 1)
    if (end < 0) {
      warnings++
      break
    }
    if (end - at > (ext ? 131072 : 8192)) throw new RangeError('Gerber command too long')
    const cmd = text.slice(at + (ext ? 1 : 0), end).trim()
    if (ext) extended(cmd)
    else if (/^M0?2$/.test(cmd)) break
    else operation(cmd)
    at = end + 1
    if (++commandCount % 4096 === 0) await cooperate(signal)
  }
  if (grid) image = repeat(grid, image)
  if (frames.length || region || (!seenHeader && !image.marks.length))
    throw new SyntaxError('Incomplete Gerber layer')
  return { ...layerInfo(name, type, role), plot: image, warnings }
}
