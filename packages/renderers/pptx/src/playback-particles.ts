import { honeycombSheet } from './playback-mesh'
import type { PptxSlideTransition } from './playback-types'

type Layer = (time: number) => void
const unit = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (v: number) => v * v * (3 - 2 * v)

// A fixed field makes scrubbing and replay reversible. Bars gradually
// expose the next slide, while each dissolve cell changes in a single step.
export function scatterMask(
  data: Uint8ClampedArray,
  seeds: Float32Array,
  bars: boolean,
  t: number
) {
  const eased = smooth(t)
  const progress = bars ? eased : 0.75 * t + 0.25 * eased
  for (let i = 0; i < data.length / 4; i++) {
    data[i * 4 + 3] = bars
      ? 255 * unit(1 + (seeds[i] * 0.64 - progress) / 0.36)
      : seeds[i] >= progress
        ? 255
        : 0
  }
}

function randomField(size: number) {
  const seeds = new Float32Array(size)
  let seed = 173
  for (let i = 0; i < size; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    seeds[i] = seed / 4294967296
  }
  return seeds
}

function gridColumns(w: number, h: number, density: number, aspect: number) {
  return Math.max(1, Math.min(160, Math.round(Math.sqrt((density * w) / (h * aspect)))))
}

// Rows are offset by half a cell. Both shapes stay upright regardless of
// travel direction. Share one delay map between the two faces so their
// pivots stay in register when seeking or reversing the clock.
function glitterField(w: number, h: number, hex: boolean, vertical: boolean, invert: boolean) {
  // About 30 rows on a widescreen slide. Preserve the shape and cell
  // budget for portrait pages, too.
  const density = hex ? 1020 : 900
  const aspect = hex ? 1.56 : 16 / 9
  const cols = gridColumns(w, h, density, aspect)
  const rows = Math.max(1, Math.round(density / cols))
  const dx = w / cols
  const dy = h / rows
  const height = dy * (hex ? 2 / 3 : 1)
  // A wider sweep leaves less time for each facet to turn. The right
  // edge leads a narrower band than the left in the native transition.
  const sweep = vertical ? 0.41 : invert ? 0.49 : 0.34
  const turn = 0.438 - sweep * 0.52
  const jitter = (1 - sweep) * 0.28
  const span = sweep + jitter
  const starts = randomField((cols + 1) * (rows + 1))
  for (let k = 0; k < starts.length; k++) {
    const row = Math.floor(k / (cols + 1))
    const col = (k % (cols + 1)) + (row & 1) * 0.5
    const pos = vertical ? row / rows : Math.min(1, col / cols)
    starts[k] = sweep * (invert ? 1 - pos : pos) + jitter * starts[k]
  }

  return (ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, incoming: boolean): Layer => {
    const rate = (incoming ? -1 : 1) / turn
    const tilt = incoming ? 0.25 : -0.25
    let empty = true
    return (time) => {
      const progress = time * (1 - 0.08 * (1 - time))
      const t = incoming ? 1 - progress : progress
      if (!empty) ctx.clearRect(0, 0, w, h)
      empty = t >= span + turn
      if (empty) return
      if (t <= 0) {
        ctx.drawImage(source, 0, 0)
        return
      }
      // Mirror the clock for the arriving face. The horizontal span
      // collapses edge-on while the upright diagonal stays in place.
      const phase = incoming ? span - t : t
      ctx.beginPath()
      for (let k = 0, row = 0; row <= rows; row++) {
        const y = row * dy
        const offset = (row & 1) * 0.5
        for (let col = 0; col <= cols; col++, k++) {
          const p = (phase - starts[k]) * rate
          if (p >= 1) continue
          const x = (col + offset) * dx
          const angle = Math.max(0, p)
          const half = dx * 0.5 * (angle ? Math.cos(angle * (Math.PI / 2)) : 1)
          const radius = height * (1.018 - 0.09 * angle)
          const lean = angle * half * tilt
          const side = hex ? radius / 2 : 0
          ctx.moveTo(x - half, y - side)
          ctx.lineTo(x + lean, y - radius)
          ctx.lineTo(x + half, y - side)
          if (hex) ctx.lineTo(x + half, y + side)
          ctx.lineTo(x - lean, y + radius)
          if (hex) ctx.lineTo(x - half, y + side)
          ctx.closePath()
        }
      }
      ctx.fill()
      ctx.globalCompositeOperation = 'source-in'
      ctx.drawImage(source, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
    }
  }
}

// Each slide is rasterized once. The two fields share a WAAPI clock and
// require no pixel readback, external URLs, per-grain elements or WebGL.
export function particleFields(
  parent: HTMLElement,
  images: HTMLImageElement[],
  tr: PptxSlideTransition,
  width: number,
  height: number,
  clock: Animation,
  animate: (el: Element, keys: Keyframe[]) => void,
  alive: () => boolean
) {
  const doc = parent.ownerDocument
  const view = doc.defaultView!
  const viewport = view.innerWidth
  const small = viewport > 0 && viewport <= 640 && view.matchMedia?.('(pointer: coarse)').matches
  const vortex = tr.effect === 'vortex'
  // During the vortex both sheets scatter into thousands of fragments.
  // Cap those temporary textures at two samples per visible CSS pixel.
  // The slide itself and the other transitions keep their normal scale.
  const scale = Math.min(
    1,
    1360 / Math.max(width, height),
    Math.sqrt(850000 / (width * height)),
    small && vortex ? (2 * viewport) / width : 1
  )
  const w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale))
  const vertical = tr.direction === 'up' || tr.direction === 'down'
  const invert = tr.direction === 'right' || tr.direction === 'down'
  const glitter = tr.effect === 'glitter'
    ? glitterField(w, h, tr.pattern === 'hexagon', vertical, invert)
    : null
  const confetti = tr.effect === 'shred'
  const bars = tr.effect === 'randomBar'
  const scatter = bars || tr.effect === 'dissolve'
  const honeycomb = tr.effect === 'honeycomb'
  const layers: Layer[] = []
  // Bound fill and draw calls independently of the slide's declared size.
  const density = scatter ? 2560 : small ? 2300 : vortex ? 9400 : 5400
  // Torn paper has wide, shallow faces. Keep the same area budget as the
  // square particles, including on tall slides and narrow touch screens.
  const aspect = confetti ? 7 / 3 : 1
  const cols = gridColumns(w, h, density, aspect)
  const rows = Math.max(1, confetti ? Math.floor(density / cols) : Math.round(density / cols))
  const dx = w / cols,
    dy = h / rows
  const size = (cols + 1) * (rows + 1)
  const maskWidth = bars ? (tr.orientation === 'vertical' ? 64 : 1) : 54
  const maskHeight = bars ? (tr.orientation === 'vertical' ? 1 : 48) : 42
  const seeds = randomField(honeycomb || glitter ? 0 : scatter ? maskWidth * maskHeight : size * 3)

  // Queue the few shards nearest the eye. In scanline order the next
  // row overpaints their projected faces. Reuse one buffer for both planes.
  const foreground: number[] = []
  for (const [index, image] of images.entries()) {
    const incoming = index === 1
    // Viewed from the opposite direction the two planes swap depth as
    // well as travel. One flies past the camera while the other recedes.
    const nearField = vortex && !vertical && incoming !== invert
    const approach = vertical ? 0.65 : 0.76
    const taper = vertical ? 0.15 : nearField ? 0.19 : 0.24
    const receding = incoming === invert
    const acceleration = nearField ? (incoming ? 0.18 : 0.12) : 0
    const twist = receding ? -0.17 : 0.22
    const contraction = nearField ? 0.38 : 0.145
    const expansion = nearField ? 0.048 : 0.06
    const plane = doc.createElement('div')
    plane.style.cssText = 'position:absolute;inset:0;overflow:hidden'
    const source = doc.createElement('canvas'),
      canvas = doc.createElement('canvas')
    source.width = canvas.width = w
    source.height = canvas.height = h
    canvas.style.cssText = 'display:block;width:100%;height:100%'
    const raster = source.getContext('2d'),
      ctx = canvas.getContext('2d')
    if (!raster || !ctx) return
    raster.drawImage(image, 0, 0, w, h)
    plane.append(canvas)
    parent.append(plane)
    if (scatter) {
      // Keep the threshold field small regardless of document dimensions.
      // Composite a single texture, without reading the slide's pixels.
      const mask = doc.createElement('canvas')
      mask.width = maskWidth
      mask.height = maskHeight
      const alpha = mask.getContext('2d')
      if (!alpha) return
      const pixels = alpha.createImageData(mask.width, mask.height)
      ctx.imageSmoothingEnabled = bars
      animate(plane, [{ opacity: 1 }, { opacity: bars ? 0.86 : 0.96, offset: 0.8 }, { opacity: 0 }])
      layers.push((t) => {
        scatterMask(pixels.data, seeds, bars, t)
        alpha.putImageData(pixels, 0, 0)
        ctx.globalCompositeOperation = 'copy'
        ctx.drawImage(source, 0, 0)
        ctx.globalCompositeOperation = 'destination-in'
        ctx.drawImage(mask, 0, 0, w, h)
      })
      continue
    }
    if (glitter) {
      // The two planes pass at slightly different depths. Keep the
      // untouched ends at unit scale and the facet grid in local space.
      const keys = [
        { transform: 'scale(1)' },
        { transform: incoming ? 'scale(1.004)' : 'scale(1.012)' },
      ]
      animate(plane, incoming ? keys.reverse() : keys)
      layers.push(glitter(ctx, source, incoming))
      continue
    }
    if (honeycomb) {
      // All hexagons travel in one rigid plane. Two animated surfaces and
      // local alpha masks avoid promoting every cell to a compositor layer.
      const scene = honeycombSheet(tr, height / width, incoming)
      // Both sheets stay parallel to the viewport. Project once per key,
      // so compositors that flatten the camera still keep the same depth.
      if (!incoming) plane.style.zIndex = '1'
      const focal = 1.8
      const keys = Array.from({ length: 25 }, (_, i) => {
        const t = i / 24
        // Ease into the final spacing before the seams disappear. The
        // arriving plane travels farthest at the start of its approach.
        const z = incoming
          ? -focal * t ** 3 * (2 + 3 * unit(2 * t))
          : Math.min(1.45, (8.5 + 3.11 * t) * t * t)
        const turn = (incoming ? 2.4 + 2 * t * t : -3.05) * t * t
        return { transform: 'scale(' + focal / (focal - z) + ') rotate(' + turn + 'rad)' }
      })
      animate(plane, incoming ? keys.reverse() : keys)
      let clear = true
      layers.push((time) => {
        const t = incoming ? 1 - time : time
        if (!clear) ctx.clearRect(0, 0, w, h)
        clear = t >= scene.last
        if (clear) return
        if (t <= 0) {
          ctx.drawImage(source, 0, 0)
          return
        }
        const k = scene.scale(t)
        for (const cell of scene.faces) {
          const opacity = scene.alpha(cell, t)
          if (!opacity) continue
          ctx.globalAlpha = opacity
          ctx.beginPath()
          const [cx, cy] = cell.center
          for (const [x, y] of cell.polygon)
            ctx.lineTo((cx + (x - cx) * k) * w, (cy + (y - cy) * k) * h)
          ctx.fill()
        }
        ctx.globalAlpha = 1
        // Fill only the gaps under the moving front. Applying an opacity
        // ramp to the entire canvas would also dim the intact hexagons.
        const front = t * (incoming ? 10 : 9) - (incoming ? 0.83 : 1.08)
        if (front < 1) {
          const shade = ctx.createLinearGradient(front * w, 0, (front + 1) * w, 0)
          shade.addColorStop(0, 'transparent')
          shade.addColorStop(1, 'black')
          ctx.fillStyle = shade
          ctx.fillRect(0, 0, w, h)
          ctx.fillStyle = 'black'
        }
        ctx.globalCompositeOperation = 'source-in'
        ctx.drawImage(source, 0, 0)
        ctx.globalCompositeOperation = 'source-over'
      })
      continue
    }
    // Stagger depth as the near field passes the far one. Equal scales
    // collapse the two fields into one plane at the crossover.
    const depth = vortex ? (nearField ? 1.12 : 1.02) : incoming ? 0.72 : 0.78
    // Rotate the sheet as a whole under the camera's perspective. Keep
    // individual fragments on a single canvas rather than thousands of layers.
    const edge = incoming && tr.inward !== false ? -1 : 1
    const focusX = incoming ? w * (0.5 + 0.12 * edge) : w * 0.5
    const focusY = incoming ? h * 0.18 : h * 0.5
    const yaw = incoming ? -edge : 1
    const tilt = confetti ? ` rotateY(${yaw * 40}deg) rotateX(-48deg) rotateZ(${yaw * 5}deg)` : ''
    const frames = [{ transform: 'scale(1)' }, { transform: 'scale(' + depth + ')' + tilt }]
    animate(plane, incoming ? frames.reverse() : frames)
    const stagger = nearField ? 0.165 : 0.23
    const length = vertical ? (receding ? 0.46 : 0.41) : nearField ? 0.39 : 0.435
    const dispersal = incoming ? 0.408 : 0.55
    const delay = 0.065
    const end = confetti ? dispersal + 0.04 : stagger + length + delay
    // A horizontal sheet finishes crossing the lens at the midpoint.
    // The vertical sweep carries on until both planes are well apart.
    const flightDuration = nearField ? stagger : length * 0.7
    const liftOff = nearField ? 0.5 - flightDuration : stagger + delay
    let empty = true
    layers.push((time) => {
      const progress = vertical && vortex ? time * (0.96 + 0.04 * time) : time
      const phase = incoming ? 1 - progress : progress
      // A sheet passing close to the lens accelerates through the turn.
      const t = phase * (1 - acceleration * (1 - phase))
      if (!empty) ctx.clearRect(0, 0, w, h)
      empty = t >= end
      if (empty) return
      // Depth falloff is common to all fragments of the same sheet.
      // As a sheet crosses the focus plane its broad faces briefly catch
      // the light. The distant field crosses later than the near one.
      const crossing = Math.max(
        0,
        1 - Math.abs(t - (nearField ? 0.22 : 0.37)) * (nearField ? 9 : 6)
      )
      if (vortex) {
        const shade = unit((t - 0.105) / 0.48) * (nearField ? 0.71 : 0.62)
        ctx.globalAlpha = 1 - shade * (1 - crossing * (vertical ? (receding ? 0.75 : 0.15) : 0.92))
      }
      // Until the tear starts, copy the intact sheet in one draw.
      if (t <= (confetti ? 0.04 : 0)) {
        ctx.drawImage(source, 0, 0)
        return
      }
      const reach = nearField
        ? 0.64 + 0.255 * crossing
        : vertical
          ? approach + 0.035 * crossing
          : approach + 0.2 * Math.max(0, 1 - Math.abs(t - 0.5) * 5)
      const focus = 1 + (nearField || (vertical && receding) ? 0.06 : 0.015) * crossing
      const retreat = !receding ? 0 : vertical ? 0.09 : 0.35 * (1 - unit((t - 0.4) * 10))
      // Move only the loose front sheet past the far one. Project its
      // shared travel once per frame, independently of per-shard spin.
      const flight = !vortex || receding ? 0 : unit((t - liftOff) / flightDuration)
      const offset = (invert ? -0.5 : 0.5) * smooth(flight)
      const originX = vertical ? w / 2 : (0.5 + offset) * w
      const originY = vertical ? (0.5 + offset) * h : h / 2
      // Ahead of the wave every tile is still flat and in register.
      // Copy that strip in one operation, preserving the source pixels.
      const count = vertical ? rows : cols
      const flat = vortex ? Math.floor(count * (1 - unit(t / stagger))) : 0
      // Skip complete rows even if the last tile got the maximum delay.
      const gone = vortex ? Math.floor(count * unit((t - length - delay) / stagger)) : 0
      const first = invert ? gone : flat
      const last = count - (invert ? flat : gone)
      if (flat) {
        const x = !vertical && invert ? last * dx : 0
        const y = vertical && invert ? last * dy : 0
        const sw = vertical ? w : flat * dx
        const sh = vertical ? flat * dy : h
        ctx.drawImage(source, x, y, sw, sh, x, y, sw, sh)
      }
      foreground.length = 0
      const maxY = vertical ? last : rows,
        maxX = vertical ? cols : last
      for (let j = vertical ? first : 0; j < maxY; j++) {
        for (let i = vertical ? 0 : first; i < maxX; i++) {
          const k = (j * (cols + 1) + i) * 3
          const a = seeds[k],
            b = seeds[k + 1],
            c = seeds[k + 2]
          const x = i * dx,
            y = j * dy
          if (confetti) {
            // Project the loose fragments around a moving tear. Those on
            // the crease stay in register while the outer pieces scatter.
            const p = (t - a * 0.04) / dispersal
            if (p >= 1) continue
            const travel = Math.max(0, p)
            const drift = incoming ? travel * (1 + (1 - travel) ** 2) : travel
            const side = incoming && edge === 1 ? 1 - x / w : x / w
            const crease = Math.abs(side - 0.5 + 0.35 * drift)
            const jitter = crease * drift * drift
            // The fragments approach the lens only near the end of their travel.
            const lift = incoming ? unit((travel - 0.62) / 0.38) : unit((travel - 0.94) / 0.06)
            const near = lift * lift
            // The arriving paper fans out from the upper corner. Project
            // distance and fragment size about the same vanishing point.
            const slope = incoming ? Math.abs(side - 0.32) + Math.abs(y / h - 0.18) : 0
            // A far sheet gathers at the vanishing point as a second
            // population of loose flecks crosses in front of the viewer.
            const depth = incoming
              ? -2.18 + 0.45 * slope + 3.4 * unit((b - 0.48) / 0.29)
              : 0.2 + 0.79 * b
            const scale = 1 / Math.max(0.09, 1 - near * depth)
            const fall = incoming ? 0 : 0.035 * drift * drift
            const tx = focusX + (x - focusX + ((c - 0.5) * jitter * 0.14 + fall) * w) * scale
            const ty =
              focusY +
              (y -
                focusY +
                h *
                  ((a - 0.5) * jitter * 0.22 +
                    fall +
                    0.105 * (0.7 - side) * drift +
                    near * (incoming ? 0.32 * (c + 0.5) : 1.4 * b - 0.58))) *
                scale
            // The long rows rotate edge-on as they detach, then widen
            // again as the flying pieces approach the camera.
            const turn = unit((drift - 0.06) * 4)
            const fold = 0.55 + 0.45 * unit(crease * 4)
            const width =
              (dx + 0.6) * scale * (1 - (0.52 - 0.11 * drift) * turn * (0.24 + 0.76 * a) * fold)
            const height = (dy + 0.67 - 0.25 * drift) * scale * (1 - 0.28 * drift * c)
            if (ty > h || ty < -height || tx > w || tx < -width) continue
            ctx.drawImage(source, x, y, dx, dy, tx, ty, width, height)
            continue
          }
          const axis = vertical ? y / h : x / w
          const position = invert ? axis : 1 - axis
          const p = unit((t - stagger * position - delay * a) / length)
          if (p >= 1) continue
          const s = smooth(p)
          // At most 0.22 radians. The omitted terms move a corner by
          // less than 0.01 px, without two trig calls per fragment.
          const angle = s * twist
          const a2 = angle * angle
          const sin = angle * (1 - a2 / 6),
            cos = 1 - a2 * (0.5 - a2 / 24)
          // A small fraction passes close to the eye. Tie their size
          // and their travel to the same depth to avoid a flat wipe.
          // The forward spiral passes the lens earlier. Projecting its
          // apex at the midpoint would keep it behind the distant sheet.
          const lens = nearField ? Math.min(p / 0.35, (1 - p) / 0.65) : 1 - Math.abs(p - 0.5) * 2
          const zoom = 1 / (1 - reach * lens * (2 - lens) * a * a * a * a)
          const radius = 1 - contraction * s + expansion * (zoom - 1)
          const u = x - w / 2,
            v = y - h / 2
          const x1 = originX + (b - 0.5) * p * w * 0.5 + (u * cos - v * sin) * radius
          const y1 = originY + (c - 0.5) * p * h * 0.67 + (u * sin + v * cos) * radius
          const span =
            (1 - p * p) *
            zoom *
            (1 - taper * unit(2 * p)) *
            focus *
            (1 - retreat * unit((p - 0.31) * 3))
          const foreshortening = 1 - 0.64 * unit(p * 3) * b
          const width = (dx + 0.65) * span * (vertical ? 1 : foreshortening)
          const height = (dy + 0.65) * span * (vertical ? foreshortening : 1)
          if (width < 0.2 || height < 0.2 || x1 > w || y1 > h || x1 < -width || y1 < -height)
            continue
          if (span > 2.5) foreground.push(x, y, x1, y1, width, height)
          else ctx.drawImage(source, x, y, dx, dy, x1, y1, width, height)
        }
      }
      for (let i = 0; i < foreground.length; i += 6) {
        ctx.drawImage(
          source, foreground[i], foreground[i + 1], dx, dy,
          foreground[i + 2], foreground[i + 3], foreground[i + 4], foreground[i + 5]
        )
      }
    })
  }
  let frame = 0,
    last = -1
  const draw = () => {
    if (!alive()) return
    const progress = unit(Number(clock.currentTime ?? 0) / tr.duration)
    if (progress !== last) {
      for (const paint of layers) paint(progress)
      last = progress
    }
    frame = view.requestAnimationFrame(draw)
  }
  draw()
  return () => view.cancelAnimationFrame(frame)
}
