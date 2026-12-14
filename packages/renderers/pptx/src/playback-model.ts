import {
  AmbientLight,
  Color,
  DirectionalLight,
  Euler,
  Group,
  LoadingManager,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D
} from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { ModelTimelines } from './playback-model-timeline'
import { ModelImages } from './playback-model-textures'
import type { ModelBackdrop } from './playback-model-backdrop'
import type { ModelServices } from './playback-model-services'
import {
  modelCanvas,
  modelSize,
  modelProgress,
  project,
  pose,
  type Triple,
  type Pose,
  type ModelProjection
} from './playback-model-view'
import { ModelThread, registerModelWorker } from './playback-model-thread'
import type { ModelPair, ModelTrack } from './playback-types'
export type { Pose }

function disposal(root: Object3D, images: ModelImages) {
  const textures = new Set<Texture>(),
    materials = new Set<Material>()
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    object.geometry.dispose()
    for (const material of Array.isArray(object.material) ? object.material : [object.material])
      materials.add(material)
  })
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value)
    material.dispose()
  }
  for (const texture of textures) {
    texture.dispose()
    const image = texture.source?.data
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap && !images.owns(image))
      image.close()
  }
}

// The legacy glTF texture packs sRGB specular reflectance and linear gloss
// in RGBA. Reuse the standard roughness sampler (including its UV transform)
// so a 4K texture never has to be unpacked into two CPU-side copies.
class SpecularGlossMaterial extends MeshStandardMaterial {
  readonly specularFactor = new Color(1, 1, 1)

  constructor(params?: ConstructorParameters<typeof MeshStandardMaterial>[0]) {
    super()
    this.setValues(params)
  }

  override copy(source: this) {
    super.copy(source)
    this.specularFactor.copy(source.specularFactor)
    return this
  }

  override onBeforeCompile(shader: Parameters<MeshStandardMaterial['onBeforeCompile']>[0]) {
    shader.uniforms.specularFactor = { value: this.specularFactor }
    shader.fragmentShader =
      'uniform vec3 specularFactor;\n' +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
        vec3 reflectance = specularFactor;
        float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          vec4 specGloss = texture2D(roughnessMap, vRoughnessMapUv);
          reflectance *= specGloss.rgb;
          roughnessFactor = 1.0 - (1.0 - roughness) * specGloss.a;
        #endif`
        )
        .replace(
          '#include <lights_physical_fragment>',
          `
        #include <lights_physical_fragment>
        material.specularColor = reflectance;
        material.specularColorBlended = reflectance;
        material.diffuseContribution *= 1.0 - max(max(reflectance.r, reflectance.g), reflectance.b);
        // Approximate the studio reflection with a hemispherical lobe.
        // No external environment map or per-scene PMREM render is needed.
        vec3 eye = normalize(vViewPosition);
        vec3 reflected = reflect(-eye, normal);
        float grazing = pow(1.0 - clamp(dot(eye, normal), 0.0, 1.0), 5.0);
        vec3 fresnel = mix(reflectance, vec3(1.0), grazing * (1.0 - material.roughness));
        totalEmissiveRadiance += fresnel * ambientLightColor * (5.0 + 4.0 * reflected.y);`
        )
  }
}

// For a single ordinary BIN chunk the loader only needs individual views.
// Passing the whole container to GLTFLoader would first copy the entire
// BIN, including the large image payloads that ModelImages reads in place.
// Keep nonstandard containers and extension-defined views on its own path.
export function modelBufferViews(
  data: ArrayBuffer,
  start: number,
  json: {
    buffers?: { uri?: string; byteLength: number; type?: string }[]
    bufferViews?: {
      buffer: number
      byteLength: number
      byteOffset?: number
      extensions?: unknown
    }[]
  }
) {
  const buffer = json.buffers?.[0],
    views = json.bufferViews
  if (
    !buffer ||
    json.buffers?.length !== 1 ||
    buffer.uri != null ||
    buffer.type ||
    !Number.isSafeInteger(start) ||
    start < 20 ||
    start + 8 > data.byteLength ||
    !Array.isArray(views) ||
    !views.length
  )
    return
  const header = new DataView(data)
  const size = header.getUint32(start, true)
  if (
    header.getUint32(8, true) !== data.byteLength ||
    header.getUint32(start + 4, true) !== 0x004e4942 ||
    start + 8 + size !== data.byteLength ||
    !Number.isSafeInteger(buffer.byteLength) ||
    size < buffer.byteLength ||
    size - buffer.byteLength > 3
  )
    return
  for (const view of views) {
    if (view?.buffer !== 0 || view.extensions) return
    const offset = view.byteOffset ?? 0
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(view.byteLength) ||
      view.byteLength < 1 ||
      offset + view.byteLength > buffer.byteLength
    ) {
      throw Error('Model view exceeds the embedded buffer.')
    }
  }
  return (index: number) => {
    const view = views[index]
    const offset = start + 8 + (view.byteOffset ?? 0)
    return Promise.resolve(data.slice(offset, offset + view.byteLength))
  }
}

