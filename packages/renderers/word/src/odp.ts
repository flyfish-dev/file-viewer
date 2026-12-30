import type JSZip from 'jszip'
import {
  createFileViewerTranslator,
  type FileRenderContext,
  type FileViewerRenderedInstance
} from '@file-viewer/core'
import { odpPackage } from './odpPackage.js'
import {
  attr,
  child,
  color,
  draw,
  geometry,
  href,
  length,
  odpStyles,
  presentation,
  text,
  type Properties
} from './odpStyles.js'

const svgNS = 'http://www.w3.org/2000/svg'
type Styles = ReturnType<typeof odpStyles>
let paintId = 0
const assign = (e: Element, attrs: Record<string, string | number>) => {
  for (const key of Object.keys(attrs)) e.setAttribute(key, String(attrs[key]))
}

function angle(raw: string) {
  if (raw.endsWith('deg')) return parseFloat(raw)
  return (parseFloat(raw) * 180) / Math.PI
}

function transform(value: string) {
  const parts: string[] = []
  const re = /(rotate|translate|scale|skewX|skewY|matrix)\s*\(([^()]*)\)/g
  let match
  while ((match = re.exec(value)) && parts.length < 16) {
    const [, op, input] = match
    const args = input.trim().split(/[\s,]+/)
    const numbers = args.map((v, i) => {
      if (op === 'rotate' || op.startsWith('skew')) return -angle(v)
      if (op === 'translate' || (op === 'matrix' && i >= 4)) return length(v)
      return Number(v)
    })
    if (numbers.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e5))
      parts.unshift(op + '(' + numbers.join(' ') + ')')
  }
  return parts.join(' ')
}

function textStyle(e: HTMLElement, properties: Properties) {
  const fontSize = length(properties['font-size'])
  if (fontSize > 0) e.style.fontSize = fontSize + 'px'
  if (properties.color) e.style.color = color(properties.color, 'inherit')
  if (/^(bold|normal|[1-9]00)$/.test(properties['font-weight']))
    e.style.fontWeight = properties['font-weight']
  if (/^(italic|normal|oblique)$/.test(properties['font-style']))
    e.style.fontStyle = properties['font-style']
  if (/^(center|start|end|left|right|justify)$/.test(properties['text-align']))
    e.style.textAlign = properties['text-align']
}

function drawText(
  group: SVGElement,
  shape: Element,
  props: Properties,
  styles: Styles,
  width: number,
  height: number
) {
  const host = child(shape, 'text-box') || shape
  const paragraphs = Array.from(host.getElementsByTagNameNS(text, '*')).filter(
    (n) => n.localName === 'p' || n.localName === 'h'
  )
  if (!paragraphs.some((p) => p.textContent?.trim())) return
  const doc = group.ownerDocument
  const box = doc.createElementNS(svgNS, 'foreignObject')
  assign(box, { width, height })
  const body = doc.createElement('div')
  body.style.cssText =
    'display:flex;flex-direction:column;height:100%;width:100%;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:anywhere;font:18px/1.15 sans-serif;color:#111'
  if (props['textarea-vertical-align'] === 'middle') body.style.justifyContent = 'center'
  if (props['textarea-vertical-align'] === 'bottom') body.style.justifyContent = 'flex-end'
  if (props['textarea-horizontal-align'] === 'center') body.style.textAlign = 'center'
  body.style.padding = ['top', 'right', 'bottom', 'left']
    .map((side) => length(props['padding-' + side] || props.padding) + 'px')
    .join(' ')
  textStyle(body, props)

  function append(parent: HTMLElement, node: Element, depth: number) {
    if (depth > 32) return
    for (const n of Array.from(node.childNodes)) {
      if (n.nodeType === 3) {
        parent.append(n.nodeValue || '')
        continue
      }
      const e = n as Element
      if (e.namespaceURI !== text) continue
      if (e.localName === 's')
        parent.append(' '.repeat(Math.max(1, Math.min(1024, Number(attr(e, 'c', text)) || 1))))
      else if (e.localName === 'line-break') parent.append(doc.createElement('br'))
      else if (e.localName === 'tab') parent.append('\t')
      else {
        const span = doc.createElement('span')
        textStyle(span, styles.get('text', attr(e, 'style-name', text)))
        append(span, e, depth + 1)
        parent.append(span)
      }
    }
  }
  for (const paragraph of paragraphs) {
    const line = doc.createElement('div')
    textStyle(line, styles.get('paragraph', attr(shape, 'text-style-name')))
    textStyle(line, styles.get('paragraph', attr(paragraph, 'style-name', text)))
    append(line, paragraph, 0)
    if (!line.hasChildNodes()) line.append(doc.createElement('br'))
    body.append(line)
  }
  box.append(body)
  group.append(box)
}

