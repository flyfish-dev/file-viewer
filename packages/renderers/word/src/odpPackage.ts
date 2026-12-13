import type JSZip from 'jszip'

type StreamEntry = JSZip.JSZipObject & {
  internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>
}

function localPath(href: string) {
  let path: string
  try {
    path = decodeURIComponent(href).replace(/^\.\//, '')
  } catch {
    return ''
  }
  return /[:\\?#\u0000-\u001f]/.test(path) ||
    path.split('/').some((part) => !part || part === '..' || part === '.')
    ? ''
    : path
}

function rasterType(bytes: Uint8Array) {
  const tag = String.fromCharCode(...bytes.subarray(0, 12))
  if (tag.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (tag.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (/^GIF8[79]a/.test(tag)) return 'image/gif'
  if (tag.startsWith('RIFF') && tag.endsWith('WEBP')) return 'image/webp'
  return ''
}

/** Only materialize referenced, internal raster data. Count emitted bytes
 * instead of trusting uncompressed sizes advertised by the ZIP directory. */
export function odpPackage(zip: JSZip, view: Window & typeof globalThis, signal?: AbortSignal) {
  const urls = new Map<string, string>()
  let remaining = 96 * 1024 * 1024
  function read(entry: JSZip.JSZipObject) {
    const stream = (entry as StreamEntry).internalStream('uint8array')
    return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
      const chunks: Uint8Array[] = []
      let length = 0
      stream
        .on('data', (chunk) => {
          remaining -= chunk.length
          length += chunk.length
          if (signal?.aborted || remaining < 0 || length > 32 * 1024 * 1024) {
            stream.pause()
            reject(signal?.reason ?? new RangeError('ODP preview resource limit exceeded'))
            return
          }
          chunks.push(chunk)
        })
        .on('error', reject)
        .on('end', () => {
          const bytes = new Uint8Array(length)
          let offset = 0
          for (const chunk of chunks) {
            bytes.set(chunk, offset)
            offset += chunk.length
          }
          resolve(bytes)
        })
        .resume()
    })
  }
  return {
    async xml(name: string) {
      const entry = zip.file(name)
      if (!entry) return null
      const text = new TextDecoder().decode(await read(entry))
      if (/<!DOCTYPE/i.test(text)) return null
      const xml = new view.DOMParser().parseFromString(text, 'application/xml')
      return xml.querySelector('parsererror') ? null : xml
    },
    async image(href: string) {
      const path = localPath(href)
      if (urls.has(path)) return urls.get(path)
      const entry = path && zip.file(path)
      if (!entry || (entry.unsafeOriginalName && entry.unsafeOriginalName !== path)) return
      const bytes = await read(entry)
      const type = rasterType(bytes)
      const url = type ? view.URL.createObjectURL(new view.Blob([bytes], { type })) : ''
      urls.set(path, url)
      return url
    },
    dispose() {
      for (const url of urls.values()) if (url) view.URL.revokeObjectURL(url)
      urls.clear()
    }
  }
}
