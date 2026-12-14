import { disc, draw, plot, polygon, rectangle, type Plot, type Trace } from './plot.js'
import { TAU } from './geometry.js'

export type Aperture = {
  image: Plot
  block?: boolean
  diameter?: number
  rectangle?: [number, number]
}
export const radians = (degrees = 0) => (degrees * TAU) / 360

// The AM grammar contains only arithmetic and numbered parameters. Never pass
// board data to a JavaScript expression evaluator or to the DOM as markup.
function evaluate(input: string, values: Map<number, number>) {
  if (input.length > 1024) throw new RangeError('Macro expression too long')
  const number = /(?:\d+(?:\.\d*)?|\.\d+)/y
  let at = 0
  function factor(depth: number): number {
    if (depth > 24) throw new RangeError('Macro expression too deep')
    const token = input[at]
    if (token === '-' || token === '+') {
      at++
      return (token === '-' ? -1 : 1) * factor(depth + 1)
    }
    if (token === '(') {
      at++
      const v = sum(depth + 1)
      if (input[at++] !== ')') throw new SyntaxError('Unbalanced macro')
      return v
    }
    if (token === '$') at++
    number.lastIndex = at
    const match = number.exec(input)
    if (!match) throw new SyntaxError('Invalid macro parameter')
    at = number.lastIndex
    const value = Number(match[0])
    return token === '$' ? (values.get(value) ?? 0) : value
  }
  function product(depth: number) {
    let value = factor(depth)
    while (at < input.length && 'xX/'.includes(input[at])) {
      const op = input[at++]
      const next = factor(depth)
      value = op === '/' ? value / next : value * next
    }
    return value
  }
  function sum(depth: number) {
    let value = product(depth)
    while (input[at] === '+' || input[at] === '-') {
      const op = input[at++]
      const next = product(depth)
      value += op === '+' ? next : -next
    }
    return value
  }
  const result = sum(0)
  if (at !== input.length || !Number.isFinite(result))
    throw new SyntaxError('Invalid macro arithmetic')
  return result
}

export function macroAperture(body: string[], args: number[], unit: number): Aperture {
  const image = plot()
  const values = new Map(args.map((n, i) => [i + 1, n]))
  for (const statement of body) {
    const expr = statement.replace(/\s+/g, '')
    if (!expr || expr.startsWith('0')) continue
    const variable = /^\$(\d+)=/.exec(expr)
    if (variable) {
      values.set(+variable[1], evaluate(expr.slice(variable[0].length), values))
      continue
    }
    const [code, ...parts] = expr.split(',')
    const v = parts.map((part) => evaluate(part, values))
    const length = (i: number) => v[i] * unit
    const primitive = plot()
    let angle: number
    const dark = code === '6' || code === '7' || !!v[0]
    const fill = (...paths: Trace['paths']) => draw(primitive, { paths })
    switch (code) {
      case '1':
        fill(disc(length(2), length(3), length(1)))
        angle = radians(v[4])
        break
      case '2':
      case '20':
        draw(primitive, {
          paths: [
            [
              { x: length(2), y: length(3) },
              { x: length(4), y: length(5) }
            ]
          ],
          width: length(1),
          butt: true
        })
        angle = radians(v[6])
        break
      case '21':
      case '22': {
        const offset = code === '22' ? 0.5 : 0
        fill(
          rectangle(
            length(3) + length(1) * offset,
            length(4) + length(2) * offset,
            length(1),
            length(2)
          )
        )
        angle = radians(v[5])
        break
      }
      case '4':
        if (!Number.isInteger(v[1]) || v[1] < 3 || v.length !== 2 * v[1] + 5)
          throw new SyntaxError('Invalid outline')
        fill(
          Array.from({ length: v[1] }, (_, i) => ({ x: length(2 + i * 2), y: length(3 + i * 2) }))
        )
        angle = radians(v[v.length - 1])
        break
      case '5':
        fill(polygon(length(2), length(3), v[1], length(4)))
        angle = radians(v[5])
        break
      case '6': {
        const x = length(0),
          y = length(1)
        if (v[5] > 128) throw new RangeError('Too many rings')
        for (let i = 0, d = length(2); i < v[5] && d > 0; i++, d -= 2 * (length(3) + length(4))) {
          const inner = d - 2 * length(3)
          if (inner <= 0) fill(disc(x, y, d))
          else fill(disc(x, y, d), disc(x, y, inner))
        }
        fill(rectangle(x, y, length(6), length(7)))
        fill(rectangle(x, y, length(7), length(6)))
        angle = radians(v[8])
        break
      }
      case '7': {
        const x = length(0),
          y = length(1)
        fill(disc(x, y, length(2)), disc(x, y, length(3)))
        draw(primitive, { paths: [rectangle(x, y, length(2), length(4))], clear: true })
        draw(primitive, { paths: [rectangle(x, y, length(4), length(2))], clear: true })
        angle = radians(v[5])
        break
      }
      default:
        throw new SyntaxError('Unknown aperture macro primitive')
    }
    draw(image, { image: primitive, x: 0, y: 0, angle, clear: !dark })
  }
  return { image }
}

export function standardAperture(code: string, args: number[], scale: number): Aperture {
  const image = plot()
  const [width, height] = args.map((n) => n * scale)
  const hole = args[code === 'C' ? 1 : code === 'P' ? 3 : 2] * scale
  const aperture: Aperture = { image }
  if (!(width >= 0) || width > 1e6) throw new SyntaxError('Invalid aperture')
  switch (code) {
    case 'C':
      aperture.diameter = width
      draw(image, { paths: [disc(0, 0, width)] })
      break
    case 'R':
      aperture.rectangle = [width, height]
      draw(image, { paths: [rectangle(0, 0, width, height)] })
      break
    case 'O': {
      const x = Math.max(0, width - height) / 2
      const y = Math.max(0, height - width) / 2
      draw(image, {
        paths: [
          [
            { x: -x, y: -y },
            { x, y }
          ]
        ],
        width: Math.min(width, height)
      })
      break
    }
    case 'P': {
      const shape = plot()
      draw(shape, { paths: [polygon(0, 0, args[1], width)] })
      draw(image, { image: shape, x: 0, y: 0, angle: radians(args[2]) })
      break
    }
    default:
      throw new SyntaxError('Unknown aperture')
  }
  if (hole > 0) draw(image, { paths: [disc(0, 0, hole)], clear: true })
  return aperture
}
