import type { PptxDirection, PptxFilter } from './playback-types'

const clips: Record<PptxDirection, string> = {
  left: 'inset(0 0 0 100%)',
  right: 'inset(0 100% 0 0)',
  up: 'inset(100% 0 0 0)',
  down: 'inset(0 0 100% 0)'
}
export const vector: Record<PptxDirection, [number, number]> = {
  left: [1, 0],
  right: [-1, 0],
  up: [0, 1],
  down: [0, -1]
}
const pct = (n: number) => Math.round(n * 10000) / 100 + '%'
const point = (x: number, y: number) => pct(x) + ' ' + pct(y)
const unit = (n: number) => Math.min(1, Math.max(0, n))
const noise = (index: number) => (((index + 1) * 73) % 101) / 101

// Connect disjoint contours via a zero-area bridge. All frames have exactly
// the same number of vertices, so the compositor can interpolate them.
function regions(count: number, generate: (index: number) => string[]) {
  const points = ['0% 0%']
  for (let i = 0; i < count; i++) {
    const region = generate(i)
    points.push(...region, region[0], '0% 0%')
  }
  return 'polygon(' + points.join(',') + ')'
}

function rect(x: number, y: number, width: number, height: number) {
  return [point(x, y), point(x + width, y), point(x + width, y + height), point(x, y + height)]
}

function frames(count: number, sample: (progress: number) => string) {
  return Array.from({ length: count + 1 }, (_, i) => ({ clipPath: sample(i / count) }))
}

function radial(spokes: number, wedge: boolean, reverse: boolean, exit: boolean) {
  const divisions = Math.max(2, Math.ceil(12 / spokes))
  return frames(16, (progress) =>
    regions(spokes, (spoke) => {
      const points = ['50% 50%']
      for (let i = 0; i <= divisions; i++) {
        const sweep = (i / divisions - (wedge ? 0.5 : 0)) * progress * (reverse !== exit ? -1 : 1)
        const a = (2 * Math.PI * (spoke + sweep)) / spokes + (wedge && exit ? Math.PI : 0)
        points.push(point(0.5 + 0.78 * Math.sin(a), 0.5 - 0.78 * Math.cos(a)))
      }
      return points
    })
  )
}

function aperture(effect: string, inward: boolean, vertical: boolean) {
  const outline = (size: number) => {
    const d = size / 2,
      lo = 0.5 - d,
      hi = 0.5 + d
    if (effect === 'barn') return vertical ? rect(lo, 0, size, 1) : rect(0, lo, 1, size)
    if (effect === 'diamond')
      return [
        point(0.5, 0.5 - size),
        point(0.5 + size, 0.5),
        point(0.5, 0.5 + size),
        point(0.5 - size, 0.5)
      ]
    if (effect === 'plus')
      return [
        [lo, 0],
        [hi, 0],
        [hi, lo],
        [1, lo],
        [1, hi],
        [hi, hi],
        [hi, 1],
        [lo, 1],
        [lo, hi],
        [0, hi],
        [0, lo],
        [lo, lo]
      ].map(([x, y]) => point(x, y))
    if (effect === 'circle')
      return Array.from({ length: 32 }, (_, index) => {
        const a = (index * Math.PI) / 16
        return point(0.5 + size * 0.72 * Math.cos(a), 0.5 + size * 0.72 * Math.sin(a))
      })
    return rect(lo, lo, size, size)
  }
  if (!inward) return frames(1, (p) => 'polygon(' + outline(p).join(',') + ')')
  // An inward reveal is the complement of the shrinking centre.
  return frames(1, (p) => {
    const centre = outline(1 - p)
    return (
      'polygon(evenodd, 0% 0%,100% 0%,100% 100%,0% 100%,0% 0%,' +
      centre.concat(centre[0]).join(',') +
      ')'
    )
  })
}

