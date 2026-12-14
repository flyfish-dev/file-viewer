import {
  buildSurface,
  peelFold,
  waveOrigin,
  type Face,
  type Point,
  type Surface
} from './playback-mesh'
import { particleFields } from './playback-particles'
import type { PptxSlideTransition } from './playback-types'

const svgNS = 'http://www.w3.org/2000/svg'
const elementsForFrames = 'video,canvas'
const precision = (v: number) => +v.toFixed(5)

/** An inert image of this slide only. The slide itself stays mounted, and all
 * fragments share one decoded image. A blocked or unsupported capture leaves
 * the live-slide transition in place. */
function texture(slot: HTMLElement, width: number, height: number) {
  const slide = slot.matches('.slide') ? slot : slot.querySelector<HTMLElement>(':scope > .slide')
  const owner = slot.closest<HTMLElement>('.flyfish-pptx-content')
  if (!slide || !owner) return
  const doc = slot.ownerDocument,
    view = doc.defaultView
  if (!view?.URL.createObjectURL) return
  const copy = slide.cloneNode(true) as HTMLElement
  const originals = slide.querySelectorAll<HTMLCanvasElement | HTMLVideoElement>(elementsForFrames)
  const copies = copy.querySelectorAll(elementsForFrames)
  for (let i = 0; i < originals.length; i++) {
    const source = originals[i],
      replacement = doc.createElement('img')
    let url = ''
    if (source instanceof view.HTMLVideoElement && source.readyState < 2) url = source.poster
    else {
      const canvas = doc.createElement('canvas')
      const nativeWidth = source instanceof view.HTMLVideoElement ? source.videoWidth : source.width
      const nativeHeight =
        source instanceof view.HTMLVideoElement ? source.videoHeight : source.height
      if (nativeWidth && nativeHeight) {
        const scale = Math.min(1, width / nativeWidth, height / nativeHeight)
        canvas.width = Math.max(1, Math.round(nativeWidth * scale))
        canvas.height = Math.max(1, Math.round(nativeHeight * scale))
        const context = canvas.getContext('2d')
        if (context) {
          context.drawImage(source, 0, 0, canvas.width, canvas.height)
          url = canvas.toDataURL()
        }
      }
    }
    if (!url.startsWith('data:image/')) return
    replacement.className = source.className
    replacement.style.cssText = source.style.cssText
    replacement.src = url
    copies[i].replaceWith(replacement)
  }
  const root = doc.createElementNS(svgNS, 'svg'),
    foreign = doc.createElementNS(svgNS, 'foreignObject')
  for (const [name, value] of [
    ['width', width],
    ['height', height]
  ] as const) {
    root.setAttribute(name, String(value))
    foreign.setAttribute(name, String(value))
  }
  const wrapper = owner.cloneNode(false) as HTMLElement
  wrapper.style.cssText = 'position:relative;inset:0;transform:none;width:100%;height:100%;margin:0'
  const style = doc.createElementNS(svgNS, 'style')
  const stylesheet = owner.getRootNode() as ShadowRoot | Document
  style.textContent = [
    stylesheet.querySelector('#flyfish-pptx-native-style')?.textContent,
    ...Array.from(owner.querySelectorAll(':scope > style'), (s) => s.textContent)
  ].join('\n')
  copy.classList.remove('is-transition-outgoing')
  copy.classList.add('is-active-slide')
  wrapper.append(copy)
  foreign.append(wrapper)
  root.append(style, foreign)
  const data = new view.XMLSerializer().serializeToString(root)
  const uri = view.URL.createObjectURL(
    new view.Blob([data], { type: 'image/svg+xml;charset=utf-8' })
  )
  return { uri, release: () => view.URL.revokeObjectURL(uri) }
}

