import type { ModelPair } from './playback-types'

export type Triple = [number, number, number]
interface Lamp {
  color: Triple
  intensity: number
  position?: Triple
}
export interface Pose {
  clip?: number
  lamps?: Lamp[]
  rotation: Triple
  pre: Triple
  post: Triple
  scale: Triple
  unit: number
  camera: Triple
  target: Triple
  up: Triple
  fov: number
  viewport: number
}

export function pose(element: Element): Pose | undefined {
  const data = element.getAttribute('data-pptx-pose')
  if (!data) return
  const value = JSON.parse(data)
  const triples = ['rotation', 'pre', 'post', 'scale', 'camera', 'target', 'up']
  if (
    !triples.every(
      (k) => Array.isArray(value[k]) && value[k].length === 3 && value[k].every(Number.isFinite)
    ) ||
    ![value.unit, value.fov, value.viewport].every((n) => Number.isFinite(n) && n > 0) ||
    value.fov >= 179 ||
    value.camera.every((n: number, i: number) => n === value.target[i])
  )
    return
  return value
}

// objViewport describes the square camera image, not the tight crop saved
// as a fallback picture. During Morph a rotating object may cross that crop.
// Measure both endpoints once, relative to the slide's lower left (WebGL).
export function modelWindow(
  bounds: DOMRect,
  rect: DOMRect,
  posterWidth: number,
  posterHeight: number,
  viewport: number
) {
  const width = posterWidth ? (rect.width / posterWidth) * viewport : rect.width
  const height = posterHeight ? (rect.height / posterHeight) * viewport : rect.height
  return {
    x: rect.x - bounds.x + (rect.width - width) / 2,
    y: bounds.bottom - rect.bottom + (rect.height - height) / 2,
    width,
    height
  }
}

// Render each object through its own camera into a viewport of the same
// transparent surface. All viewports follow one WAAPI clock, including seeks.
export function project(pair: ModelPair, from: Pose, to: Pose) {
  const left = pair.source as HTMLElement,
    right = pair.target as HTMLElement
  const start = modelWindow(
    pair.bounds,
    pair.from,
    left.offsetWidth,
    left.offsetHeight,
    from.viewport
  )
  const end = modelWindow(pair.bounds, pair.to, right.offsetWidth, right.offsetHeight, to.viewport)
  const { width, height } = pair.bounds
  return { from, to, start, end, bounds: { width, height } }
}

export type ModelProjection = ReturnType<typeof project>

export function modelProgress(clock: Animation, duration: number) {
  return (
    clock.effect?.getComputedTiming().progress ??
    Math.max(0, Math.min(1, Number(clock.currentTime || 0) / duration))
  )
}

export function modelSize(stage: HTMLElement) {
  const { width, height } = stage.getBoundingClientRect()
  if (!width || !height) throw Error('The model surface has no visible area.')
  const resolution = Math.min(
    stage.ownerDocument.defaultView!.devicePixelRatio || 1,
    1536 / Math.max(width, height)
  )
  return {
    width: Math.max(1, Math.round(width * resolution)),
    height: Math.max(1, Math.round(height * resolution))
  }
}

export function modelCanvas(stage: HTMLElement) {
  const canvas = stage.ownerDocument.createElement('canvas')
  Object.assign(canvas, modelSize(stage))
  canvas.setAttribute('aria-hidden', 'true')
  canvas.dataset.pptxModelScene = ''
  canvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3'
  return canvas
}
