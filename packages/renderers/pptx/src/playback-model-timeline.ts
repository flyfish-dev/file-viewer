import { Euler, MathUtils, Quaternion, Vector3, WebGLRenderer, type Texture } from 'three'
import type { ModelInstance, Pose } from './playback-model'
import type { ModelTrack } from './playback-types'

// Keep authored samples, including overshoot and rotations beyond one turn.
// Quaternion interpolation between endpoints would lose a complete revolution.
export function sampleModelTrack(track: ModelTrack, progress: number) {
  const points = track.values
  let lo = 0,
    hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (points[mid].offset <= progress) lo = mid + 1
    else hi = mid
  }
  const a = points[Math.max(lo - 1, 0)],
    b = points[lo]
  if (!lo || !b || track.discrete) return a.value
  return MathUtils.lerp(a.value, b.value, (progress - a.offset) / (b.offset - a.offset))
}

interface Channel {
  track: ModelTrack
  clock: Animation
  progress?: number
}
interface Actor {
  element: HTMLElement
  pose: Pose
  release: () => void
  visibility: MutationObserver
  channels: Map<ModelTrack['property'], Channel>
  draw?: (renderer: WebGLRenderer) => void
  canvas?: HTMLCanvasElement
  clip?: ModelInstance['clip']
  dirty: boolean
}

function atRest(channel: Channel) {
  const { track, progress } = channel
  if (progress == null) return true
  const value = sampleModelTrack(track, progress)
  if (track.property.includes('.rotation.')) return value % 360 === 0
  return value === (track.property.includes('.scale.') ? 1 : 0)
}

function modelBuffer(element: HTMLElement, width = element.offsetWidth, height = element.offsetHeight) {
  const view = element.ownerDocument.defaultView!
  if (!width || !height) throw Error('The model is not visible.')
  // Reserve half a shape on either side for turns and vertical jumps. The
  // surface is inside the shape, so normal stacking, fades and paths apply.
  const resolution = Math.min(view.devicePixelRatio || 1, 512 / Math.max(width, height))
  const canvas = element.ownerDocument.createElement('canvas')
  canvas.width = Math.max(1, Math.round(2 * width * resolution))
  canvas.height = Math.max(1, Math.round(2 * height * resolution))
  return canvas
}

function drawing(actor: Actor, instance: ModelInstance) {
  const { element, pose, channels } = actor
  const { scene, camera, rotated, pivot, model } = instance
  const width = element.offsetWidth,
    height = element.offsetHeight
  const canvas = modelBuffer(element, width, height)
  canvas.style.cssText =
    'position:absolute;left:-50%;top:-50%;width:200%;height:200%;pointer-events:none'
  canvas.setAttribute('aria-hidden', 'true')
  const context = canvas.getContext('2d')
  if (!context) throw Error('Missing model compositing context.')
  context.globalCompositeOperation = 'copy'
  actor.canvas = canvas
  model.scale.setScalar(pose.unit)
  pivot.position.fromArray(pose.pre)
  camera.position.fromArray(pose.camera)
  camera.up.fromArray(pose.up).normalize()
  const target = new Vector3(...pose.target)
  camera.lookAt(target)
  const distance = camera.position.distanceTo(target)
  camera.near = distance / 10000
  camera.far = distance * 1000
  camera.fov = pose.fov
  const full = pose.viewport
  camera.setViewOffset(full, full, full / 2 - width, full / 2 - height, width * 2, height * 2)
  const unit = (2 * distance * Math.tan(MathUtils.degToRad(camera.fov * 0.5))) / full
  const initial = new Quaternion().setFromEuler(
    new Euler(...(pose.rotation.map(MathUtils.degToRad) as [number, number, number]), 'ZYX')
  )
  const angles = new Euler(0, 0, 0, 'ZYX'),
    turn = new Quaternion()
  const value = (key: ModelTrack['property'], fallback = 0) => {
    const channel = channels.get(key)
    return channel?.progress == null ? fallback : sampleModelTrack(channel.track, channel.progress)
  }
  const rotation = (space: 'object' | 'view') =>
    turn.setFromEuler(
      angles.set(
        MathUtils.degToRad(value(`3d.${space}.rotation.x`)),
        MathUtils.degToRad(value(`3d.${space}.rotation.y`)),
        MathUtils.degToRad(value(`3d.${space}.rotation.z`)),
        'ZYX'
      )
    )
  const shift = new Vector3()
  return (renderer: WebGLRenderer) => {
    const clip = channels.get('3d.clip')
    if (clip?.progress != null) instance.clip?.sample(value('3d.clip'))
    rotated.quaternion.copy(initial).multiply(rotation('object')).premultiply(rotation('view'))
    rotated.scale.fromArray(pose.scale)
    for (const axis of ['x', 'y', 'z'] as const) {
      rotated.scale[axis] *= value(`3d.object.scale.${axis}`, 1) * value(`3d.view.scale.${axis}`, 1)
      shift[axis] =
        (value(`3d.object.translation.${axis}`) + value(`3d.view.translation.${axis}`)) *
        unit *
        (axis === 'x' ? width : height)
    }
    rotated.position.fromArray(pose.post).add(shift.applyQuaternion(camera.quaternion))
    const w = canvas.width,
      h = canvas.height
    const buffer = renderer.domElement
    if (buffer.width < w || buffer.height < h)
      renderer.setSize(Math.max(buffer.width, w), Math.max(buffer.height, h), false)
    renderer.setViewport(0, 0, w, h)
    renderer.render(scene, camera)
    context.drawImage(buffer, 0, buffer.height - h, w, h, 0, 0, w, h)
    if (!canvas.parentElement) {
      element.append(canvas)
      element.setAttribute('data-pptx-model-active', '')
    }
  }
}