function makeFace(scene: Surface, face: Face, width: number, height: number, incoming: boolean) {
  const points = face.polygon,
    p = points[0],
    q = points[1]
  const r = points
    .slice(2)
    .reduce(
      (best, v) => (Math.abs(cross(p, q, v)) > Math.abs(cross(p, q, best)) ? v : best),
      points[2]
    )
  function cross(a: Point, b: Point, c: Point) {
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  }
  const det = cross(p, q, r) * width * height
  if (Math.abs(det) < 0.001) return
  // Give adjacent triangles a subpixel overlap. Independent clip paths
  // otherwise let the next slide show through antialiased diagonals.
  const hull: Point[] =
    points.length === 3
      ? points.map(([x, y]) => [x + (x - face.center[0]) * 0.025, y + (y - face.center[1]) * 0.025])
      : points
  const left = Math.min(...hull.map((v) => v[0])) * width,
    top = Math.min(...hull.map((v) => v[1])) * height
  const w = Math.max(...hull.map((v) => v[0])) * width - left,
    h = Math.max(...hull.map((v) => v[1])) * height - top
  const outline = hull
    .map(
      ([x, y]) =>
        precision(((x * width - left) / w) * 100) +
        '% ' +
        precision(((y * height - top) / h) * 100) +
        '%'
    )
    .join(',')
  const frames: Keyframe[] = []
  const times = scene.keyTimes?.(face)
  const steps = times ? times.length - 1 : 12
  for (let i = 0; i <= steps; i++) {
    const index = incoming ? steps - i : i
    const t = times ? times[index] : index / steps
    const offset = incoming ? 1 - t : t
    const [a, b, c] = [p, q, r].map((point) => {
      const v = scene.vertex(face, point, t)
      return [v[0] * width, v[1] * height, v[2] * width]
    })
    const u = a.map(
      (_, j) => (((b[j] - a[j]) * (r[1] - p[1]) - (c[j] - a[j]) * (q[1] - p[1])) * height) / det
    )
    const v = a.map(
      (_, j) => (((q[0] - p[0]) * (c[j] - a[j]) - (r[0] - p[0]) * (b[j] - a[j])) * width) / det
    )
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const length = Math.hypot(...normal)
    const n = length > 1e-6 ? normal.map((x) => x / length) : [0, 0, 1]
    const pos = a.map((z, j) => z - (p[0] * width - left) * u[j] - (p[1] * height - top) * v[j])
    const matrix = [...u, 0, ...v, 0, ...n, 0, pos[0] - left, pos[1] - top, pos[2], 1].map(
      precision
    )
    const facing = scene.translucentFold && n[2] < 0 ? -0.86 * n[2] : n[2]
    const light = clampLight(0.66 + 0.34 * facing - 0.13 * n[0] + 0.1 * n[1])
    frames.push({
      offset,
      transform: 'matrix3d(' + matrix.join(',') + ')',
      opacity: scene.alpha(face, t),
      filter: light === 1 ? 'none' : 'brightness(' + precision(light) + ')'
    })
  }
  return { left, top, w, h, outline, frames }
}
function clampLight(value: number) {
  return Math.max(0.46, Math.min(1.16, value))
}

// Two clipped planes, joined at the same moving line. Rotating a mesh of
// narrow panels through 180 degrees would leave holes between keyframes.
function peel(
  camera: HTMLElement,
  uri: string,
  tr: PptxSlideTransition,
  width: number,
  height: number,
  animate: (el: Element, frames: Keyframe[]) => void
) {
  const { nx, ny, edge } = peelFold(tr, height / width)
  const angle = Math.atan2(nx, -ny)
  for (const back of [false, true]) {
    const side = back === nx > 0 ? '100%' : '0%'
    const el = camera.ownerDocument.createElement('div')
    el.style.cssText = 'position:absolute;inset:0;transform-origin:0 0;background-repeat:no-repeat'
    const shadow = back
      ? 'linear-gradient(' + angle + 'rad,rgba(0,0,0,.42) 50%,transparent 54%),'
      : ''
    el.style.backgroundImage = shadow + 'url("' + uri + '")'
    el.style.backgroundSize = back ? '200% 200%, 100% 100%' : '100% 100%'
    const frames = Array.from({ length: 25 }, (_, i): Keyframe => {
      const d = edge(i / 24) * width
      const a = d / nx,
        b = (d - ny * height) / nx
      const clipPath = 'polygon(' + side + ' 0,' + a + 'px 0,' + b + 'px 100%,' + side + ' 100%)'
      if (!back) return { clipPath }
      const reflect = [
        1 - 2 * nx * nx,
        -2 * nx * ny,
        -2 * nx * ny,
        1 - 2 * ny * ny,
        2 * d * nx,
        2 * d * ny
      ]
      return {
        clipPath,
        transform: 'matrix(' + reflect.join(',') + ')',
        backgroundPosition: (a + b) / 2 - width + 'px -' + height / 2 + 'px,0px 0px'
      }
    })
    camera.append(el)
    animate(el, frames)
  }
}

