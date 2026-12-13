import { LinearMipmapNearestFilter, RepeatWrapping, Texture } from 'three'
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js'

type ImageEntry = {
  bytes: Uint8Array
  texture: Promise<Texture<ImageBitmap>>
  users: number
}

// The GLB chunk and its buffer views are aligned in Office documents.
// Compare the actual bytes, including the tail, before sharing any image.
function equal(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false
  let i = 0
  if (!(a.byteOffset % 4 || b.byteOffset % 4)) {
    const left = new Uint32Array(a.buffer, a.byteOffset, a.length >>> 2)
    const right = new Uint32Array(b.buffer, b.byteOffset, b.length >>> 2)
    for (; i < left.length; i++) if (left[i] !== right[i]) return false
    i *= 4
  }
  for (; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

async function bitmap(bytes: Uint8Array<ArrayBuffer>, width: number, height: number) {
  // The model surface is at most 1536px across and the inline actor 1024px.
  // Oversample small viewports without uploading a full poster-size texture.
  // Never make a phone upload a 2K atlas to a sub-512px object. The
  // backing canvas already includes a half-object gutter on each side.
  const side =
    typeof window === 'undefined' ||
    (window.innerWidth <= 640 && window.matchMedia?.('(pointer: coarse)').matches)
      ? 1024
      : Math.max(1024, Math.min(2048, window.innerWidth * (window.devicePixelRatio || 1)))
  const scale = Math.min(1, side / Math.max(width, height))
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
    ...(scale < 1
      ? {
          resizeWidth: Math.max(1, Math.round(width * scale)),
          resizeHeight: Math.max(1, Math.round(height * scale)),
          resizeQuality: 'low' as const
        }
      : {})
  })
  const texture = new Texture(image)
  texture.flipY = false
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.minFilter = LinearMipmapNearestFilter
  texture.needsUpdate = true
  return texture
}

// A session owns the index. Every parsed GLB holds its own lease, including
// while the decoder is pending. Clones share the Three source but not UV state.
export class ModelImages {
  private readonly leases = new Set<ImageEntry>()
  private readonly shared = new Set<unknown>()
  private readonly textures = new Set<Texture>()
  private readonly listeners = new Set<(texture: Texture) => void>()
  private closed = false

  constructor(private readonly cache: Map<number, ImageEntry>) {}

  owns(image: unknown) {
    return this.shared.has(image)
  }

  // Only active actors subscribe. Resolve the material bindings first so
  // the renderer sees the final colour space when initializing a texture.
  subscribe(listener: (texture: Texture) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  load(parser: GLTFParser, index: number, buffer: ArrayBuffer, start: number) {
    if (this.closed || typeof createImageBitmap !== 'function') return null
    const { textures, samplers, images, bufferViews } = parser.json
    const spec = textures?.[index]
    const image = images?.[spec?.source]
    const sampler = samplers?.[spec?.sampler]
    const view = bufferViews?.[image?.bufferView]
    // Other image formats, compressed views and custom samplers stay with
    // GLTFLoader. Never chase a URL or read outside the embedded BIN chunk.
    if (
      spec?.extensions ||
      image?.uri ||
      image?.mimeType !== 'image/png' ||
      view?.buffer !== 0 ||
      view.extensions ||
      sampler?.minFilter !== 9985 ||
      (sampler.magFilter ?? 9729) !== 9729 ||
      (sampler.wrapS ?? 10497) !== 10497 ||
      (sampler.wrapT ?? 10497) !== 10497 ||
      start + 8 > buffer.byteLength
    )
      return null
    const chunk = new DataView(buffer, start)
    const offset = view.byteOffset ?? 0,
      size = view.byteLength
    if (
      chunk.getUint32(4, true) !== 0x004e4942 ||
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(size) ||
      offset < 0 ||
      size < 33 ||
      offset + size > Math.min(chunk.getUint32(0, true), chunk.byteLength - 8)
    )
      return null
    const head = new DataView(buffer, start + 8 + offset, size)
    if (
      head.getUint32(0) !== 0x89504e47 ||
      head.getUint32(4) !== 0x0d0a1a0a ||
      head.getUint32(12) !== 0x49484452
    )
      return null
    const width = head.getUint32(16),
      height = head.getUint32(20)
    // Encoded byte length alone misses highly compressed masks. Only
    // skip the shared decoder for physically small images.
    if (!width || !height || (size < 65536 && width * height < 1024 * 1024)) return null
    const bytes = new Uint8Array(buffer, head.byteOffset, size)
    // Only one candidate per length. Equal-sized unrelated images must
    // neither alias nor cause a quadratic search over all earlier textures.
    let entry = this.cache.get(size)
    if (!entry || !equal(entry.bytes, bytes)) {
      entry = { bytes, texture: bitmap(bytes, width, height), users: 0 }
      this.cache.set(size, entry)
    }
    if (!this.leases.has(entry)) {
      this.leases.add(entry)
      entry.users++
    }
    return entry.texture.then(
      (base) => {
        if (this.closed) throw Error('Model already released.')
        this.shared.add(base.image)
        const texture = base.clone()
        this.textures.add(texture)
        texture.addEventListener('dispose', () => this.textures.delete(texture))
        if (this.listeners.size)
          setTimeout(() => {
            if (!this.textures.has(texture)) return
            for (const listener of this.listeners) listener(texture)
          }, 0)
        parser.associations.set(texture, { textures: index })
        return texture
      },
      () => parser.loadTexture(index)
    )
  }

  dispose() {
    this.closed = true
    this.listeners.clear()
    for (const texture of this.textures) texture.dispose()
    this.textures.clear()
    for (const entry of this.leases) {
      if (--entry.users) continue
      const size = entry.bytes.length
      if (this.cache.get(size) === entry) this.cache.delete(size)
      void entry.texture.then(
        (t) => {
          t.dispose()
          t.image.close()
        },
        () => {}
      )
    }
    this.leases.clear()
    this.shared.clear()
  }
}