// A GLB may contain external dependencies even when its main buffer is embedded.
// Validate the resource declarations before instantiating a loader. GLTFLoader
// creates its own blob URLs for images packed in bufferViews.
async function decode(data: ArrayBuffer, images: ModelImages) {
  if (data.byteLength < 20) return
  const header = new DataView(data)
  if (
    header.getUint32(0, true) !== 0x46546c67 ||
    header.getUint32(4, true) !== 2 ||
    header.getUint32(16, true) !== 0x4e4f534a
  )
    return
  const length = header.getUint32(12, true)
  if (length > data.byteLength - 20 || length > 16 * 1024 * 1024) return
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length)))
  const safeData =
    /^data:(?:image\/(?:png|jpeg|webp|avif)|application\/(?:octet-stream|gltf-buffer));base64,/i
  if (
    [...(json.buffers || []), ...(json.images || [])].some(
      (r) => r.uri != null && !safeData.test(r.uri)
    )
  )
    return
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (url.startsWith('blob:') || safeData.test(url)) return url
    throw Error('A model resource is not embedded in this presentation.')
  })
  const loader = new GLTFLoader(manager)
  const views = modelBufferViews(data, length + 20, json)
  // Older Office models store diffuse color and gloss in this glTF extension.
  const legacy = new Set<number>()
  loader.register((parser) => ({
    name: 'KHR_materials_pbrSpecularGlossiness',
    loadBufferView: views,
    loadTexture(index) {
      return images.load(parser, index, data, length + 20)
    },
    beforeRoot() {
      for (const [index, material] of (parser.json.materials ?? []).entries()) {
        const old = material.extensions?.KHR_materials_pbrSpecularGlossiness
        // Office may serialize an empty metallic-roughness placeholder
        // alongside the actual diffuse texture. Respect an authored fallback.
        const fallback = material.pbrMetallicRoughness
        if (old && (!fallback || Object.keys(fallback).length === 0)) {
          legacy.add(index)
          material.pbrMetallicRoughness = {
            baseColorFactor: old.diffuseFactor,
            baseColorTexture: old.diffuseTexture,
            metallicFactor: 0,
            roughnessFactor: MathUtils.clamp(1 - (old.glossinessFactor ?? 1), 0, 1)
          }
        }
      }
      return null
    },
    getMaterialType(index) {
      return legacy.has(index) ? SpecularGlossMaterial : null
    },
    extendMaterialParams(index, params) {
      if (!legacy.has(index)) return null
      const spec = parser.json.materials[index].extensions.KHR_materials_pbrSpecularGlossiness
      const factor = spec.specularFactor
      if (Array.isArray(factor) && factor.length === 3 && factor.every(Number.isFinite)) {
        params.specularFactor = new Color().fromArray(factor)
      }
      const texture = spec.specularGlossinessTexture
      return texture ? parser.assignTexture(params, 'roughnessMap', texture, SRGBColorSpace) : null
    }
  }))
  // GLTFLoader also accepts a parsed document. Reuse the manifest checked
  // above when we supply every BIN view; retain the loader's container path
  // for extensions and nonstandard chunks.
  return loader.parseAsync(views ? json : data, '')
}

const lerp = MathUtils.lerp
const orientation = (angles: Triple) =>
  new Quaternion().setFromEuler(new Euler(...(angles.map(MathUtils.degToRad) as Triple), 'ZYX'))

type ModelEntry = { ready: Promise<GLTF | undefined>; users: number; images: ModelImages }
type Draw = (renderer: WebGLRenderer, progress: number) => void

type ModelClip = ReturnType<typeof import('./playback-model-clip').createModelClip>

