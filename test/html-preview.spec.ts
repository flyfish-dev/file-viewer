import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { createHtmlPreviewDocument } from '../packages/renderers/text/src/html'

describe('HTML static preview boundary', () => {
  it('preserves the inline SVG chart reported in #541', () => {
    const dom = new JSDOM('')
    const preview = new JSDOM(
      createHtmlPreviewDocument(
        dom.window.document,
        `<!doctype html><html><body><h1>Report</h1>
        <svg width="200" height="100" viewBox="0 0 200 100">
          <rect x="10" y="20" width="40" height="80" fill="#2f5597"/>
          <rect x="70" y="40" width="40" height="60" fill="#2f5597"/>
          <text x="10" y="15" font-size="12">Chart</text>
        </svg><p>Figure 1</p></body></html>`
      )
    )
    const document = preview.window.document
    expect(document.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 200 100')
    expect(document.querySelectorAll('svg rect')).toHaveLength(2)
    expect(document.querySelector('svg rect')?.getAttribute('fill')).toBe('#2f5597')
    expect(document.querySelector('svg text')?.textContent).toBe('Chart')
    expect(document.querySelector('p')?.textContent).toBe('Figure 1')
    dom.window.close()
    preview.window.close()
  })

  it('preserves local SVG definitions, filters and fragment references', () => {
    const dom = new JSDOM('')
    const preview = new JSDOM(
      createHtmlPreviewDocument(
        dom.window.document,
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
          <defs>
            <linearGradient id="gradient"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>
            <filter id="shadow"><feGaussianBlur stdDeviation="2"/></filter>
            <clipPath id="clip"><circle cx="50" cy="50" r="40"/></clipPath>
            <path id="shape" d="M0 0 L50 50 L0 100z"/>
          </defs>
          <rect fill="url(#gradient)" filter="url(#shadow)" clip-path="url(#clip)" width="100" height="100"/>
          <use href="#shape"/><use xlink:href="#shape"/>
        </svg>`
      )
    )
    const document = preview.window.document
    expect(document.querySelector('linearGradient stop')?.getAttribute('stop-color')).toBe('red')
    expect(document.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')).toBe('2')
    expect(document.querySelector('clipPath circle')).not.toBeNull()
    expect(document.querySelector('rect')?.getAttribute('fill')).toBe('url(#gradient)')
    // Inspect the namespace itself: selector engines differ in how they match
    // an escaped colon against a namespaced SVG attribute.
    expect(
      [...document.querySelectorAll('use')].map((element) => ({
        href: element.getAttribute('href'),
        xlink: element.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
      }))
    ).toEqual([
      { href: '#shape', xlink: null },
      { href: null, xlink: '#shape' }
    ])
    dom.window.close()
    preview.window.close()
  })

  it('removes active SVG content and external hrefs in both SVG link syntaxes', () => {
    const dom = new JSDOM('')
    const preview = new JSDOM(
      createHtmlPreviewDocument(
        dom.window.document,
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">
          <script>alert(1)</script><foreignObject><iframe srcdoc="bad"></iframe></foreignObject>
          <use href="https://example.test/external.svg#shape"/><use xlink:href="//example.test/external.svg#shape"/>
          <image href="https://example.test/tracker"/><feImage xlink:href="https://example.test/filter"/>
          <a xlink:href="javascript:alert(1)"><text onclick="alert(1)">Link</text></a>
          <animate attributeName="href" values="javascript:alert(1)"/>
          <set attributeName="href" to="https://example.test/"/>
          <animateMotion path="M0 0L100 100"/><animateTransform attributeName="transform" type="rotate"/>
        </svg>`
      )
    )
    const document = preview.window.document
    expect(document.querySelector('svg')).not.toBeNull()
    expect(
      document.querySelector(
        'script,foreignObject,iframe,animate,set,animateMotion,animateTransform,[onload],[onclick]'
      )
    ).toBeNull()
    expect(
      [...document.querySelectorAll('svg *')]
        .flatMap((element) => [...element.attributes])
        .filter((attribute) => attribute.localName === 'href')
    ).toHaveLength(0)
    const policy = document.head.firstElementChild?.getAttribute('content')
    expect(policy).toContain("script-src 'none'")
    expect(policy).toContain("connect-src 'none'")
    expect(policy).toContain('img-src data:')
    dom.window.close()
    preview.window.close()
  })

  it('preserves document styling and embedded images without granting active capabilities', () => {
    const dom = new JSDOM('')
    const html = createHtmlPreviewDocument(
      dom.window.document,
      `<!doctype html><html><head><style>h1{color:red}</style><meta http-equiv="refresh" content="0;url=https://example.test/leak"><base href="https://example.test/"></head><body class="report" onload="alert(1)"><h1 style="font-size:24px">Report</h1><script>fetch('/leak')</script><a href="https://example.test/" ping="/leak">External</a><a href="#section">Local</a><img src="data:image/png;base64,AA=="><img src="//example.test/image" srcset="https://example.test/2x 2x"><iframe srcdoc="<script>alert(1)</script>"></iframe><form action="/leak"><input></form></body></html>`
    )
    const preview = new JSDOM(html)
    const document = preview.window.document
    expect(document.head.firstElementChild?.getAttribute('http-equiv')).toBe(
      'Content-Security-Policy'
    )
    expect(document.head.firstElementChild?.getAttribute('content')).toContain("default-src 'none'")
    expect(document.querySelector('style')?.textContent).toBe('h1{color:red}')
    expect(document.querySelector('h1')?.getAttribute('style')).toBe('font-size:24px')
    expect(document.body.className).toBe('report')
    expect(document.querySelector('script,iframe,form,base,meta[http-equiv="refresh"]')).toBeNull()
    expect(document.querySelector('[onload],[ping],[srcset]')).toBeNull()
    expect(document.querySelector('a')?.hasAttribute('href')).toBe(false)
    expect(document.querySelector('a[href="#section"]')).not.toBeNull()
    expect(
      [...document.querySelectorAll('img[src]')].map((image) => image.getAttribute('src'))
    ).toEqual(['data:image/png;base64,AA=='])
    dom.window.close()
    preview.window.close()
  })

  it('does not turn encoded or malformed script markup into executable content', () => {
    const dom = new JSDOM('')
    for (const source of [
      '<svg><foreignObject><iframe srcdoc="bad"></iframe></foreignObject></svg>',
      '<a href="java&#x73;cript:alert(1)">x</a>',
      '<img src="data:text/html;base64,PHNjcmlwdD4=" onerror="alert(1)">'
    ]) {
      const result = new JSDOM(createHtmlPreviewDocument(dom.window.document, source))
      expect(
        result.window.document.querySelector('script,iframe,foreignObject,[onerror],[href],[src]')
      ).toBeNull()
      result.window.close()
    }
    dom.window.close()
  })
})
