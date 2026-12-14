import type { PptxSlideTransition } from './playback-types'

export const cameraEffects = new Set<PptxSlideTransition['effect']>([
  'cube',
  'rotate',
  'prism',
  'orbit',
  'flip',
  'prestige',
  'switch',
  'gallery',
  'conveyor',
  'ferris',
  'fallOver'
])
const rad = Math.PI / 180
export function cameraFrames(tr: PptxSlideTransition, width: number, height: number) {
  const horizontal = tr.direction !== 'up' && tr.direction !== 'down'
  const extent = horizontal ? width : height
  const sign = tr.direction === 'right' || tr.direction === 'down' ? -1 : 1
  const inner = tr.effect === 'prism' && tr.inverted && !tr.content
  const depth =
    tr.effect === 'fallOver'
      ? height * 1.38
      : tr.effect === 'flip'
        ? extent * 0.94
        : tr.effect === 'gallery'
          ? extent * 1.28
          : inner && horizontal
            ? extent * 0.96
            : Math.max(width, height) * 1.62
  // Add the edge-on instant explicitly. A uniformly sampled, symmetric
  // half turn hides both sides at mid-time and misses the faster first face.
  const edge = 4 / 9
  const count = tr.effect === 'flip' ? 18 : tr.effect === 'gallery' ? 24 : 12
  const curve = (incoming: boolean) => {
    const frames: Keyframe[] = []
    for (let frame = 0; frame <= count; frame++) {
      const t = frame / count,
        theta = (Math.PI * t) / 2,
        s = Math.sin(theta),
        c = Math.cos(theta)
      let u = 0,
        lift = 0,
        z = 0,
        turn = 0,
        roll = 0,
        scale = 1,
        alpha = 1
      switch (tr.effect) {
        case 'prism':
        case 'cube':
        case 'orbit':
        case 'rotate': {
          const bend = tr.inverted || tr.effect === 'orbit' ? -1 : 1
          const content = tr.content || tr.effect === 'orbit' || tr.effect === 'rotate'
          const side = incoming ? c : s
          if (tr.inverted && !content) {
            // Viewed from inside the box, the middle edge is the furthest
            // from the camera. Keep the two projected edges on either side
            // of the same screen-space hinge as the camera backs away.
            const progress = horizontal ? t : t * t * (3 - 2 * t)
            const arc = Math.sin(progress * Math.PI)
            const phase = incoming ? 1 - progress : progress
            turn = (incoming ? -1 : 1) * (horizontal ? 59 * phase ** 1.12 : 90 * phase)
            const angle = Math.abs(turn) * rad
            const half = Math.cos(angle) / 2
            const gap = (horizontal ? 0.017 + 0.03 * (1 - arc) ** 2 : 0.023) * Math.min(1, 4 * arc)
            const hinge = horizontal
              ? Math.max(
                  -0.5,
                  Math.min(0.5, (0.5 - progress) * (1 + 0.26 * (1 - arc)) - 0.012 * arc)
                )
              : (0.5 - progress) * (1 - 0.12 * arc)
            // Match perspective at the common edge, not at the centres.
            const projection = 1 + (horizontal ? 0.72 : 0.34) * arc ** (horizontal ? 1.75 : 0.84)
            z = Math.sin(angle) * extent * 0.5 - depth * (projection - 1)
            u = (hinge * projection + (incoming ? 1 : -1) * (half + gap * projection)) * extent
            break
          }
          // Both faces share their rotating edge. Pull the camera back just
          // enough to keep that edge on screen, including portrait slides.
          u = (((incoming ? 1 : -1) * side) / 2) * extent
          z = (-side * extent) / 2
          if (bend < 0) z += Math.sin(Math.PI * t) * extent * 0.18
          else if (content) z += Math.sin(Math.PI * t) * extent * 0.23
          turn = (incoming ? 90 - 90 * t : -90 * t) * bend
          break
        }
        case 'gallery':
        case 'conveyor':
        case 'ferris': {
          const phase = incoming ? 1 - t : t
          const side = incoming ? 1 : -1
          if (tr.effect === 'ferris') {
            const angle = (phase * Math.PI) / 2
            lift = -side * Math.sin(angle) * height * 1.16
            u = -extent * (1 - Math.cos(angle)) * 0.68
            roll = -side * Math.sin(angle) * 22
            scale = 1 + 0.45 * Math.sin(Math.PI * phase)
          } else if (tr.effect === 'gallery') {
            // Both pages slide on one inclined rail. Derive the depth at
            // the centre of each page from its position along that rail.
            const lean = Math.sin(Math.PI * t)
            const slide = Math.min(1, Math.max(0, (t - 0.34) / 0.325))
            const travel = slide * slide * (3 - 2 * slide)
            const slope = (0.27 * lean * depth) / extent
            const yaw = Math.atan(slope)
            const gap = 0.125 - 0.03 * lean
            const joint = 0.5 + 0.04 * lean - (1 + gap - 0.02 * lean) * travel
            u = extent * (joint + (incoming ? gap : 0) + (side * Math.cos(yaw)) / 2)
            turn = -yaw / rad
            z = u * slope - depth * (1 / (1 - 0.2 * lean) - 1)
          } else {
            u = side * phase * extent
            turn = side * Math.sin(Math.PI * t) * 20
            lift = height * 0.085 * Math.sin(Math.PI * t)
            z = -extent * 0.21 * Math.sin(Math.PI * t)
          }
          break
        }
        case 'prestige': {
          if (incoming) {
            // Fill the viewport by the time the first crease exposes it.
            scale = 0.96 + 0.04 * Math.min(1, 2 * t)
          } else {
            lift = -height * t ** 4 * 1.2
            z = width * 0.12 * Math.sin(Math.PI * t)
            roll = 5 * Math.sin(Math.PI * t) * t
          }
          break
        }
        case 'flip': {
          const local = Math.min(1, incoming ? (1 - t) / (1 - edge) : t / edge)
          turn = (incoming ? 90 : -90) * local ** 2 * (0.25 + 0.75 * local ** 2)
          z = -0.17 * extent * Math.abs(Math.sin(turn * rad))
          // Only fade out once the outgoing edge is already perpendicular.
          alpha = (incoming ? t < edge : t > edge) ? 0 : 1
          break
        }
        case 'switch': {
          u = (incoming ? 1 : -1) * Math.sin(Math.PI * t) * extent * 0.5
          z = -(incoming ? 1 - t : t) * extent * 0.45
          scale = 1 - 0.02 * Math.sin(Math.PI * t)
          break
        }
        case 'fallOver':
          if (!incoming) {
            // The upper edge recedes. Compensate for the centre origin
            // in both axes to pin the lower edge throughout the descent.
            turn = Math.min(128, 100 * (t / 0.88) ** 5.2)
            lift = height * 0.5 * (1 - Math.cos(turn * rad))
            z = -height * 0.5 * Math.sin(turn * rad)
            alpha = Math.min(1, (1 - t) * 9)
          }
          break
      }
      const x = (horizontal ? u : 0) * sign,
        y = (horizontal ? 0 : u * sign) + lift
      // One corner leads the fall. Shear before projection and compensate
      // at the short edge so the sheet never opens a gap below the hinge.
      const lag = 0.25 * height * Math.sin(turn * rad)
      const rotation =
        tr.effect === 'fallOver'
          ? 'translateY(' +
            lag / 2 +
            'px) skewY(' +
            -sign * Math.atan(lag / width) +
            'rad) rotateX(' +
            turn +
            'deg)'
          : (horizontal ? 'rotateY(' : 'rotateX(') + turn * (horizontal ? sign : -sign) + 'deg)'
      const transform =
        'perspective(' +
        depth +
        'px) translate3d(' +
        x +
        'px,' +
        y +
        'px,' +
        z +
        'px) ' +
        rotation +
        ' rotateZ(' +
        roll * sign +
        'deg) scale(' +
        scale +
        ')'
      frames.push({
        offset: t,
        transform,
        opacity: alpha,
        zIndex: (
          tr.effect === 'fallOver' || tr.effect === 'prestige'
            ? !incoming
            : t >= (tr.effect === 'flip' ? edge : 0.5) === incoming
        )
          ? 2
          : 1,
        filter:
          'brightness(' +
          (inner
            ? 1 - 0.36 * Math.max(0, (Math.abs(turn) - 31) / 59)
            : 1 - 0.22 * (1 - Math.abs(Math.cos(turn * rad)))) +
          ')'
      })
    }
    return frames
  }
  return { incoming: curve(true), outgoing: curve(false) }
}