function instance(asset: GLTF, pose: Pose, clip?: ModelClip) {
  const scene = new Scene(),
    rotated = new Group(),
    pivot = new Group()
  const model = clip?.model ?? asset.scene.clone(true)
  scene.add(rotated)
  rotated.add(pivot)
  pivot.add(model)
  const camera = new PerspectiveCamera()
  const lamps = pose.lamps?.slice(0, 5).map(({ color, position, intensity }) => {
    const light = position ? new PointLight() : new AmbientLight()
    light.color.fromArray(color)
    light.intensity = intensity
    if (position) light.position.fromArray(position)
    scene.add(light)
    return light
  })
  if (!lamps?.length) {
    const light = new DirectionalLight(0xffffff, 1.8)
    light.position.set(-0.4, 1, 1.2)
    scene.add(new AmbientLight(0xffffff, 1.05), light)
  }
  return { scene, rotated, pivot, model, camera, lamps, clip }
}

export type ModelInstance = ReturnType<typeof instance>

function createDraw(asset: GLTF, { from, to, start, end, bounds }: ModelProjection): Draw {
  const { scene, rotated, pivot, model, camera, lamps } = instance(asset, from)
  const q0 = orientation(from.rotation),
    q1 = orientation(to.rotation),
    look = new Vector3()
  const coordinate = (out: Vector3, a: Triple, b: Triple, t: number) =>
    out.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t))

  // The overlay can be fitted or rotated while the model loads. Normalize
  // both rectangles against the slide measured in the very same DOM read.
  return (renderer, t) => {
    const sx = renderer.domElement.width / bounds.width
    const sy = renderer.domElement.height / bounds.height
    const x = lerp(start.x, end.x, t) * sx
    const y = lerp(start.y, end.y, t) * sy
    const width = lerp(start.width, end.width, t) * sx
    const height = lerp(start.height, end.height, t) * sy
    // Clip the projection, not its scale, even for extreme off-slide zooms.
    const x0 = Math.max(0, Math.floor(x)),
      y0 = Math.max(0, Math.floor(y)),
      x1 = Math.min(renderer.domElement.width, Math.ceil(x + width)),
      y1 = Math.min(renderer.domElement.height, Math.ceil(y + height))
    if (!(x1 > x0 && y1 > y0 && width > 0 && height > 0)) return
    model.scale.setScalar(lerp(from.unit, to.unit, t))
    coordinate(pivot.position, from.pre, to.pre, t)
    coordinate(rotated.position, from.post, to.post, t)
    coordinate(rotated.scale, from.scale, to.scale, t)
    rotated.quaternion.slerpQuaternions(q0, q1, t)
    if (lamps && from.lamps && to.lamps) {
      for (let i = 0; i < lamps.length; i++) {
        const a = from.lamps[i],
          b = to.lamps[i],
          light = lamps[i]
        if (!b || !!a.position !== !!b.position) continue
        light.intensity = lerp(a.intensity, b.intensity, t)
        light.color.setRGB(
          lerp(a.color[0], b.color[0], t),
          lerp(a.color[1], b.color[1], t),
          lerp(a.color[2], b.color[2], t)
        )
        if (a.position && b.position) coordinate(light.position, a.position, b.position, t)
      }
    }
    coordinate(camera.position, from.camera, to.camera, t)
    coordinate(camera.up, from.up, to.up, t).normalize()
    coordinate(look, from.target, to.target, t)
    camera.lookAt(look)
    const distance = Math.max(0.001, camera.position.distanceTo(look))
    camera.near = distance / 10000
    camera.far = distance * 1000
    camera.fov = lerp(from.fov, to.fov, t)
    camera.setViewOffset(
      1,
      1,
      (x0 - x) / width,
      (y + height - y1) / height,
      (x1 - x0) / width,
      (y1 - y0) / height
    )
    renderer.setViewport(x0, y0, x1 - x0, y1 - y0)
    renderer.clearDepth()
    renderer.render(scene, camera)
  }
}

function rendererFor(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.autoClear = false
  renderer.setClearColor(0, 0)
  return renderer
}

// Only the isolated engine can start a second renderer. The UI loader
// and arbitrary host bundles may import page-specific code.
const script =
  typeof document === 'undefined'
    ? undefined
    : (document.currentScript as HTMLScriptElement | null)?.src

