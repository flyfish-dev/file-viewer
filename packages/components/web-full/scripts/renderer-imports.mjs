// The renderer tag is captured when each IIFE runs, even for scripts preloaded
// before the host. Only the host keeps the cache, scoped to its own version.
export function load(name) {
  return fileViewerSharedCore.loadRendererModule(fileViewerRendererScript, __FILE_VIEWER_RENDERER_CHANNEL__, name)
}

const cache = new Map()

export function loadRendererModule(owner, channel, name) {
  if (!owner?.src) return Promise.reject(new Error(`Missing renderer script URL for ${name}`))
  const src = new URL(name, owner.src).href
  const id = channel + name
  const key = id + '\n' + src
  const existing = cache.get(key)
  if (existing) return existing

  const request = new Promise((resolve, reject) => {
    const script = owner.ownerDocument.createElement('script')
    const result = Symbol.for(id)
    script.async = true
    script.src = src
    if (owner.nonce) script.nonce = owner.nonce
    if (owner.crossOrigin != null) script.crossOrigin = owner.crossOrigin
    script.referrerPolicy = owner.referrerPolicy
    const finish = event => {
      script.onload = script.onerror = null
      script.remove()
      if (event.type === 'load' && script[result]) resolve(script[result])
      else reject(new Error(`Cannot load compatible ${name} from ${src}`))
    }
    script.onload = script.onerror = finish
    owner.ownerDocument.head.appendChild(script)
  })
  cache.set(key, request)
  request.catch(() => cache.delete(key))
  return request
}