function pattern(effect: PptxFilter, variant: string) {
  const vertical = variant.includes('vert') || variant === 'down'
  if (effect === 'checkerboard') {
    // A half-cell stagger, including the clipped first and last columns.
    return frames(1, (p) =>
      regions(42, (i) => {
        const row = Math.floor(i / 7),
          left = ((i % 7) - 1 + (row % 2) / 2) / 6
        const x = unit(left),
          width = unit(left + p / 6) - x
        return vertical ? rect(row / 6, x, 1 / 6, width) : rect(x, row / 6, width, 1 / 6)
      })
    )
  }
  if (effect === 'dissolve') {
    return frames(8, (p) =>
      regions(96, (i) => {
        const d = unit((p - noise(i) * 0.75) * 4)
        return rect(
          ((i % 12) + (1 - d) / 2) / 12,
          (Math.floor(i / 12) + (1 - d) / 2) / 8,
          d / 12,
          d / 8
        )
      })
    )
  }
  if (effect === 'strips') {
    const left = variant.includes('left') || variant.includes('l')
    const up = variant.includes('up') || variant.includes('u')
    return frames(10, (p) =>
      regions(12, (i) => {
        const width = unit(2 * p - i / 11)
        return rect(left ? 1 - width : 0, (up ? 11 - i : i) / 12, width, 1 / 12)
      })
    )
  }
  const random = effect === 'randombar'
  const count = random ? 32 : 6
  return frames(random ? 8 : 1, (p) =>
    regions(count, (i) => {
      const amount = random ? unit(4 * p - noise(i) * 3) : p
      return vertical
        ? rect(i / count, 0, amount / count, 1)
        : rect(0, i / count, 1, amount / count)
    })
  )
}

function filterFrames(
  effect: PptxFilter,
  variant: string,
  direction: PptxDirection,
  exit: boolean
): Keyframe[] {
  const vertical = variant.includes('vertical')
  switch (effect) {
    case 'flash':
      return [
        { opacity: 0 },
        { opacity: 1, offset: 0.14 },
        { opacity: 0.15, offset: 0.48 },
        { opacity: 1 }
      ]
    case 'random': {
      const choices: PptxFilter[] = [
        'blinds',
        'checkerboard',
        'circle',
        'wipe',
        'wheel',
        'dissolve'
      ]
      return filterFrames(
        choices[Math.floor(Math.random() * choices.length)],
        variant,
        direction,
        exit
      )
    }
    case 'wipe':
      return [{ clipPath: clips[direction] }, { clipPath: 'inset(0)' }]
    case 'wheel':
    case 'wedge': {
      const count = parseInt(variant, 10)
      return radial(
        [1, 2, 3, 4, 8].includes(count) ? count : 1,
        effect === 'wedge',
        variant.endsWith('reverse'),
        exit
      )
    }
    case 'slide':
    case 'stretch': {
      const side = variant.includes('bottom')
        ? 'up'
        : variant.includes('top')
          ? 'down'
          : variant.includes('right')
            ? 'left'
            : variant.includes('left')
              ? 'right'
              : direction
      const [x, y] = vector[side]
      if (effect === 'slide') return [{ translate: pct(x) + ' ' + pct(y) }, { translate: '0% 0%' }]
      return [
        { scale: x ? '0 1' : '1 0', translate: pct(x / 2) + ' ' + pct(y / 2) },
        { scale: '1 1', translate: '0% 0%' }
      ]
    }
    case 'circle':
    case 'box':
    case 'diamond':
    case 'plus':
    case 'barn':
      return aperture(effect, variant.startsWith('in') !== exit, vertical)
    case 'strips':
    case 'checkerboard':
    case 'blinds':
    case 'randombar':
    case 'dissolve':
      return pattern(effect, variant)
    case 'pixelate':
      return [
        { filter: 'blur(14px)', opacity: 0 },
        { filter: 'blur(0px)', opacity: 1 }
      ]
    case 'image':
    case 'fade':
      return [{ opacity: 0 }, { opacity: 1 }]
  }
}

type TransitionMask =
  'honeycomb' | 'glitter' | 'fracture' | 'curtains' | 'drape' | 'wind' | 'shred' | 'ripple'

