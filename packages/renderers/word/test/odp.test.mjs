import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import JSZip from 'jszip'
import render from '../dist/openDocument.js'

const ns =
  ['drawing', 'style', 'presentation', 'text', 'office', 'svg-compatible', 'xsl-fo-compatible']
    .map(
      (uri, i) =>
        'xmlns:' +
        ['d', 's', 'p', 't', 'office', 'svg', 'fo'][i] +
        '="urn:oasis:names:tc:opendocument:xmlns:' +
        uri +
        ':1.0"'
    )
    .join(' ') + ' xmlns:xlink="http://www.w3.org/1999/xlink"'
const styles = `<office:document-styles ${ns}>
  <s:default-style s:family="presentation"><s:text-properties xmlns:ext="urn:vendor" ext:opacity="0%"/></s:default-style>
  <s:page-layout s:name="wide"><s:page-layout-properties fo:page-width="10in" fo:page-height="5in"/></s:page-layout>
  <s:style s:name="parent" s:family="graphic"><s:text-properties xmlns:ext="urn:vendor" ext:opacity="0%"/><s:graphic-properties d:fill="solid" d:fill-color="#456789"/></s:style>
  <s:style s:name="child" s:family="graphic" s:parent-style-name="parent"/>
  <s:style s:name="off" s:family="drawing-page"><s:drawing-page-properties p:background-objects-visible="false"/></s:style>
  <s:master-page s:name="cover" s:page-layout-name="wide"><d:g>
    <d:custom-shape d:style-name="child" svg:width="2in" svg:height="1in"><d:enhanced-geometry d:type="ellipse"/></d:custom-shape>
    <d:frame p:placeholder="true"><d:text-box><t:p>Template</t:p></d:text-box></d:frame>
  </d:g></s:master-page>
</office:document-styles>`
const slide = (body, attrs = '') => `<d:page d:master-page-name="cover" ${attrs}>${body}</d:page>`
const picture = (href) =>
  `<d:frame svg:width="1in" svg:height="1in"><d:image xlink:href="${href}"/></d:frame>`
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+sKj8AAAAASUVORK5CYII='
async function fixture(body, fn, options = {}) {
  const dom = new JSDOM('<main></main>')
  const { document, URL } = dom.window
  const issued = [],
    revoked = []
  URL.createObjectURL = (blob) => {
    issued.push(blob.type)
    return 'blob:private-' + issued.length
  }
  URL.revokeObjectURL = (url) => revoked.push(url)
  const zip = new JSZip()
  if (options.styles !== false) zip.file('styles.xml', styles)
  zip
    .file('Pictures/a b.png', png, { base64: true })
    .file('Pictures/b.png', '<svg onload="bad()"/>')
  zip.file(
    'content.xml',
    `<office:document-content ${ns}><office:body><office:presentation>${body}</office:presentation></office:body></office:document-content>`
  )
  const target = document.querySelector('main')
  let thumb, instance
  try {
    instance = await render(await zip.generateAsync({ type: 'arraybuffer' }), target, 'odp', {
      registerThumbnailAdapter: (next) => {
        thumb = next
      },
      signal: options.signal
    })
    assert.equal(thumb.getTarget(), target.querySelector('article'))
    await fn(target, issued)
  } finally {
    instance?.unmount()
    dom.window.close()
  }
  assert.equal(thumb, null)
  assert.equal(target.childNodes.length, 0)
  assert.deepEqual(
    revoked,
    issued.map((_, i) => 'blob:private-' + (i + 1))
  )
}
test('ODP honors master layout, native vector geometry and visible content, excluding notes and placeholders', async () => {
  const art = `<d:frame svg:x="1in" svg:y="2in" svg:width="4in" svg:height="2in"><d:text-box>
    <t:p>Title<t:s t:c="2"/><t:span>One</t:span></t:p></d:text-box></d:frame>
    <d:path d:style-name="child" svg:d="M0 0L100 50Z" svg:viewBox="0 0 100 50" svg:width="1in" svg:height="1in"/>
    <p:notes><d:frame><d:text-box><t:p>Secret</t:p></d:text-box></d:frame></p:notes>`
  await fixture(slide(art) + slide('', 'd:style-name="off"'), (root) => {
    const pages = root.querySelectorAll('article')
    assert.equal(pages.length, 2)
    assert.equal(pages[0].querySelector('svg').getAttribute('viewBox'), '0 0 960 480')
    const badge = pages[0].querySelector('ellipse')
    assert.equal(badge.getAttribute('fill'), '#456789')
    assert.notEqual(badge.getAttribute('fill-opacity'), '0')
    assert.equal(pages[0].querySelector('path').getAttribute('d'), 'M0 0L100 50Z')
    assert.equal(pages[0].textContent, 'Title  One')
    assert.equal(pages[1].querySelector('ellipse'), null)
  })
})
test('ODP exposes namespace-qualified slide names as inert data, preserving unnamed slides', async () => {
  await fixture(
    slide('', 'd:name=" Intro &amp; overview "') +
      slide('', 'd:name="&lt;img src=x onerror=alert(1)&gt;"') +
      slide('', 'xmlns:ext="urn:vendor" ext:name="not-a-slide-name"') +
      slide('', 'd:name="  "'),
    (root) => {
      const pages = [...root.querySelectorAll('.odf-shell > .odp-slide')]
      assert.deepEqual(
        pages.map((page) => page.dataset.pageTitle),
        ['Intro & overview', '<img src=x onerror=alert(1)>', undefined, undefined]
      )
      assert.equal(root.querySelector('img,[onerror],script'), null)
    }
  )
})

test('ODP only uses recognized local raster bytes, deduplicates references, and releases resources', async () => {
  const local = picture('./Pictures/a%20b.png')
  const bad = [
    'https://invalid.example/a.png',
    '//invalid.example/a.png',
    '../Pictures/a b.png',
    'Pictures/b.png',
    'data:image/svg+xml,abc'
  ]
    .map(picture)
    .join('')
  await fixture(slide(local + bad) + slide(local), (root, issued) => {
    assert.deepEqual(issued, ['image/png'])
    assert.deepEqual(
      [...root.querySelectorAll('image')].map((img) => img.getAttribute('href')),
      ['blob:private-1', 'blob:private-1']
    )
    assert.equal(root.querySelector('script,iframe,object,a,[onload]'), null)
  })
})
test('ODP handles a missing master sheet, encoded text and a cancelled load', async () => {
  const frame = '<d:frame><d:text-box><t:p>&lt;img&gt; &amp; body</t:p></d:text-box></d:frame>'
  await fixture(
    slide(frame),
    (root) => {
      assert.equal(root.querySelector('article').textContent, '<img> & body')
      assert.equal(root.querySelector('img'), null)
    },
    { styles: false }
  )
  await assert.rejects(
    fixture(slide(frame), () => assert.fail('mounted'), { signal: AbortSignal.abort() }),
    { name: 'AbortError' }
  )
})
