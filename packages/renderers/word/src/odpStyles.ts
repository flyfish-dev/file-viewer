const odf = 'urn:oasis:names:tc:opendocument:xmlns:'
export const draw = odf + 'drawing:1.0'
export const text = odf + 'text:1.0'
export const presentation = odf + 'presentation:1.0'
export const geometry = odf + 'svg-compatible:1.0'
const style = odf + 'style:1.0'
export const attr = (element: Element | undefined, name: string, ns = draw) =>
  element?.getAttributeNS(ns, name) || ''
export const href = (element?: Element) => attr(element, 'href', 'http://www.w3.org/1999/xlink')
export const child = (element: Element, name: string) =>
  Array.from(element.children).find((e) => e.namespaceURI === draw && e.localName === name)

const scales: Record<string, number> = {
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  in: 96,
  pt: 96 / 72,
  pc: 16,
  px: 1
}
export function length(value: string | undefined, fallback = 0) {
  const match = value?.match(/^([-+]?(?:\d+\.?\d*|\.\d+))(cm|mm|in|pt|pc|px)?$/)
  if (!match) return fallback
  const px = Number(match[1]) * scales[match[2] || 'px']
  return Math.abs(px) <= 1e5 ? px : fallback
}
export function color(value?: string, fallback = 'none') {
  return value && /^#[\da-f]{6}$/i.test(value) ? value : fallback
}

export type Properties = Record<string, string>

/** Family matters: a text style and a drawing style can share the same name. */
export function odpStyles(content: Document, styles: Document | null) {
  const masters = new Map<string, Element>()
  const layouts = new Map<string, Properties>()
  const images = new Map<string, string>()
  const gradients = new Map<string, Element>()
  const definitions = new Map<string, Element>()
  const cache = new Map<string, Properties>()
  const read = (element: Element) => {
    const properties: Properties = Object.create(null)
    for (const node of Array.from(element.children)) {
      if (node.namespaceURI !== style || !node.localName.endsWith('-properties')) continue
      for (const a of Array.from(node.attributes)) {
        // Text transparency (e.g. loext:opacity on placeholder text) must
        // never leak into the fill of artwork on the slide master.
        if (
          a.namespaceURI === draw ||
          a.namespaceURI === presentation ||
          a.namespaceURI === geometry ||
          a.namespaceURI === odf + 'xsl-fo-compatible:1.0'
        )
          properties[a.localName] = a.value
      }
    }
    return properties
  }
  for (const doc of [styles, content]) {
    if (!doc) continue
    for (const e of Array.from(doc.getElementsByTagNameNS(style, '*'))) {
      const name = attr(e, 'name', style)
      if (e.localName === 'master-page') masters.set(name, e)
      if (e.localName === 'page-layout') layouts.set(name, read(e))
      if (e.localName === 'style' || e.localName === 'default-style') {
        definitions.set(attr(e, 'family', style) + ':' + name, e)
      }
    }
    for (const e of Array.from(doc.getElementsByTagNameNS(draw, 'fill-image')))
      images.set(attr(e, 'name'), href(e))
    for (const e of Array.from(doc.getElementsByTagNameNS(draw, 'gradient')))
      gradients.set(attr(e, 'name'), e)
  }

  function get(family: string, name: string): Properties {
    const key = family + ':' + name
    const cached = cache.get(key)
    if (cached) return cached
    const result: Properties = Object.create(null)
    const seen = new Set<Element>()
    let next = definitions.get(key)
    while (next && !seen.has(next) && seen.size < 32) {
      seen.add(next)
      const parent = attr(next, 'parent-style-name', style)
      next = parent ? definitions.get(family + ':' + parent) : undefined
    }
    for (const e of Array.from(seen).reverse()) Object.assign(result, read(e))
    cache.set(key, result)
    return result
  }

  function page(slide: Element) {
    const master = masters.get(attr(slide, 'master-page-name'))
    const layout = layouts.get(attr(master, 'page-layout-name', style))
    const width = length(layout?.['page-width'])
    const height = length(layout?.['page-height'])
    const properties = {
      ...get('drawing-page', attr(master, 'style-name')),
      ...get('drawing-page', attr(slide, 'style-name'))
    }
    return { master, properties, width: width > 0 ? width : 960, height: height > 0 ? height : 720 }
  }
  return { get, page, images, gradients }
}