// Interpolate a single clip on the live slide. Shared cell edges meet exactly
// at the last keyframe, even if a slide contains a playing video or a canvas.
function maskFrames(effect: TransitionMask, mirror: boolean) {
  const xy = (x: number, y: number) => point(mirror ? 1 - x : x, y)
  if (effect === 'ripple') {
    return frames(10, (t) =>
      regions(1, () =>
        Array.from({ length: 48 }, (_, i) => {
          const a = (i * Math.PI) / 24
          const radius = 0.74 * t + 0.04 * Math.sin(t * Math.PI) * Math.sin(8 * a - 12 * t)
          return xy(0.5 + radius * Math.cos(a), 0.5 + radius * Math.sin(a))
        })
      )
    )
  }
  if (effect === 'curtains' || effect === 'drape') {
    const side = (t: number, sign: number) =>
      Array.from({ length: 17 }, (_, i) => {
        const u = (sign > 0 ? i : 16 - i) / 16
        const fold = Math.sin(t * Math.PI) * (0.04 * Math.cos(u * Math.PI * 8) + 0.12 * (u - 0.5))
        return effect === 'curtains'
          ? xy(0.5 + sign * 0.5 * unit(t + fold), u)
          : xy(u, sign > 0 ? 0 : unit(t + fold))
      })
    return frames(6, (t) => regions(1, () => [...side(t, 1), ...side(t, -1)]))
  }
  if (effect === 'shred' || effect === 'wind') {
    const rows = effect === 'shred' ? 26 : 12
    return frames(6, (t) =>
      regions(rows, (i) => {
        const x = unit(t * 1.6 - 0.6 * noise(i))
        const y = i / rows,
          end = (i + 1) / rows
        const tip = unit(x + (effect === 'wind' ? 0.25 : 0.04) * Math.sin(Math.PI * x))
        return [xy(0, y), xy(x, y), xy(tip, (y + end) / 2), xy(x, end), xy(0, end)]
      })
    )
  }
  if (effect === 'fracture') {
    // Adjacent triangles share a vertex on the perimeter and one at impact.
    const rim = (i: number) => {
      const t = (i % 24) / 6
      return [unit(Math.min(t, 3 - t)), unit(Math.min(t - 1, 4 - t))]
    }
    return frames(6, (t) =>
      regions(24, (i) => {
        const a = rim(i),
          b = rim(i + 1),
          c = [0.42, 0.47]
        const d = unit(2 * t - noise(i))
        const [mx, my] = c.map((v, axis) => (v + a[axis] + b[axis]) / 3)
        return [a, b, c].map(([x, y]) => xy(mx + d * (x - mx), my + d * (y - my)))
      })
    )
  }
  if (effect === 'honeycomb') {
    const hexagon = [
      [-2, 0],
      [-1, -1],
      [1, -1],
      [2, 0],
      [1, 1],
      [-1, 1]
    ]
    return frames(5, (t) =>
      regions(63, (i) => {
        const col = i % 9,
          row = Math.floor(i / 9)
        const d = unit(2 * t - (col + row) / 14)
        return hexagon.map(([x, y]) =>
          xy((col + (x * d) / 3) / 8, (row + ((col % 2) + y * d) / 2) / 6)
        )
      })
    )
  }
  return frames(6, (t) =>
    regions(60, (i) => {
      const d = unit(t * 2.5 - noise(i) * 1.5)
      const a = ((1 - d) * Math.PI) / 2
      const c = (Math.cos(a) * d) / 2,
        s = (Math.sin(a) * d) / 2
      return [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1]
      ].map(([x, y]) =>
        xy(((i % 10) + 0.5 + x * c - y * s) / 10, (Math.floor(i / 10) + 0.5 + x * s + y * c) / 6)
      )
    })
  )
}

// Reuse geometry across text/graphic siblings. Never reverse shared arrays in place.
const cache = new Map<string, Keyframe[]>()
function cached(key: string, build: () => Keyframe[]): Keyframe[] {
  let value = cache.get(key)
  if (!value) {
    value = build()
    if (cache.size >= 32) cache.delete(cache.keys().next().value!)
    cache.set(key, value)
  }
  return value
}

// The player runs exit keyframes backwards. Complement the retained
// region for directional filters before reversing playback.
export function revealFrames(
  effect: PptxFilter,
  variant = '',
  direction: PptxDirection = 'left',
  exit = false
) {
  return cached([effect, variant, direction, exit].join(':'), () =>
    filterFrames(effect, variant, direction, exit)
  )
}

export function transitionMask(effect: TransitionMask, mirror: boolean) {
  return cached(effect + ':' + mirror, () => maskFrames(effect, mirror))
}