function backdrop(effect: PptxSlideTransition['effect']): Keyframe[] {
  if (effect === 'doors' || effect === 'window') {
    const doors = effect === 'doors'
    return Array.from({ length: 13 }, (_, i) => {
      const t = i / 12
      const scale = 0.52 + 0.48 * Math.min(1, t / 0.725) ** 3.5
      return { transform: 'scale(' + scale + ')', opacity: doors ? 1 : t * t * (3 - 2 * t) }
    })
  }
  const opacity = effect === 'drape' ? 0 : 1
  return [{ opacity }, { opacity }]
}

export async function playSurface(
  incoming: HTMLElement,
  outgoing: HTMLElement,
  tr: PptxSlideTransition,
  clock: Animation,
  alive: () => boolean,
  activate: (base: Keyframe[]) => void,
  animate: (el: Element, frames: Keyframe[]) => void
) {
  const doc = incoming.ownerDocument,
    view = doc.defaultView
  if (!view || !alive()) return
  const slide = outgoing.matches('.slide')
    ? outgoing
    : outgoing.querySelector<HTMLElement>(':scope > .slide')
  const width = slide?.offsetWidth ?? 0,
    height = slide?.offsetHeight ?? 0
  if (!width || !height) return
  const drop = tr.effect === 'drape'
  const image = texture(drop ? incoming : outgoing, width, height)
  if (!image) return
  const cloud =
    tr.effect === 'vortex' ||
    tr.effect === 'honeycomb' ||
    tr.effect === 'glitter' ||
    (tr.effect === 'shred' && tr.pattern === 'rectangle')
  const twoSided =
    tr.effect === 'checker' || tr.effect === 'blinds' || (tr.effect === 'pageCurl' && tr.doublePage)
  const dual =
    twoSided || cloud || tr.effect === 'shred' || tr.effect === 'comb' || tr.effect === 'warp'
  const images = [image]
  const overlay = doc.createElement('div')
  let mounted = false
  const prestige = tr.effect === 'prestige'
  let hidingPaper = false
  let stop: (() => void) | undefined
  const cleanup = () => {
    stop?.()
    if (hidingPaper) {
      slide?.removeAttribute('data-pptx-folding')
      hidingPaper = false
    }
    overlay.remove()
    for (const item of images) item.release()
  }
  try {
    if (dual) {
      const next = texture(incoming, width, height)
      if (!next) return
      images.push(next)
    }
    const probes = await Promise.all(
      images.map(async (item) => {
        const probe = new view.Image(width, height)
        probe.src = item.uri
        await probe.decode()
        return probe
      })
    )
    if (!alive() || !incoming.parentElement) return
    overlay.setAttribute('aria-hidden', 'true')
    overlay.dataset.pptxSurface = tr.effect
    overlay.style.cssText =
      'position:absolute;left:0;top:0;pointer-events:none;overflow:hidden;z-index:3;'
    overlay.style.width = width + 'px'
    overlay.style.height = height + 'px'
    if (dual) overlay.style.backgroundColor = 'black'
    const camera = doc.createElement('div')
    camera.style.cssText = 'position:absolute;inset:0;transform-style:preserve-3d;'
    camera.style.perspective = Math.round(width * (tr.effect === 'origami' ? 2.5 : 1.8)) + 'px'
    overlay.append(camera)
    if (tr.effect === 'peelOff') {
      incoming.parentElement.append(overlay)
      peel(camera, image.uri, tr, width, height, animate)
    } else if (cloud || tr.effect === 'dissolve' || tr.effect === 'randomBar') {
      incoming.parentElement.append(overlay)
      stop = particleFields(camera, probes, tr, width, height, clock, animate, alive)
      if (!stop) return
    } else {
      const pieces: { element: HTMLElement; frames: Keyframe[] }[] = []
      for (const [index, item] of images.entries()) {
        const entering = drop || index === 1
        const scene = buildSurface(tr, height / width, entering)
        for (const face of scene.faces) {
          const tile = makeFace(scene, face, width, height, entering)
          if (!tile) continue
          const el = doc.createElement('div'),
            style = el.style
          style.cssText =
            'position:absolute;pointer-events:none;transform-origin:0 0;background-repeat:no-repeat;'
          style.left = tile.left + 'px'
          style.top = tile.top + 'px'
          style.width = tile.w + 'px'
          style.height = tile.h + 'px'
          // Keep the filtered prism faces clipped to their own strips.
          // A rectangular clip costs less than a polygon on mobile WebKit.
          if (tr.effect === 'blinds') style.clipPath = 'inset(0)'
          else if (tr.effect !== 'shred' && tr.effect !== 'checker')
            style.clipPath = 'polygon(' + tile.outline + ')'
          if (twoSided) style.backfaceVisibility = 'hidden'
          style.backgroundImage = 'url("' + item.uri + '")'
          style.backgroundSize = width + 'px ' + height + 'px'
          style.backgroundPosition = -tile.left + 'px ' + -tile.top + 'px'
          camera.append(el)
          pieces.push({ element: el, frames: tile.frames })
        }
      }
      if (!alive() || !pieces.length) return
      incoming.parentElement.append(overlay)
      // Neither the gap between the opening panels nor floating content
      // has an opaque back plane. Do not leave a static copy underneath it.
      if (slide && (prestige || tr.effect === 'window' || tr.effect === 'doors')) {
        slide.setAttribute('data-pptx-folding', '')
        hidingPaper = true
      }
      if (tr.effect === 'ripple') {
        // A continuous wavefront avoids fading triangular patches one by one.
        const [u, v] = waveOrigin(tr.variant)
        const x = u * width,
          y = v * height
        const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
        const masks = Array.from({ length: 13 }, (_, k) => {
          const dist = radius * (k / 12) ** 1.35 * 1.02
          const path = Array.from({ length: 49 }, (_, i) => {
            const angle = (Math.PI * i) / 24
            return (
              Math.round(x + dist * Math.cos(angle)) +
              'px ' +
              Math.round(y + dist * Math.sin(angle)) +
              'px'
            )
          })
          return {
            clipPath: 'polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,' + path.join(',') + ')'
          }
        })
        animate(overlay, masks)
      }
      if (
        tr.effect === 'shred' &&
        view.matchMedia?.('(pointer: coarse)').matches &&
        view.CSS?.supports?.('-webkit-touch-callout', 'none')
      ) {
        // Promoting both sheets to separate 3D layers in one WebKit paint
        // stalls the next frame. The flat strips already form the first
        // slide. Keep the arriving sheet out of layout until its tracks start.
        const half = pieces.length / 2
        const batch = Math.ceil(half / 4)
        for (let i = half; i < pieces.length; i++) pieces[i].element.hidden = true
        let at = 0,
          frame = 0
        const start = () => {
          if (!alive()) return
          // Followers inherit the slide clock, even when attached later.
          // Finish the visible sheet early and catch up on pauses or seeks.
          const t = Number(clock.currentTime) / tr.duration
          const due =
            clock.playState !== 'running' || t >= 0.5 ? pieces.length : t >= 0.04 ? half : 0
          const end = Math.min(pieces.length, Math.max(due, at + batch))
          while (at < end) {
            const { element, frames } = pieces[at++]
            element.hidden = false
            animate(element, frames)
          }
          if (at < pieces.length) frame = view.requestAnimationFrame(start)
        }
        start()
        stop = () => view.cancelAnimationFrame(frame)
      } else {
        for (const { element, frames } of pieces) animate(element, frames)
      }
    }
    // Prestige bends the sheet in stage coordinates. The original camera
    // tracks keep running behind it, including the incoming zoom.
    if (!prestige) activate(backdrop(tr.effect))
    mounted = true
    return cleanup
  } finally {
    if (!mounted) cleanup()
  }
}
