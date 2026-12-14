// Object dissolves use stationary grains. Keep every phase in a single
// sprite so seeking, reversing and pausing need no JS frame loop.
const steps = 24
const masks = new WeakMap<Document, Keyframe[] | null>()

function dissolveStrip(doc: Document) {
  const width = 128, height = 64
  const canvas = doc.createElement('canvas')
  canvas.width = width
  canvas.height = height * (steps + 1)
  const context = canvas.getContext('2d')
  if (!context) return
  const image = context.createImageData(width, canvas.height)
  const size = width * height
  const threshold = new Uint8Array(size)
  const histogram = new Uint16Array(steps + 1)
  let seed = 1
  for (let i = 0; i < size; i++) {
    // Three uniform samples cluster the switches around mid-cue.
    seed = Math.imul(seed, 1664525) + 1013904223
    const sum = (seed >>> 24) + ((seed >>> 16) & 255) + ((seed >>> 8) & 255)
    threshold[i] = 1 + Math.floor(sum * steps / 768)
    histogram[threshold[i]]++
  }
  // Mix local grain with the mean subpixel coverage. This preserves
  // overall opacity and keeps just two alpha values in each frame.
  const contrast = Math.round(0.4 * 255)
  let shown = 0
  for (let k = 1; k <= steps; k++) {
    shown += histogram[k]
    const base = Math.round((255 - contrast) * shown / size)
    for (let i = 0; i < size; i++) {
      image.data[4 * (k * size + i) + 3] = base + (threshold[i] <= k ? contrast : 0)
    }
  }
  context.putImageData(image, 0, 0)

  return canvas
}

function remember(doc: Document, png: string) {
  if (!png.startsWith('data:image/png;')) return
  const frames = ['0% 0%', '0% 100%'].map(maskPosition => ({
    maskImage: 'url("' + png + '")', maskRepeat: 'no-repeat', maskPosition,
    maskSize: '100% ' + (steps + 1) * 100 + '%', easing: 'steps(' + steps + ', end)'
  }))
  masks.set(doc, frames)
  return frames
}

export function objectDissolve(doc: Document, prepare = false): Keyframe[] | undefined {
  const view = doc.defaultView
  if (!view?.CSS?.supports?.('mask-position', '0% 100%')) return
  const cached = masks.get(doc)
  if (cached || (prepare && cached === null)) return cached ?? undefined
  try {
    const canvas = dissolveStrip(doc)
    if (!canvas) return
    // Automatic cues cannot wait. For a pending click, encode off the
    // input path. Completion only populates the cache, never a slide.
    if (!prepare) return remember(doc, canvas.toDataURL())
    masks.set(doc, null)
    canvas.toBlob(blob => {
      if (!blob || masks.get(doc)) return
      const reader = new view.FileReader()
      reader.onload = () => {
        if (typeof reader.result === 'string' && !masks.get(doc)) remember(doc, reader.result)
      }
      reader.readAsDataURL(blob)
    })
  } catch {
    // A restricted canvas can still use the polygon fallback.
    return
  }
}