function vector(group: SVGElement, node: Element, width: number, height: number) {
  const svg = (name: string) => group.ownerDocument.createElementNS(svgNS, name)
  const type = attr(child(node, 'enhanced-geometry'), 'type') || node.localName
  if (type === 'ellipse' || type === 'circle') {
    const ellipse = svg('ellipse')
    assign(ellipse, { cx: width / 2, cy: height / 2, rx: width / 2, ry: height / 2 })
    return ellipse
  }
  if (type === 'line' || type === 'connector') {
    const line = svg('line')
    for (const key of ['x1', 'x2', 'y1', 'y2'])
      assign(line, { [key]: length(attr(node, key, geometry)) })
    return line
  }
  if (type === 'path' || type === 'polygon' || type === 'polyline') {
    const shape = svg(type)
    const [x, y, w, h] = attr(node, 'viewBox', geometry)
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    if (w > 0 && h > 0 && [x, y, w, h].every(Number.isFinite)) {
      assign(shape, {
        transform: 'scale(' + width / w + ' ' + height / h + ') translate(' + -x + ' ' + -y + ')',
        'vector-effect': 'non-scaling-stroke'
      })
    }
    if (type === 'path') assign(shape, { d: attr(node, 'd', geometry) })
    else assign(shape, { points: attr(node, 'points') })
    return shape
  }
  if (type === 'hexagon') {
    const polygon = svg('polygon')
    const inset = Math.min(width / 4, height / 2)
    assign(polygon, {
      points: [
        inset,
        0,
        width - inset,
        0,
        width,
        height / 2,
        width - inset,
        height,
        inset,
        height,
        0,
        height / 2
      ].join(' ')
    })
    return polygon
  }
  const rect = svg('rect')
  const mod = parseFloat(attr(child(node, 'enhanced-geometry'), 'modifiers'))
  const radius = Number.isFinite(mod) ? Math.min(0.5, Math.max(0, mod / 21600)) : 0.25
  assign(rect, {
    width,
    height,
    rx:
      type === 'round-rectangle'
        ? Math.min(width, height) * radius
        : length(attr(node, 'corner-radius'))
  })
  return rect
}

function gradientFill(group: SVGElement, source: Element) {
  const doc = group.ownerDocument
  const gradient = doc.createElementNS(svgNS, 'linearGradient')
  const raw = attr(source, 'angle')
  const deg = parseFloat(raw) / (raw.endsWith('deg') ? 1 : 10) || 0
  const id = 'fv-odp-gradient-' + ++paintId
  assign(gradient, { id, gradientTransform: 'rotate(' + (90 - deg) + ' .5 .5)' })
  for (const [offset, key] of ['start-color', 'end-color'].entries()) {
    const stop = doc.createElementNS(svgNS, 'stop')
    assign(stop, { offset, 'stop-color': color(attr(source, key), '#ffffff') })
    gradient.append(stop)
  }
  group.append(gradient)
  return 'url(#' + id + ')'
}

function paint(group: SVGElement, shape: Element, props: Properties, styles: Styles) {
  const gradient =
    props.fill === 'gradient' ? styles.gradients.get(props['fill-gradient-name']) : undefined
  const fill = gradient ? gradientFill(group, gradient) : color(props['fill-color'])
  const stroke =
    props.stroke === 'none'
      ? 'none'
      : color(props['stroke-color'], props.stroke ? '#000000' : 'none')
  assign(shape, {
    fill: props.fill === 'none' || props.fill === 'bitmap' ? 'none' : fill,
    stroke,
    'stroke-width': length(props['stroke-width']) || 1
  })
  if (props.stroke === 'dash') assign(shape, { 'stroke-dasharray': '4 3' })
  if (props['stroke-linecap'] === 'round') assign(shape, { 'stroke-linecap': 'round' })
  if (props['stroke-linejoin'] === 'round') assign(shape, { 'stroke-linejoin': 'round' })
  if (props.opacity?.endsWith('%'))
    assign(shape, { 'fill-opacity': Math.max(0, Math.min(1, parseFloat(props.opacity) / 100)) })
  group.append(shape)
}