// A dedicated Worker owns its canvas, decoder and GPU context. No DOM nodes,
// URLs from the document, or copies of the Three runtime cross this boundary.
registerModelWorker(async ({ canvas, data, initial }, fail) => {
  const renderer = rendererFor(canvas)
  canvas.addEventListener('webglcontextlost', fail)
  const asset = await decode(data, new ModelImages(new Map()))
  if (!asset) throw Error('No embedded model')
  if (initial) {
    // A single offscreen pixel primes the actual materials, geometry and
    // shader combination. Nothing is attached until a live frame arrives.
    const box = { x: 0, y: 0, width: 1, height: 1 }
    const bounds = { width: canvas.width, height: canvas.height }
    createDraw(asset, { from: initial, to: initial, start: box, end: box, bounds })(renderer, 0)
  }
  let draw: Draw | undefined
  return ({ projection, size, progress }) => {
    if (size && (canvas.width !== size.width || canvas.height !== size.height))
      renderer.setSize(size.width, size.height, false)
    if (projection) draw = createDraw(asset, projection)
    if (!draw) throw Error('Missing model projection')
    renderer.clear()
    draw(renderer, progress)
  }
})

class ModelStage {
  private readonly view: Window
  private readonly renderer: WebGLRenderer
  private readonly draws = new Map<ModelPair, Draw>()
  private ordered: Draw[] = []
  private last = -1
  private frame = 0
  private closed = false
  private expire = 0
  private clock?: Animation
  private duration = 0

  constructor(
    private readonly stage: HTMLElement,
    private readonly backdrop: ModelBackdrop,
    private readonly released: (stage: ModelStage) => void
  ) {
    const doc = stage.ownerDocument
    this.view = doc.defaultView!
    // Allocate the drawing buffer at its final size. Resizing WebGL's
    // default canvas immediately after creation forces another allocation.
    const canvas = modelCanvas(stage)
    this.renderer = rendererFor(canvas)
    canvas.addEventListener('webglcontextlost', this.dispose)
    // A transition can end before the last texture finishes decoding.
    this.expire = this.view.setTimeout(this.dispose, 5000)
  }

  accepts(stage: HTMLElement, clock: Animation) {
    return !this.closed && this.stage === stage && (!this.clock || this.clock === clock)
  }

  prime(asset: GLTF, initial: Pose, images: ModelImages, active: () => boolean) {
    const { scene, camera } = instance(asset, initial)
    // Upload only the decoder's bounded atlases, one per idle frame.
    // Sharing the real materials avoids a second upload on the first turn.
    const pending = new Set<Texture>()
    for (const material of this.renderer.compile(scene, camera)) {
      for (const value of Object.values(material))
        if (value instanceof Texture && images.owns(value.image)) pending.add(value)
      if (pending.size >= 4) break
    }
    const textures = Array.from(pending).slice(0, 4)
    const primeNext = () => {
      this.frame = 0
      const texture = textures.shift()
      if (!texture || this.closed || this.clock || !active()) return
      try {
        this.renderer.initTexture(texture)
        if (textures.length) this.frame = this.view.requestAnimationFrame(primeNext)
      } catch {
        this.dispose()
      }
    }
    if (textures.length) this.frame = this.view.requestAnimationFrame(primeNext)
  }

  add(pair: ModelPair, draw: Draw, clock: Animation, duration: number) {
    if (!this.clock) {
      if (this.frame) this.view.cancelAnimationFrame(this.frame)
      this.frame = 0
      const { width: w, height: h } = modelSize(this.stage)
      const canvas = this.renderer.domElement
      if (canvas.width !== w || canvas.height !== h) this.renderer.setSize(w, h, false)
      this.view.clearTimeout(this.expire)
      this.clock = clock
      this.duration = duration
      if (this.view.innerWidth <= 640 && this.view.matchMedia?.('(pointer: coarse)').matches) {
        void this.backdrop.paint(pair.source, pair.target).catch(() => {
          if (this.clock === clock) this.backdrop.restore()
        })
      }
    }
    this.draws.set(pair, draw)
    this.last = -1
    if (!this.frame) {
      // A model may finish decoding while WebKit is still compositing the
      // poster. Submit the first draw before that frame callback, coalescing
      // actors that resolved together. Only the clock that owns the surface
      // may start its animation loop.
      void Promise.resolve().then(() => {
        if (!this.frame && this.clock === clock && clock.playState !== 'idle') this.update()
      })
    }
  }

  remove(pair: ModelPair) {
    if (!this.draws.delete(pair)) return
    pair.source.removeAttribute('data-pptx-model-playing')
    pair.target.removeAttribute('data-pptx-model-playing')
    this.last = -1
    if (this.draws.size || this.closed) return
    // Drop all slide references and stop drawing immediately. Adjacent turns
    // can reuse compiled programs and uploaded textures until the idle timeout.
    this.view.cancelAnimationFrame(this.frame)
    this.frame = 0
    this.clock = undefined
    this.ordered = []
    this.renderer.domElement.remove()
    this.backdrop.restore()
    this.expire = this.view.setTimeout(this.dispose, 5000)
  }

