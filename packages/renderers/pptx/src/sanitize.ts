import createDOMPurify from 'dompurify'
import type { DOMPurify, WindowLike } from 'dompurify'

const PPTX_CONTENT_STYLE_SCOPE = '.flyfish-pptx-content'
const GENERATED_STYLE_RULE = /\s*(\._(?:css|svg_css|tbl_cell_css)_[A-Za-z0-9_-]+)\s*\{([^{}]*)\}/y
const purifierByDocument = new WeakMap<Document, DOMPurify>()
const stylesByDocument = new WeakMap<Document, Map<string, string>>()

const createSafeFallbackFragment = (documentRef: Document) => {
  const fragment = documentRef.createDocumentFragment()
  const fallback = documentRef.createElement('section')
  fallback.className = 'slide flyfish-pptx-slide-error'
  fallback.textContent = 'This slide could not be displayed safely.'
  fragment.append(fallback)
  return fragment
}

const getPurifier = (documentRef: Document) => {
  const cached = purifierByDocument.get(documentRef)
  if (cached) {
    return cached
  }
  const windowRef = documentRef.defaultView
  if (!windowRef) {
    return null
  }
  const purifier = createDOMPurify(windowRef as unknown as WindowLike)
  if (!purifier.isSupported) {
    return null
  }
  // DOMPurify's data URL exception covers src/href but excludes video posters.
  // Keep only poster URLs that already satisfy the embedded resource policy.
  purifier.addHook('uponSanitizeAttribute', (node, attribute) => {
    if (node.localName === 'video' && attribute.attrName === 'poster' &&
        isSafeEmbeddedResourceUrl(attribute.attrValue, false)) {
      attribute.forceKeepAttr = true
    }
  })
  purifierByDocument.set(documentRef, purifier)
  return purifier
}

const isAllowedCssUrl = (value: string) => {
  const target = value
    .trim()
    .replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, '$1$2')
    .trim()
  if (/^#[A-Za-z0-9_.:-]+$/.test(target)) {
    return true
  }
  return /^data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/i.test(target)
}

const isSafeEmbeddedResourceUrl = (value: string, allowFragment: boolean) => {
  const normalized = value.trim()
  if (allowFragment && /^#[A-Za-z0-9_.:-]+$/.test(normalized)) {
    return true
  }
  if (/^blob:/i.test(normalized)) {
    return true
  }
  return /^data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/i.test(normalized)
}

