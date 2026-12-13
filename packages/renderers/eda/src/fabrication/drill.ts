import {
  centerArc,
  cooperate,
  radiusArc,
  readPlotText,
  type Point,
  type Vertex
} from './geometry.js'
import { disc, draw, layerInfo, plot, type Layer } from './plot.js'

/** Excellon and XNC use both M95 and % to enter the program body. */
export async function parseDrill(
  buffer: ArrayBuffer,
  name: string,
  type: string,
  signal?: AbortSignal
): Promise<Layer> {
  const text = readPlotText(buffer, signal)
  const tools = new Map<number, number>()
  const image = plot()
  let tool = 0,
    unit = 25.4,
    header = false,
    seen = false
  let leading = false,
    relative = false,
    mode = 5,
    down = false
  let format = /FILE_FORMAT\s*=\s*(\d)\s*:\s*(\d)/i.exec(text)?.slice(1).map(Number)
  let position: Point = { x: 0, y: 0 }
  let warnings = 0,
    count = 0
  const value = (word: string) => {
    if (word.includes('.')) return +word * unit
    // Excellon LZ means leading zeros are present, so pad on the right.
    const [whole, precision] = format ?? (unit === 1 ? [3, 3] : [2, 4])
    const digits = word.replace(/^[+-]/, '')
    const number = leading ? digits.padEnd(whole + precision, '0') : digits
    return (Number(number) * (word[0] === '-' ? -1 : 1) * unit) / 10 ** precision
  }
  function locate(words: string, origin: Point): Vertex {
    const x = /X([+-]?[\d.]+)/.exec(words)?.[1]
    const y = /Y([+-]?[\d.]+)/.exec(words)?.[1]
    return {
      x: x == null ? origin.x : value(x) + (relative ? origin.x : 0),
      y: y == null ? origin.y : value(y) + (relative ? origin.y : 0)
    }
  }
  function route(to: Vertex, width: number, move: number, words: string) {
    if (move === 2 || move === 3) {
      const r = /[AR]([+-]?[\d.]+)/.exec(words)?.[1]
      const i = value(/I([+-]?[\d.]+)/.exec(words)?.[1] ?? '0')
      const j = value(/J([+-]?[\d.]+)/.exec(words)?.[1] ?? '0')
      to.arc = r
        ? radiusArc(position, to, value(r), move === 2)
        : centerArc(position, to, position.x + i, position.y + j, move === 2)
      if (!to.arc) {
        warnings++
        return
      }
    }
    draw(image, { paths: [[position, to]], width })
  }
  for (const match of text.matchAll(/[^\r\n]+/g)) {
    if (++count % 4096 === 0) await cooperate(signal)
    if (match[0].length > 8192) throw new RangeError('Drill record too long')
    const line = match[0].split(';', 1)[0].toUpperCase().replace(/\s+/g, '').replace(/^N\d+/, '')
    if (!line || line.startsWith('(')) continue
    if (line === 'M48') {
      header = true
      seen = true
      continue
    }
    if (line === '%' || line === 'M95') {
      header = false
      continue
    }
    if (/^M(?:30|00)$/.test(line)) break
    if (/^(INCH|METRIC|M71|M72)/.test(line)) {
      unit = /^(METRIC|M71)/.test(line) ? 1 : 25.4
      if (/,[LT]Z/.test(line)) leading = line.includes(',LZ')
      const pattern = /,(0+)\.(0+)/.exec(line)
      if (pattern) format = [pattern[1].length, pattern[2].length]
      seen = true
      continue
    }
    const definition = /^T(\d+)[^C]*C([\d.]+)/.exec(line)
    if (definition) {
      tools.set(+definition[1], +definition[2] * unit)
      continue
    }
    if (header) continue
    if (/^T\d+/.test(line)) {
      tool = Number(/^T(\d+)/.exec(line)![1])
      if (!/[XY]/.test(line)) continue
    }
    if (line === 'M15') {
      down = true
      continue
    }
    if (/^M1[67]/.test(line)) {
      down = false
      continue
    }
    if (/^(ICI,|G9[01])/.test(line)) relative = /^(ICI,ON|G91)/.test(line)
    const slot = line.indexOf('G85')
    const code = /^G0*([01235])(?!\d)/.exec(line)
    if (code) mode = +code[1]
    if (!/[XY]/.test(line)) continue
    const width = tools.get(tool)
    if (slot >= 0) {
      position = locate(line.slice(0, slot), position)
      const end = locate(line.slice(slot + 3), position)
      if (width) route(end, width, 1, line)
      else warnings++
      position = end
      continue
    }
    const repeats = /^R(\d+)/.exec(line)
    const times = repeats ? +repeats[1] : 1
    if (times > 16384) throw new RangeError('Too many drill hits')
    const offset = repeats ? locate(line, { x: 0, y: 0 }) : undefined
    for (let k = 0; k < times; k++) {
      const end = offset
        ? { x: position.x + offset.x, y: position.y + offset.y }
        : locate(line, position)
      if (mode !== 0 && !width) warnings++
      // WebKit drops zero-length stroked segments even with a round line cap.
      else if (mode === 5 && width) draw(image, { paths: [disc(end.x, end.y, width)] })
      else if (mode && down && width) route(end, width, mode, line)
      position = { x: end.x, y: end.y }
    }
  }
  if (header || (!seen && !image.marks.length)) throw new SyntaxError('Incomplete drill data')
  return { ...layerInfo(name, type, 'Drill'), plot: image, warnings }
}