  private readonly update = () => {
    if (this.closed || !this.clock) return
    // Sample the same eased position as the poster and vector contours.
    const t = modelProgress(this.clock, this.duration)
    try {
      if (this.last !== t) {
        const dirty = this.last < 0
        this.last = t
        // Network-free GLB decodes can still finish out of order. Composite
        // in the target slide's paint order, regardless of decode speed.
        if (dirty)
          this.ordered = [...this.draws]
            .sort(([a], [b]) => (a.target.compareDocumentPosition(b.target) & 4 ? -1 : 1))
            .map(([, draw]) => draw)
        this.renderer.clear()
        for (const draw of this.ordered) draw(this.renderer, t)
        if (dirty) {
          const canvas = this.renderer.domElement
          if (!canvas.parentElement) this.stage.append(canvas)
          for (const pair of this.draws.keys()) {
            pair.source.setAttribute('data-pptx-model-playing', '')
            pair.target.setAttribute('data-pptx-model-playing', '')
          }
        }
      }
      this.frame = this.view.requestAnimationFrame(this.update)
    } catch {
      this.dispose()
    }
  }

  readonly dispose = () => {
    if (this.closed) return
    this.closed = true
    this.released(this)
    this.backdrop.restore()
    this.view.clearTimeout(this.expire)
    this.clock = undefined
    this.ordered = []
    this.view.cancelAnimationFrame(this.frame)
    for (const pair of this.draws.keys()) this.remove(pair)
    const canvas = this.renderer.domElement
    canvas.removeEventListener('webglcontextlost', this.dispose)
    canvas.remove()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}

/** Decoded meshes own the shared materials and textures until their last
 * instance is gone. Keep a small cache across adjacent transitions. */
export class PptxModelSession {
  private readonly images: ConstructorParameters<typeof ModelImages>[0] = new Map()
  private readonly decoded = new Map<ArrayBuffer, ModelEntry>()
  private readonly playing = new Set<() => void>()
  private readonly timelines = new ModelTimelines()
  private current?: ModelStage
  private loading = 0
  private preparing = false
  private disposed = false

  private thread?: ModelThread
  private threadFailed = false

  constructor(private readonly services: ModelServices) {}

  private useThread(data: ArrayBuffer) {
    return (
      !this.threadFailed &&
      !this.current &&
      !this.timelines.size &&
      !this.decoded.has(data) &&
      data.byteLength <= 32 * 1024 * 1024 &&
      typeof window !== 'undefined' &&
      window.innerWidth <= 640 &&
      window.matchMedia?.('(pointer: coarse)').matches
    )
  }

  private threadFor(data: ArrayBuffer, stage: HTMLElement, source: Element, initial?: Pose) {
    // Multiple model pairs must share a context and retain their paint order.
    if (source.closest('.slide')?.querySelectorAll('[data-pptx-model]').length !== 1) return
    if (this.thread?.data === data && this.thread.stage === stage) return this.thread
    if (this.thread?.playing) return
    this.thread?.dispose()
    try {
      this.thread = ModelThread.open(
        script || import.meta.url,
        data,
        stage,
        this.services.backdrop(),
        initial,
        (failed) => {
          this.thread = undefined
          if (failed) this.threadFailed = true
        }
      )
      return this.thread
    } catch {
      this.threadFailed = true
      return
    }
  }

  private createSurface(stage: HTMLElement) {
    this.current = new ModelStage(stage, this.services.backdrop(), (released) => {
      if (this.current === released) this.current = undefined
    })
    return this.current
  }

  private trim() {
    for (const [buffer, entry] of this.decoded) {
      if (!this.disposed && this.decoded.size <= 2) break
      if (entry.users) continue
      this.decoded.delete(buffer)
      void entry.ready.then(
        (asset) => {
          if (asset) disposal(asset.scene, entry.images)
          entry.images.dispose()
        },
        () => entry.images.dispose()
      )
    }
  }

  dispose() {
    this.disposed = true
    this.thread?.dispose()
    this.timelines.dispose()
    for (const stop of this.playing) stop()
    this.current?.dispose()
    this.current = undefined
    this.trim()
  }