const isSafeCssValue = (value: string) => {
  const normalized = value.replace(/\/\*[\s\S]*?\*\//g, '').trim()
  if (
    /(?:expression|image(?:-set)?|paint|var)\s*\(/i.test(normalized) ||
    /(?:javascript|vbscript)\s*:/i.test(normalized) ||
    /(?:^|[^-])behavior\s*:/i.test(normalized) ||
    /-moz-binding/i.test(normalized) ||
    normalized.includes('\\')
  ) {
    return false
  }

  let unsafeUrl = false
  const withoutUrls = normalized.replace(/url\(\s*([^)]*?)\s*\)/gi, (_match, target: string) => {
    if (!isAllowedCssUrl(target)) {
      unsafeUrl = true
    }
    return ''
  })
  return !unsafeUrl && !/url\s*\(/i.test(withoutUrls)
}

const sanitizeStyleDeclaration = (documentRef: Document, cssText: string) => {
  // Drawing/text runs often use the same declaration. CSS parsing depends on
  // the document. Keep the cache bounded and leave embedded images out of it.
  let cache: Map<string, string> | undefined
  if (cssText.length <= 512) {
    cache = stylesByDocument.get(documentRef)
    if (!cache) stylesByDocument.set(documentRef, cache = new Map())
    const known = cache.get(cssText)
    if (known !== undefined) return known
  }
  const probe = documentRef.createElement('span')
  probe.setAttribute('style', cssText)
  const style = probe.style
  const propertyNames = Array.from({ length: style.length }, (_, index) => style.item(index))
  for (const propertyName of propertyNames) {
    const value = style.getPropertyValue(propertyName)
    if (
      !propertyName ||
      propertyName.startsWith('--') ||
      propertyName === 'behavior' ||
      propertyName === '-moz-binding' ||
      (propertyName === 'position' && /^(?:fixed|sticky)$/i.test(value.trim())) ||
      !isSafeCssValue(value)
    ) {
      style.removeProperty(propertyName)
    }
  }
  const result = style.cssText
  if (cache) {
    if (cache.size >= 512) cache.delete(cache.keys().next().value!)
    cache.set(cssText, result)
  }
  return result
}

const sanitizeStyleAttributes = (documentRef: Document, root: ParentNode) => {
  root.querySelectorAll<HTMLElement | SVGElement>('[style]').forEach((element) => {
    const sanitized = sanitizeStyleDeclaration(documentRef, element.getAttribute('style') || '')
    if (sanitized) {
      element.setAttribute('style', sanitized)
    } else {
      element.removeAttribute('style')
    }
  })
}

const sanitizeEmbeddedResourceUrls = (root: ParentNode) => {
  root
    .querySelectorAll<HTMLElement | SVGElement>('[src],[srcset],[poster],[href],[xlink\\:href]')
    .forEach((element) => {
      for (const attributeName of ['src', 'srcset', 'poster', 'href', 'xlink:href']) {
        if (!element.hasAttribute(attributeName)) {
          continue
        }
        const isHtmlAnchor =
          element.namespaceURI === 'http://www.w3.org/1999/xhtml' && element.localName === 'a'
        if (isHtmlAnchor && attributeName === 'href') {
          continue
        }
        const allowFragment =
          element.namespaceURI === 'http://www.w3.org/2000/svg' &&
          (attributeName === 'href' || attributeName === 'xlink:href')
        if (!isSafeEmbeddedResourceUrl(element.getAttribute(attributeName) || '', allowFragment)) {
          element.removeAttribute(attributeName)
        }
      }
    })
}

const sanitizeSvgUrlAttributes = (root: ParentNode) => {
  root.querySelectorAll<SVGElement>('svg, svg *').forEach((element) => {
    for (const attribute of Array.from(element.attributes)) {
      const value = attribute.value
      if (/url\s*\(/i.test(value) && !isSafeCssValue(value)) {
        element.removeAttribute(attribute.name)
      }
    }
  })
}

export const sanitizePptxCss = (documentRef: Document, cssText: string, instance?: number) => {
  const scope = Number.isSafeInteger(instance)
    ? `[data-flyfish-pptx-instance="${instance}"]`
    : PPTX_CONTENT_STYLE_SCOPE
  const rules: string[] = []
  let offset = 0
  while (offset < cssText.length) {
    GENERATED_STYLE_RULE.lastIndex = offset
    const match = GENERATED_STYLE_RULE.exec(cssText)
    if (!match) {
      if (cssText.slice(offset).trim()) return ''
      break
    }
    const declarations = sanitizeStyleDeclaration(documentRef, match[2])
    if (declarations) {
      rules.push(`${scope} ${match[1]}{${declarations}}`)
    }
    offset = GENERATED_STYLE_RULE.lastIndex
  }
  return rules.join('\n')
}

const sanitizePptxFragment = (documentRef: Document, markup: string | Element) => {
  const purifier = getPurifier(documentRef)
  if (!purifier) return null

  let fragment: DocumentFragment | null
  try {
    fragment = purifier.sanitize(markup, {
      RETURN_DOM_FRAGMENT: true,
      USE_PROFILES: { html: true, svg: true, svgFilters: true },
      ADD_ATTR: ['target'],
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
      FORBID_ATTR: ['srcdoc']
    })
  } catch {
    // A parser without a body can also reject the detached element import.
    return null
  }
  if (!fragment) return null

  sanitizeStyleAttributes(documentRef, fragment)
  sanitizeEmbeddedResourceUrls(fragment)
  sanitizeSvgUrlAttributes(fragment)
  fragment.querySelectorAll<HTMLAnchorElement>('a[target]').forEach((anchor) => {
    if ((anchor.getAttribute('target') || '').trim().toLowerCase() === '_blank') {
      anchor.rel = 'noopener noreferrer'
    }
  })
  return fragment
}

export const sanitizePptxMarkup = (documentRef: Document, markup: string | Element) =>
  sanitizePptxFragment(documentRef, markup) ?? createSafeFallbackFragment(documentRef)

export const hasInlinePicturePayload = (html: string) =>
  html.length >= 65536 && html.includes('data:image/')

// A large picture or poster can take a full frame just to tokenize. Parse
// the small outer structure first, then restore exact image values while
// the template is still inert. Every restored node goes through DOMPurify.
function* parseSlideTemplate(template: HTMLTemplateElement, html: string) {
  // Do not alias an existing value, including numeric character references.
  if (!hasInlinePicturePayload(html) || html.includes('fvImage') || html.includes('&#')) {
    template.innerHTML = html
    return
  }
  const images = new Map<string, string>()
  const inline =
    / (?:src|poster)=(["'])(data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+)\1/g
  let shell = ''
  let start = 0
  for (const match of html.matchAll(inline)) {
    const data = match[2]!
    if (data.length < 16384) continue
    const key = 'data:,fvImage' + images.size
    images.set(key, data)
    const end = match.index! + match[0].length - 1
    shell += html.slice(start, end - data.length) + key
    start = end
    yield
  }
  template.innerHTML = shell + html.slice(start)
  if (!images.size) return
  for (const node of template.content.querySelectorAll('img[src],video[poster]')) {
    const name = node.localName === 'img' ? 'src' : 'poster'
    const key = node.getAttribute(name)!
    const data = images.get(key)
    if (data) {
      node.setAttribute(name, data)
      images.delete(key)
      yield
    }
  }
  // Literal text, comments and duplicate attributes can also match. If any
  // substitution was not an image, parse the original markup unchanged.
  if (images.size) template.innerHTML = html
}

/** Prepare the next windowed slide off-DOM. All markup crosses the same
 * sanitizer as a direct jump. A drawing, including its SVG defs, stays intact. */
export function* preparePptxSlide(documentRef: Document, html: string): Generator<void, Element | null> {
  const template = documentRef.createElement('template')
  try { yield* parseSlideTemplate(template, html) } catch { return null }
  const original = template.content.firstElementChild
  if (!original || !['div','section'].includes(original.localName) || !original.classList.contains('slide') ||
      template.content.childNodes.length !== 1) return null
  const batch = original.cloneNode(false) as Element
  // DOMPurify imports the detached batch into its own document. Let it
  // inspect that copy directly instead of serializing and parsing embedded
  // pictures again. Only the sanitized nodes enter the assembled slide.
  const result = sanitizePptxFragment(documentRef, batch)?.firstElementChild
  if (!result || result.localName !== original.localName) return null
  yield
  while (original.firstChild) {
    for (let count = 0; count < 4 && original.firstChild; count++) {
      batch.append(original.firstChild)
      // A single embedded picture can exhaust the frame budget. Give the
      // scheduler a chance to yield before importing another large block.
      if (html.length >= 65536 && batch.querySelector('img,video[poster],image')) break
    }
    const clean = sanitizePptxFragment(documentRef, batch)?.firstElementChild
    if (!clean || clean.localName !== original.localName) return null
    while (clean.firstChild) result.append(clean.firstChild)
    batch.replaceChildren()
    yield
  }
  return result
}
