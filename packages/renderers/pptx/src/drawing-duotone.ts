// A static, filtered bitmap fill in the master can cost more to repaint
// than the 3D object itself. Share only the same self-contained drawing.
// Leave text, mixed artwork, media and unrecognised filters to the DOM.
export function drawing(actor: Element) {
  const svg = actor
    .closest('.slide')
    ?.querySelector<SVGSVGElement>(
      ':scope > .slide-background svg.drawing:has(> defs > pattern > image[filter])'
    )
  if (
    !svg ||
    svg.children.length !== 2 ||
    !svg.style.width.endsWith('px') ||
    !svg.style.height.endsWith('px') ||
    svg.hasAttribute('viewBox') ||
    svg.querySelectorAll('image').length !== 1
  )
    return
  const width = parseFloat(svg.style.width)
  const height = parseFloat(svg.style.height)
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 1536 ||
    height > 1536 ||
    width * height > 1500000
  )
    return
  // Bound both the URL-encoded copy and the decoded drawing. An oversized
  // or externally linked fill stays on its original rendering path.
  const bitmap = svg.querySelector('image')!
  const href = bitmap.getAttribute('href')
  const xlink = bitmap.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
  const url = href ?? xlink
  if (
    !url ||
    (href !== null && xlink !== null) ||
    url.length > 8 * 1024 * 1024 ||
    !/^data:image\/(png|jpeg);base64,/.test(url)
  )
    return
  const copy = svg.cloneNode(true) as SVGSVGElement
  const pattern = copy.querySelector('defs > pattern')
  const filter = pattern?.querySelector('filter')
  const image = pattern?.querySelector('image')
  const rect = copy.querySelector(':scope > rect')
  if (
    !pattern ||
    !filter ||
    !image ||
    !rect ||
    !filter.id ||
    !pattern.id ||
    rect.getAttribute('fill') !== 'url(#' + pattern.id + ')' ||
    image.getAttribute('filter') !== 'url(#' + filter.id + ')' ||
    copy.querySelector(
      ':not(defs,pattern,filter,feColorMatrix,feComponentTransfer,feFuncR,feFuncG,feFuncB,rect,image)'
    )
  )
    return
  // Only rewrite references after checking the local id pairs. Dimensions,
  // transforms, filter tables, crop and the entire image must still match.
  copy.removeAttribute('class')
  copy.removeAttribute('style')
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  pattern.id = 'paint'
  rect.setAttribute('fill', 'url(#paint)')
  filter.id = 'tone'
  image.setAttribute('filter', 'url(#tone)')
  return { svg, copy, width, height }
}

// WebKit rasterises an SVG filter inside a pattern at the full master
// resolution on every new layer. On an opaque, uncropped JPEG the same
// two-stop sRGB map is dark + luminance * (light - dark). Isolate both
// blends so neither one samples neighbouring art or the slide paper.
export function previewDuotone(slide: Element) {
  if (!slide.isConnected) return
  const art = drawing(slide)
  if (!art) return
  const { svg, copy, width, height } = art
  const pattern = copy.querySelector('pattern')!
  const rect = copy.querySelector('rect')!
  const image = pattern.querySelector('image')!
  const filter = pattern.querySelector('filter')!
  const [matrix, transfer] = filter.children
  const href =
    image.getAttribute('href') ?? image.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
  if (
    !href?.startsWith('data:image/jpeg;base64,/9j/') ||
    svg.previousElementSibling?.matches('[data-pptx-duotone],[data-pptx-backdrop]') ||
    copy.querySelector('defs')?.childElementCount !== 1 ||
    copy.hasAttribute('opacity') ||
    copy.hasAttribute('transform') ||
    copy.hasAttribute('filter') ||
    copy.hasAttribute('mask') ||
    copy.hasAttribute('clip-path') ||
    copy.querySelectorAll('[filter]').length !== 1 ||
    pattern.children.length !== 2 ||
    pattern.getAttribute('patternContentUnits') !== 'objectBoundingBox' ||
    pattern.getAttribute('width') !== '1' ||
    pattern.getAttribute('height') !== '1' ||
    image.getAttribute('width') !== '1' ||
    image.getAttribute('height') !== '1' ||
    image.getAttribute('preserveAspectRatio') !== 'none' ||
    rect.getAttribute('width') !== String(width) ||
    rect.getAttribute('height') !== String(height) ||
    rect.getAttribute('stroke') !== 'none' ||
    copy.querySelector(
      '[in],[opacity],[fill-opacity],[style],[class],[transform],[rx],[ry],[mask],[clip-path],[patternUnits],[patternTransform],[x]:not([x="0"]),[y]:not([y="0"])'
    ) ||
    filter.getAttribute('color-interpolation-filters') !== 'sRGB' ||
    filter.children.length !== 2 ||
    filter.attributes.length !== 2 ||
    matrix.attributes.length !== 2 ||
    !matrix.matches('feColorMatrix[type="saturate"][values="0"]') ||
    transfer.localName !== 'feComponentTransfer' ||
    transfer.hasAttributes() ||
    transfer.children.length !== 3
  )
    return
  const dark: number[] = [],
    range: number[] = []
  for (const [i, row] of Array.from(transfer.children).entries()) {
    if (
      row.localName !== 'feFunc' + 'RGB'[i] ||
      row.getAttribute('type') !== 'table' ||
      row.attributes.length !== 2
    )
      return
    const values = row.getAttribute('tableValues')?.trim().split(/\s+/).map(Number)
    if (!values || values.length !== 2) return
    const [a, b] = values
    if (!(0 <= a && a <= b && b <= 1)) return
    dark.push(Math.round(a * 255))
    range.push(Math.round((b - a) * 255))
  }
  const doc = slide.ownerDocument
  const base = doc.createElement('div'),
    light = doc.createElement('div'),
    tint = doc.createElement('div')
  base.style.cssText = svg.style.cssText
  base.style.position = 'absolute'
  base.style.isolation = 'isolate'
  base.style.backgroundColor = 'rgb(' + dark.join(',') + ')'
  base.setAttribute('aria-hidden', 'true')
  base.dataset.pptxDuotone = ''
  light.style.cssText = 'position:absolute;inset:0;isolation:isolate;mix-blend-mode:plus-lighter'
  const grey = doc.createElement('img')
  grey.alt = ''
  grey.style.cssText = 'display:block;width:100%;height:100%;filter:grayscale(1)'
  tint.style.cssText =
    'position:absolute;inset:0;mix-blend-mode:multiply;background-color:rgb(' +
    range.join(',') +
    ')'
  light.append(grey, tint)
  base.append(light)
  grey.onerror = () => base.remove()
  grey.src = href
  svg.before(base)
}
