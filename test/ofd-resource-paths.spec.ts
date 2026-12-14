import { createRequire } from 'node:module'
import { parseHTML } from 'linkedom'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import {
  getDocRoots,
  parseSingleDoc,
  unzipOfd
} from '../packages/renderers/ofd/vendor/dltech/ofd/ofd_parser.js'
import { renderOfd } from '../packages/renderers/ofd/vendor/dltech/ofd/ofd.js'
import {
  createResourcePathFixture,
  pixelPng,
  resourcePathCases
} from '../packages/renderers/ofd/test/fixtures/resource-path-fixture.mjs'

// Linkedom does not resolve XML namespace URIs; use the renderer's XML test dependency.
const { DOMParser } = createRequire(
  new URL('../packages/renderers/ofd/package.json', import.meta.url)
)('@xmldom/xmldom')

describe('constructed OFD resource path and missing-resource regressions', () => {
  beforeEach(() => {
    const { document, window } = parseHTML('<html><body></body></html>')
    vi.stubGlobal('DOMParser', DOMParser)
    vi.stubGlobal('document', document)
    vi.stubGlobal('HTMLElement', window.HTMLElement)
  })
  afterEach(() => vi.unstubAllGlobals())
  const parse = async (bytes: Uint8Array) =>
    parseSingleDoc(await getDocRoots(await unzipOfd(bytes)))

  it.each(resourcePathCases)(
    'renders %s with the declared asset, not a guessed basename',
    async (_name, options) => {
      const docs = await parse(await createResourcePathFixture(options))
      expect(docs).toHaveLength(1)
      const doc = docs[0]
      const pages = renderOfd(800, doc)
      expect(pages).toHaveLength(1)
      expect(pages[0].textContent).toContain('Invoice resource reference')
      if (options.missingImage || options.missingResource) {
        expect(doc.multiMediaResObj['20']).toBeUndefined()
        expect(pages[0].querySelector('img')).toBeNull()
      } else {
        expect(doc.multiMediaResObj['20']?.img).toBe(
          `data:image/png;base64,${pixelPng.toString('base64')}`
        )
        expect(pages[0].querySelector('img')?.getAttribute('src')).toBe(
          doc.multiMediaResObj['20'].img
        )
      }
    }
  )

  it.each([
    ['unqualified image', '<ofd:Layer><ImageObject $attrs/></ofd:Layer>', true],
    ['unqualified descendants', '<Layer><PageBlock ID="3"><ImageObject $attrs/></PageBlock></Layer>', true],
    ['alternate prefix', '<ofd:Layer><p:ImageObject xmlns:p="http://www.ofdspec.org/2016" $attrs/></ofd:Layer>', true],
    ['legacy default', '<ofd:Layer><ImageObject xmlns="http://www.ofdspec.org" $attrs/></ofd:Layer>', true],
    ['foreign default', '<ofd:Layer><ImageObject xmlns="urn:foreign" $attrs/></ofd:Layer>', false],
    ['foreign subtree', '<x:Layer xmlns:x="urn:foreign"><ImageObject $attrs/></x:Layer>', false],
    ['rebound prefix', '<ofd:Layer><ofd:ImageObject xmlns:ofd="urn:foreign" $attrs/></ofd:Layer>', false],
  ])('limits namespace recovery to OFD descendants (%s)', async (_, layer, visible) => {
    const attributes = 'ID="4" ResourceID="20" Boundary="10 10 100 100" CTM="100 0 0 100 10 10"'
    const pageXml = `<ofd:Page xmlns:ofd="http://www.ofdspec.org/2016">
      <ofd:Area><ofd:PhysicalBox>0 0 210 297</ofd:PhysicalBox></ofd:Area>
      <ofd:Content>${layer.replace('$attrs', attributes)}</ofd:Content></ofd:Page>`
    const [doc] = await parse(await createResourcePathFixture({ pageXml }))
    const [page] = renderOfd(800, doc)
    expect(page.querySelectorAll('img')).toHaveLength(visible ? 1 : 0)
    if (visible) expect(page.querySelector('img')?.getAttribute('src')).toBe(doc.multiMediaResObj['20'].img)
  })

  it('rejects a lookalike namespace on the OFD root even with the ofd prefix', async () => {
    const bytes = await createResourcePathFixture({ namespace: 'http://www.ofdspec.org/foreign' })
    await expect(parse(bytes)).rejects.toThrow('OFD.xml')
  })

  it('rejects a missing required page with its resource path instead of an async TypeError', async () => {
    await expect(parse(await createResourcePathFixture({ missingPage: true }))).rejects.toThrow(
      'OFD XML resource not found: Doc_0/Pages/Page_0/Content.xml'
    )
  })

  it('settles a malformed XML parse failure instead of leaving the document pending', async () => {
    await expect(parse(await createResourcePathFixture({ malformedPage: true }))).rejects.toThrow(
      'OFD XML parse failed (Doc_0/Pages/Page_0/Content.xml)'
    )
  })

  it.each([
    ['page.dat', 'JBIG2'],
    ['page.Jbig2', ''],
    ['page.jb2', ''],
    ['page.dat', 'GBIG2'],
  ])('loads a JBIG2 page by file name or declared format (%s, %s)', async (media, imageFormat) => {
    // A sequential file with one 3 x 2 page and a black default pixel.
    const imageBytes = Uint8Array.of(
      0x97, 0x4a, 0x42, 0x32, 13, 10, 26, 10, 1, 0, 0, 0, 1,
      0, 0, 0, 1, 48, 0, 1, 0, 0, 0, 19,
      0, 0, 0, 3, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0,
      0, 0, 0, 2, 49, 0, 1, 0, 0, 0, 0,
      0, 0, 0, 3, 51, 0, 0, 0, 0, 0, 0
    )
    const [doc] = await parse(await createResourcePathFixture({ media, imageFormat, imageBytes }))
    const resource = doc.multiMediaResObj['20']
    expect(resource.width).toBe(3)
    expect(resource.height).toBe(2)
    expect(Array.from(resource.img)).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('settles a corrupt JBIG2 decode instead of leaving the document pending', async () => {
    await expect(
      parse(
        await createResourcePathFixture({ media: 'broken.jb2', imageBytes: Uint8Array.of(0, 1, 2) })
      )
    ).rejects.toThrow()
  })
})
