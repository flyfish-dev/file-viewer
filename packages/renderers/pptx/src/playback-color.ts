import type { PptxPlaybackAction } from './playback-types'

type Triple = [number, number, number]
const unit = (v: number) => Math.max(0, Math.min(1, v))
function rgb(value: string): Triple | undefined {
  const hex = /^#([\da-f]{6})$/i.exec(value)
  if (hex) return [0, 2, 4].map((k) => parseInt(hex[1].slice(k, k + 2), 16) / 255) as Triple
  const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/]\s*[\d.]+)?\s*\)$/.exec(
    value
  )
  if (match) return match.slice(1, 4).map((n) => unit(Number(n) / 255)) as Triple
}
function hsl([r, g, b]: Triple): Triple {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min,
    l = (max + min) / 2
  const h = !d ? 0 : max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [(h * 60 + 360) % 360, d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l]
}
function cssHsl([h, s, l]: Triple) {
  return 'hsl(' + h + ' ' + unit(s) * 100 + '% ' + unit(l) * 100 + '%)'
}
function cssRgb(v: Triple) {
  return 'rgb(' + v.map((c) => Math.round(unit(c) * 255)).join(',') + ')'
}
export function colorFrames(
  action: Extract<PptxPlaybackAction, { kind: 'color' }>,
  base: string
): Keyframe[] {
  const start = action.from ?? base,
    from = rgb(start)
  // WebKit on iOS cannot interpolate SVG 'none' into a paint. Use the
  // destination hue at zero alpha so the missing stroke starts invisible.
  if (start === 'none' && action.to) {
    const target = rgb(action.to)
    if (target) {
      const transparent = 'rgba(' + target.map((c) => Math.round(c * 255)).join(',') + ',0)'
      return [{ [action.property]: transparent }, { [action.property]: action.to }]
    }
  }
  if (action.to && action.space !== 'hsl')
    return [{ [action.property]: start }, { [action.property]: action.to }]
  if (!from)
    return action.to ? [{ [action.property]: start }, { [action.property]: action.to }] : []
  const a = hsl(from)
  let delta: Triple | undefined
  if (action.by && 'rgb' in action.by) {
    const relative = action.by.rgb
    return [from, from.map((c, i) => c + relative[i]) as Triple].map((c) => ({
      [action.property]: cssRgb(c)
    }))
  }
  if (action.by && 'hsl' in action.by) {
    // Resolve the arc, not just its endpoint. A negative hue delta can
    // still request clockwise travel. Keep explicit full revolutions.
    const [h, s, l] = action.by.hsl
    let arc = h
    if (action.space === 'hsl' && h !== 0) {
      if (Math.abs(h) === 360) arc = action.counterClockwise ? -360 : 360
      else if (action.counterClockwise ? h > 0 : h < 0) arc += h > 0 ? -360 : 360
    }
    delta = [arc, s, l]
  } else if (action.to) {
    const target = rgb(action.to)
    if (!target) return []
    const b = hsl(target)
    if (a[1] < 0.0001) a[0] = b[0]
    if (b[1] < 0.0001) b[0] = a[0]
    let d = (b[0] - a[0] + 360) % 360
    if (action.counterClockwise && d > 0) d -= 360
    delta = [d, b[1] - a[1], b[2] - a[2]]
  }
  if (!delta) return []
  const change = delta
  const steps = Math.max(1, Math.ceil(Math.abs(change[0]) / 15))
  return Array.from({ length: steps + 1 }, (_, i) => ({
    offset: i / steps,
    [action.property]: cssHsl(a.map((c, j) => c + (change[j] * i) / steps) as Triple)
  }))
}
