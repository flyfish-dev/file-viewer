import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { sanitizePptxMarkup, preparePptxSlide } from '../packages/renderers/pptx/src/sanitize'
import { sanitizeDrawingSvg } from '../packages/renderers/drawing/src/sanitize'
import { sanitizeMermaidSvg } from '../packages/renderers/text/src/markdown'
import { sanitizeFileViewerRichHtml } from '../packages/renderers/text/src/sanitizeHtml'

describe('rejected DOM fragments', () => {
  // A supported parser may still return a document without a body. Exercise
  // the real sanitizer, including detached elements used for slide preloading.
  const { window } = new JSDOM('<!doctype html>')
  const { document } = window
  window.DOMParser = class extends window.DOMParser {
    parseFromString() {
      const parsed = document.implementation.createHTMLDocument()
      parsed.body.remove()
      return parsed
    }
  }
  const source = '<div class="slide"><img src="discard-me"></div>'

  it('uses the safe error slide and never attaches the original input', () => {
    const fragment = sanitizePptxMarkup(document, source)
    expect(fragment.querySelector('img')).toBeNull()
    expect(fragment.firstElementChild?.classList.contains('flyfish-pptx-slide-error')).toBe(true)
    expect(preparePptxSlide(document, source).next()).toEqual({ done: true, value: null })
  })

  it('displays rich HTML as a text node', () => {
    const result = sanitizeFileViewerRichHtml(document, source)
    expect(result.textContent).toBe(source)
    expect(result.childElementCount).toBe(0)
  })

  it('reports drawing failures using the renderer diagnostic', () => {
    expect(() => sanitizeDrawingSvg(document, '<svg/>', 'Invalid drawing')).toThrow('Invalid drawing')
  })

  it('reports Mermaid failures using the renderer diagnostic', () => {
    expect(() => sanitizeMermaidSvg(document, '<svg/>')).toThrow('Unable to parse the Mermaid SVG.')
  })
})