  private acquire(data: ArrayBuffer) {
    let entry = this.decoded.get(data)
    if (!entry) {
      const images = new ModelImages(this.images)
      entry = { ready: decode(data, images), users: 0, images }
    }
    this.decoded.delete(data)
    this.decoded.set(data, entry)
    entry.users++
    const release = () => {
      entry.users--
      this.trim()
    }
    return { ready: entry.ready, images: entry.images, release }
  }

  async prepare(
    data: ArrayBuffer,
    candidate?: () => { source: Element; stage: HTMLElement } | undefined
  ) {
    // Decode only the first model. Warm shaders only for an already mounted
    // pair, never for preview, inline clips or an unconfirmed destination.
    if (this.disposed || this.preparing || this.loading || (this.decoded.has(data) && !candidate))
      return
    if (candidate && this.useThread(data)) {
      const next = candidate()
      if (!next || this.threadFor(data, next.stage, next.source, pose(next.source))) return
    }
    this.preparing = true
    const { ready, release, images } = this.acquire(data)
    try {
      const asset = await ready
      if (
        !asset ||
        !candidate ||
        this.disposed ||
        this.current ||
        this.loading ||
        this.timelines.size
      )
        return
      const pair = candidate()
      const initial = pair && pose(pair.source)
      if (!pair || !initial) return
      const surface = this.createSurface(pair.stage)
      try {
        surface.prime(
          asset,
          initial,
          images,
          () =>
            this.decoded.get(data)?.images === images && !!pair.source.closest('.is-active-slide')
        )
      } catch {
        surface.dispose()
      }
    } finally {
      release()
      this.preparing = false
    }
  }

  async animate(data: ArrayBuffer, element: Element, track: ModelTrack, clock: Animation) {
    if (this.disposed || clock.playState === 'idle') return
    if (this.timelines.bind(element, track, clock)) return
    const initial = pose(element)
    if (!initial || this.timelines.size + this.playing.size + this.loading >= 16) return
    // All simultaneous axes attach to this pending object before decoding
    // finishes. Cancelling playback releases its ref even during a cold load.
    const { ready, release, images } = this.acquire(data)
    const actor = this.timelines.add(element as HTMLElement, initial, release)
    const unsubscribe = images.subscribe((texture) => this.timelines.prime(actor, texture))
    this.timelines.bind(element, track, clock)
    try {
      const asset = await ready
      if (!asset || !this.timelines.owns(actor)) return this.timelines.remove(actor)
      const sequence = initial.clip == null ? undefined : asset.animations[initial.clip]
      let clip: ModelClip
      if (sequence) {
        const { createModelClip } = await this.services.clip()
        if (!this.timelines.owns(actor)) return
        clip = createModelClip(asset.scene, sequence)
      }
      if (!clip && track.property === '3d.clip' && actor.channels.size === 1)
        return this.timelines.remove(actor)
      this.timelines.mount(actor, instance(asset, initial, clip))
    } catch {
      this.timelines.remove(actor)
    } finally {
      unsubscribe()
    }
  }

  async morph(
    data: ArrayBuffer,
    pair: ModelPair,
    clock: Animation,
    duration: number,
    active: () => boolean
  ) {
    if (this.disposed || !active() || this.loading + this.playing.size + this.timelines.size >= 16)
      return
    const from = pose(pair.source),
      to = pose(pair.target)
    if (!from || !to) return
    const projection = project(pair, from, to)
    if (this.useThread(data)) {
      const thread = this.threadFor(data, pair.stage, pair.source)
      if (thread) {
        const stop = await thread.play(pair, projection, clock, duration, active)
        // Retry only a failed startup. A retired pair must stay retired.
        if (stop || !this.threadFailed || this.disposed || !active() || clock.playState === 'idle')
          return stop
      }
    }
    // Only an active pair needs a context. Allow the GPU to initialize
    // alongside the GLB decoder rather than after its last image.
    if (this.current && !this.current.accepts(pair.stage, clock)) this.current.dispose()
    const surface = this.current ?? this.createSurface(pair.stage)
    const { ready, release } = this.acquire(data)
    this.loading++
    let mounted = false
    try {
      const asset = await ready
      if (!asset || this.disposed || !active() || !surface.accepts(pair.stage, clock)) return
      const draw = createDraw(asset, projection)
      surface.add(pair, draw, clock, duration)
      const stop = () => {
        if (!this.playing.delete(stop)) return
        surface.remove(pair)
        release()
      }
      this.playing.add(stop)
      mounted = true
      return stop
    } finally {
      this.loading--
      if (!mounted) release()
    }
  }
}
