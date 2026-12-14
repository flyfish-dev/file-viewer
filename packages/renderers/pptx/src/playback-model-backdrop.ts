import type { drawing } from './drawing-duotone'

async function raster({ svg, copy, width, height }: NonNullable<ReturnType<typeof drawing>>) {
  const doc = svg.ownerDocument
  const view = doc.defaultView!
  const image = new view.Image()
  image.src =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(new view.XMLSerializer().serializeToString(copy))
  await image.decode()
  const tile = doc.createElement('canvas')
  tile.width = width
  tile.height = height
  const ctx = tile.getContext('2d')
  if (!ctx) throw Error('Missing drawing context')
  ctx.drawImage(image, 0, 0)
  // WebKit can resolve decode() before an SVG pattern's embedded image
  // paints. Keep the original artwork for empty or transparent centres.
  if (!ctx.getImageData(width >> 1, height >> 1, 1, 1).data[3]) return
  return tile
}

/** One bounded, stage-local texture. Never change static preview or export. */
export class ModelBackdrop {
  private cache?: { key: SVGSVGElement; bitmap: ReturnType<typeof raster> }
  private generation = 0
  private readonly copies = new Set<HTMLCanvasElement>()

  async paint(source: Element, target: Element) {
    const generation = this.generation
    const master = source.closest('.slide')?.querySelector(':scope > .slide-background')
    if (!master?.querySelector('image[filter]')) return
    // Both slides already carry the composited, two-stop colour treatment.
    // Keep those layers throughout the turn. Serialising the same JPEG into
    // another SVG and reading its pixels stalls WebKit's first WebGL frame.
    const tint = '[data-pptx-duotone] + svg.drawing'
    if (
      master.querySelector(tint) &&
      target.closest('.slide')?.querySelector(':scope > .slide-background ' + tint)
    )
      return
    const { drawing } = await import('./drawing-duotone')
    if (generation !== this.generation) return
    const first = drawing(source)
    if (!first) return
    const second = drawing(target)
    if (!second || !first.copy.isEqualNode(second.copy)) return
    if (!this.cache?.key.isEqualNode(first.copy)) {
      this.cache = { key: first.copy, bitmap: raster(first).catch(() => undefined) }
    }
    const cached = this.cache
    const tile = await cached.bitmap
    if (!tile) {
      if (this.cache === cached) this.cache = undefined
      return
    }
    if (generation !== this.generation || !first.svg.isConnected || !second.svg.isConnected) return
    for (const { svg } of [first, second]) {
      const canvas: HTMLCanvasElement =
        svg === first.svg ? tile : (tile.cloneNode(false) as HTMLCanvasElement)
      if (canvas !== tile) {
        const ctx = canvas.getContext('2d')
        if (!ctx) continue
        ctx.drawImage(tile, 0, 0)
      }
      canvas.style.cssText = svg.style.cssText
      canvas.style.position = 'absolute'
      canvas.setAttribute('aria-hidden', 'true')
      // Preserve the SVG in the DOM for a simultaneous export. Only the
      // presenting stylesheet suppresses the original while this tile exists.
      canvas.dataset.pptxBackdrop = ''
      svg.before(canvas)
      this.copies.add(canvas)
    }
  }

  restore() {
    this.generation++
    for (const canvas of this.copies) canvas.remove()
    this.copies.clear()
  }
}