export async function renderOdp(
  zip: JSZip,
  target: HTMLDivElement,
  context?: FileRenderContext
): Promise<FileViewerRenderedInstance> {
  const doc = target.ownerDocument
  const view = doc.defaultView
  if (!view) throw new Error('ODP requires a browser document')
  const t = createFileViewerTranslator(context?.i18n || context?.options)
  const files = odpPackage(zip, view, context?.signal)
  const root = doc.createElement('div')
  root.className = 'odf-viewer'
  const shell = doc.createElement('section')
  shell.className = 'odf-shell'
  root.append(shell)
  const abort = () => {
    if (context?.signal?.aborted)
      throw context.signal.reason ?? new view.DOMException('Aborted', 'AbortError')
  }
  let budget = 50000

  try {
    abort()
    if (!zip.file('content.xml')) throw t.error('word.error.missingOdfContent')
    const content = await files.xml('content.xml')
    if (!content) throw t.error('word.error.odfXmlParseFailed')
    const styles = odpStyles(content, await files.xml('styles.xml'))
    const slideList = Array.from(content.getElementsByTagNameNS(draw, 'page'))
    if (!slideList.length) throw t.error('word.error.odfXmlParseFailed')

    async function bitmap(group: SVGElement, path: string, width: number, height: number) {
      const resource = await files.image(path)
      if (!resource) return
      const image = doc.createElementNS(svgNS, 'image')
      assign(image, { href: resource, width, height, preserveAspectRatio: 'none' })
      group.append(image)
    }

    async function layer(
      parent: SVGElement,
      container: Element,
      page: ReturnType<Styles['page']>,
      depth = 0
    ) {
      if (depth > 32) return
      for (const node of Array.from(container.children)) {
        if (node.namespaceURI !== draw || attr(node, 'placeholder', presentation) === 'true')
          continue
        if (--budget < 0) throw new RangeError('ODP preview shape limit exceeded')
        const role = attr(node, 'class', presentation)
        if (role && page.properties['display-' + role] === 'false') continue
        const group = doc.createElementNS(svgNS, 'g')
        const tx = transform(attr(node, 'transform'))
        if (tx) assign(group, { transform: tx })
        if (node.localName === 'g' || node.localName === 'a') {
          await layer(group, node, page, depth + 1)
        } else {
          const x = length(attr(node, 'x', geometry)),
            y = length(attr(node, 'y', geometry))
          const width = length(attr(node, 'width', geometry), page.width)
          const height = length(attr(node, 'height', geometry), page.height)
          if (x || y) assign(group, { transform: tx + ' translate(' + x + ' ' + y + ')' })
          const named = attr(node, 'style-name', presentation)
          const properties = named
            ? styles.get('presentation', named)
            : styles.get('graphic', attr(node, 'style-name'))
          const source =
            href(child(node, 'image')) ||
            (properties.fill === 'bitmap' && styles.images.get(properties['fill-image-name']))
          const visibleFill =
            properties.fill !== 'none' &&
            properties.fill !== 'bitmap' &&
            (properties.fill || properties['fill-color'])
          const visibleLine =
            properties.stroke !== 'none' && (properties.stroke || properties['stroke-color'])
          if (visibleFill || visibleLine) {
            paint(group, vector(group, node, width, height), properties, styles)
          }
          if (source) await bitmap(group, source, width, height)
          drawText(group, node, properties, styles, width, height)
        }
        if (group.hasChildNodes()) parent.append(group)
      }
    }

    for (const slide of slideList) {
      abort()
      const page = styles.page(slide)
      const { width, height, properties, master } = page
      const article = doc.createElement('article')
      article.className = 'odf-page odp-slide'
      // The host navigation contract consumes names from actual slide shells.
      // Assign the names as data, not HTML; unnamed slides get the shared numeric fallback.
      const name = attr(slide, 'name').trim()
      if (name) article.dataset.pageTitle = name
      article.style.cssText =
        'padding:0;min-height:0;background:#fff;overflow:hidden;content-visibility:auto'
      article.style.aspectRatio = width + ' / ' + height
      const canvas = doc.createElementNS(svgNS, 'svg')
      assign(canvas, { viewBox: '0 0 ' + width + ' ' + height })
      canvas.style.cssText = 'display:block;width:100%;height:auto'
      if (properties['background-visible'] !== 'false') {
        const image =
          properties.fill === 'bitmap' && styles.images.get(properties['fill-image-name'])
        if (image) await bitmap(canvas, image, width, height)
        else if (properties.fill && properties.fill !== 'none') {
          const rect = doc.createElementNS(svgNS, 'rect')
          assign(rect, { width, height })
          paint(canvas, rect, properties, styles)
        }
      }
      if (master && properties['background-objects-visible'] !== 'false')
        await layer(canvas, master, page)
      await layer(canvas, slide, page)
      article.append(canvas)
      shell.append(article)
    }
    abort()
    target.replaceChildren(root)
    context?.registerThumbnailAdapter?.({ getTarget: () => shell.firstElementChild as HTMLElement })
  } catch (error) {
    files.dispose()
    throw error
  }
  return {
    $el: target,
    unmount() {
      context?.registerThumbnailAdapter?.(null)
      files.dispose()
      target.replaceChildren()
    }
  }
}