// One offscreen WebGL context for a presentation, even for simultaneous
// objects. A per-shape copy preserves the document's native z-order.
export class ModelTimelines {
  private readonly actors = new Map<Element, Actor>()
  private renderer?: WebGLRenderer
  private view?: Window
  private frame = 0

  get size() {
    return this.actors.size
  }
  owns(actor: Actor) {
    return this.actors.get(actor.element) === actor
  }

  private context(element: HTMLElement) {
    if (!this.renderer) {
      // Avoid allocating the default buffer and resizing it on the first
      // draw. Later actors still share and grow this one WebGL surface.
      const canvas = modelBuffer(element)
      this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
      canvas.addEventListener('webglcontextlost', this.dispose)
    }
    return this.renderer
  }

  prime(actor: Actor, texture: Texture) {
    if (!this.owns(actor) || actor.draw) return
    try {
      this.context(actor.element).initTexture(texture)
    } catch {
      // The first draw still owns the fallback to the saved picture.
    }
  }

  add(element: HTMLElement, pose: Pose, release: () => void): Actor {
    const view = element.ownerDocument.defaultView!
    // A fade and the model channels can finish in either order. Office
    // often holds the final non-identity pose even after hiding the shape.
    // Observe only that shape, including while its GLB is still decoding.
    const visibility = new view.MutationObserver(() => {
      if (element.hasAttribute('data-pptx-playback-hidden')) this.remove(actor)
    })
    const actor: Actor = { element, pose, release, visibility, channels: new Map(), dirty: true }
    visibility.observe(element, { attributeFilter: ['data-pptx-playback-hidden'] })
    this.actors.set(element, actor)
    this.view = view
    return actor
  }

  bind(element: Element, track: ModelTrack, clock: Animation) {
    const actor = this.actors.get(element)
    if (!actor) return false
    const old = actor.channels.get(track.property)
    old?.clock.removeEventListener('cancel', this.schedule)
    actor.channels.set(track.property, { track, clock })
    actor.dirty = true
    clock.addEventListener('cancel', this.schedule, { once: true })
    this.schedule()
    return true
  }

  mount(actor: Actor, instance: ModelInstance) {
    actor.clip = instance.clip
    actor.draw = drawing(actor, instance)
    actor.dirty = true
    this.schedule()
  }

  remove(actor: Actor) {
    if (!this.owns(actor)) return
    this.actors.delete(actor.element)
    actor.visibility.disconnect()
    for (const { clock } of actor.channels.values())
      clock.removeEventListener('cancel', this.schedule)
    actor.canvas?.remove()
    actor.clip?.dispose()
    actor.element.removeAttribute('data-pptx-model-active')
    actor.release()
  }

  private readonly schedule = () => {
    if (!this.frame && this.view && this.size)
      this.frame = this.view.requestAnimationFrame(this.update)
  }

  private readonly update = () => {
    this.frame = 0
    for (const actor of this.actors.values()) {
      let moving = false
      for (const [key, channel] of actor.channels) {
        const clock = channel.clock
        const progress = clock.effect?.getComputedTiming().progress
        if (clock.playState === 'idle' || (clock.playState === 'finished' && progress == null)) {
          clock.removeEventListener('cancel', this.schedule)
          actor.channels.delete(key)
          actor.dirty = true
          continue
        }
        moving ||= clock.playState !== 'finished'
        if (progress != null && progress !== channel.progress) {
          actor.dirty = true
          channel.progress = progress
        }
      }
      // A completed revolution or jump ends on the authored poster. Release
      // its canvas and decoded-asset lease even when PowerPoint uses hold.
      if (
        !moving &&
        (actor.element.hasAttribute('data-pptx-playback-hidden') ||
          [...actor.channels.values()].every(atRest))
      ) {
        this.remove(actor)
        continue
      }
      if (actor.draw && actor.dirty) {
        try {
          actor.draw(this.context(actor.element))
          actor.dirty = false
        } catch {
          this.remove(actor)
          continue
        }
      }
      if (moving && actor.draw) this.schedule()
    }
  }

  readonly dispose = () => {
    this.view?.cancelAnimationFrame(this.frame)
    this.frame = 0
    for (const actor of this.actors.values()) this.remove(actor)
    this.renderer?.domElement.removeEventListener('webglcontextlost', this.dispose)
    this.renderer?.dispose()
    this.renderer?.forceContextLoss()
    this.renderer = undefined
  }
}
