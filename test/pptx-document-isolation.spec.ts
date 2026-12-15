import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import processPptx from '../packages/renderers/pptx/src/engine/process.js'
import { PresentationParts, readXmlFile } from '../packages/renderers/pptx/src/engine/support/package-parts'
import { imageDimensions } from '../packages/renderers/pptx/src/engine/support/image-resource'

const require = createRequire(new URL('../packages/renderers/pptx/package.json', import.meta.url))
const JSZip = require('jszip')
const rel = (role: string, target: string) =>
  '<Relationship Id="r' + role + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' +
  role + '" Target="' + target + '"/>'

async function deck(face: string, color = '0055AA') {
  const zip = new JSZip()
  const parts = [1, 4, 9]
  zip.file('[Content_Types].xml', '<Types>' + parts.map(n =>
    '<Override PartName="/ppt/slides/slide' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
  ).join('') + '</Types>')
  zip.file('ppt/presentation.xml', '<p:presentation><p:sldSz cx="9144000" cy="6858000"/></p:presentation>')
  for (const n of parts) {
    zip.file('ppt/slides/slide' + n + '.xml', '<p:sld><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2"/><p:nvSpPr/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="1800"><a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill>' +
      '<a:latin typeface="' + face + '"/></a:rPr><a:t>Example</a:t></a:r></a:p></p:txBody>' +
      '</p:sp><p:pic><p:nvPicPr><p:cNvPr id="3"/></p:nvPicPr><p:blipFill><a:blip r:embed="rimage"/></p:blipFill>' +
      '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="95250" cy="95250"/></a:xfrm></p:spPr></p:pic></p:spTree></p:cSld></p:sld>')
    zip.file('ppt/slides/_rels/slide' + n + '.xml.rels', '<Relationships>' + rel('slideLayout', '../slideLayouts/layout.xml') +
      rel('image', '../media/icon.png') + '</Relationships>')
  }
  zip.file('ppt/slideLayouts/layout.xml', '<p:sldLayout><p:cSld><p:spTree/></p:cSld></p:sldLayout>')
  zip.file('ppt/slideLayouts/_rels/layout.xml.rels', '<Relationships>' + rel('slideMaster', '../slideMasters/master.xml') + '</Relationships>')
  zip.file('ppt/slideMasters/master.xml', '<p:sldMaster><p:cSld><p:spTree/></p:cSld></p:sldMaster>')
  zip.file('ppt/slideMasters/_rels/master.xml.rels', '<Relationships>' + rel('theme', '../theme/shared.xml') + '</Relationships>')
  zip.file('ppt/theme/shared.xml', '<a:theme><a:themeElements/></a:theme>')
  zip.file('ppt/media/icon.png', new Uint8Array([137, 80, 78, 71]))
  return zip.generateAsync({ type: 'arraybuffer' })
}

async function render(bytes: ArrayBuffer, width = 0, options: object = {}) {
  const messages: any[] = []
  let handler!: (data: object) => Promise<void>
  processPptx((callback: typeof handler) => { handler = callback }, (m: unknown) => messages.push(m))
  await handler({ type: 'processPPTX', data: bytes, options: { themeProcess: true, incSlide: { width }, ...options } })
  expect(messages.filter(m => ['ERROR', 'slide-error'].includes(m.type))).toEqual([])
  return {
    slides: messages.filter(m => m.type === 'slide'),
    assets: messages.filter(m => m.type === 'media').map(m => m.data),
    size: messages.find(m => m.type === 'slideSize').data,
    css: messages.find(m => m.type === 'globalCSS').data,
    charts: messages.find(m => m.type === 'ExecutionTime').charts,
  }
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('keeps a picture background below foreground animations regardless of XML child order', async () => {
  const zip = await JSZip.loadAsync(await deck('Example'))
  const path = 'ppt/slides/slide1.xml'
  const background = '<p:bg><p:bgPr><a:blipFill><a:blip r:embed="rimage"/><a:stretch/></a:blipFill></p:bgPr></p:bg>'
  zip.file(path, (await zip.file(path).async('string')).replace('<p:cSld>', '<p:cSld>' + background))
  const { slides } = await render(await zip.generateAsync({ type: 'arraybuffer' }))
  const style = slides[0].data.match(/class='slide-background [^']+' style='([^']+)'/)[1]
  expect(style).toContain('background: url(data:image/png')
  expect(style.match(/z-index:\s*\d+/g)).toEqual(['z-index:0'])
})

it('resolves both same-tag duotone stops and retains independent picture alpha', async () => {
  const zip = await JSZip.loadAsync(await deck('Example'))
  const path = 'ppt/slides/slide1.xml'
  const stops = '<a:duotone><a:srgbClr val="FF0000"/><a:srgbClr val="0000FF"/></a:duotone>'
  const picture = '<a:blip r:embed="rimage">' + stops + '<a:alphaModFix amt="50000"/></a:blip>'
  zip.file(path, (await zip.file(path).async('string')).replace('<a:blip r:embed="rimage"/>', picture))
  const { slides } = await render(await zip.generateAsync({ type: 'arraybuffer' }))
  expect(slides[0].data).toContain('<feFuncR type="table" tableValues="1 0"/>')
  expect(slides[0].data).toContain('<feFuncB type="table" tableValues="0 1"/>')
  expect(slides[0].data).toContain('opacity:0.5;filter:url(#')
  expect(slides[1].data).not.toContain('feFuncR')
})

describe('PPTX per-document resources', () => {
  it('shares the ZIP, reads only selected pages for a cover and never loads its video', async () => {
    const zip = await JSZip.loadAsync(await deck('Cover'))
    const path = 'ppt/slides/slide1.xml'
    const relations = 'ppt/slides/_rels/slide1.xml.rels'
    const xml = (await zip.file(path).async('string'))
      .replace('</p:nvPicPr>', '<p:nvPr><a:videoFile r:link="rvideo"/></p:nvPr></p:nvPicPr>')
      .replace('Example', 'A &amp; B')
    zip.file(path, xml)
    zip.file(relations, (await zip.file(relations).async('string'))
      .replace('</Relationships>', rel('video', '../media/movie.mp4') + '</Relationships>'))
    zip.file('ppt/media/movie.mp4', new Uint8Array([0, 1, 2, 3]))
    const data = await zip.generateAsync({ type: 'arraybuffer' })
    const proto = Object.getPrototypeOf(zip.file(path))
    const read = proto.async
    const calls: string[] = []
    vi.spyOn(proto, 'async').mockImplementation(function (this: { name: string }, ...args) {
      calls.push(this.name)
      return read.apply(this, args)
    })
    const load = vi.spyOn(JSZip, 'loadAsync')
    let send!: (request: object) => Promise<void>
    const messages: any[] = []
    processPptx((handler: typeof send) => { send = handler }, (reply: unknown) => messages.push(reply))
    const replies = (id: number, type: string) => messages.filter(m => m.requestId === id && m.type === type)
    await send({ type: 'openPPTX', requestId: 1, data })
    expect(replies(1, 'metadata')[0].data).toMatchObject({ slideCount: 3, slideDimensions: { width: 960, height: 720 } })
    expect(calls.filter(p => p.startsWith('ppt/slides/'))).toEqual([])
    await send({ type: 'processPPTX', requestId: 2, options: { slides: [1], mediaProcess: false } })
    expect(replies(2, 'slide').map(m => m.slide_num)).toEqual([1])
    expect(calls.filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p))).toEqual([path])
    expect(calls).not.toContain('ppt/media/movie.mp4')
    await send({ type: 'outline', requestId: 3 })
    expect(replies(3, 'outline')[0].data.map((x: any) => x.title)).toEqual(['A & B', 'Example', 'Example'])
    expect(calls).not.toContain('ppt/media/movie.mp4')
    await Promise.all([
      send({ type: 'processPPTX', requestId: 4, options: { slides: [3, 1, 1], mediaProcess: true } }),
      send({ type: 'processPPTX', requestId: 5, options: { slides: [2] } }),
    ])
    expect(replies(4, 'slide').map(m => m.file_name)).toEqual(['slide1', 'slide9'])
    expect(replies(5, 'slide').map(m => m.file_name)).toEqual(['slide4'])
    for (const part of [path, relations, 'ppt/slides/slide4.xml', 'ppt/slides/slide9.xml']) {
      expect(calls.filter(p => p === part), part).toHaveLength(1)
    }
    expect(calls.filter(p => p === 'ppt/media/movie.mp4')).toHaveLength(1)
    expect(load).toHaveBeenCalledOnce()
    await send({ type: 'processPPTX', requestId: 6, options: { slides: [0] } })
    expect(replies(6, 'ERROR')[0].data.code).toBe('PPTX_MISSING_SLIDE')
  })

  it.each([
    ['SimSun', 'Songti SC', '&#x2022;', 8226],
    ['等线', 'PingFang SC', '&#8226;', 8226],
    ['黑体', 'Heiti SC', '•', 8226],
    ['KaiTi', 'STKaiti', '&#x1F539;', 128313],
    ['仿宋', 'STFangsong', '&amp;', 38],
  ] as const)('maps %s without reducing normal text weight or truncating bullets', async (face, replacement, bullet, cp) => {
    const zip = await JSZip.loadAsync(await deck(face))
    const path = 'ppt/slides/slide1.xml'
    zip.file(path, (await zip.file(path).async('string')).replace('<a:p>', '<a:p><a:pPr><a:buChar char="' + bullet + '"/></a:pPr>'))
    const { slides, css } = await render(await zip.generateAsync({ type: 'arraybuffer' }), 0, { slides: [1] })
    expect(slides).toHaveLength(1)
    expect(slides[0].data).toContain('&#' + cp + ';')
    expect(slides[0].data + css).toContain(replacement)
    expect(css).toMatch(/font-weight:\s*400;/)
    expect(css).not.toMatch(/font-weight:\s*100;/)
  })

  it('resolves shape and text jumps in deck order and never links to package XML', async () => {
    const zip = await JSZip.loadAsync(await deck('Links'))
    const path = 'ppt/slides/slide4.xml'
    const rels = 'ppt/slides/_rels/slide4.xml.rels'
    const go = '<a:hlinkClick r:id="rslide" action="ppaction://hlinksldjump"/>'
    const run = (tag: string) => '<a:r><a:rPr>' + tag + '</a:rPr><a:t>Jump</a:t></a:r>'
    const jumps = ['previousslide', 'firstslide', 'lastslide', 'nextslide'].map(name =>
      run('<a:hlinkClick action="ppaction://hlinkshowjump?jump=' + name + '"/>')).join('')
    zip.file(path, (await zip.file(path).async('string'))
      .replace('<p:cNvPr id="2"/>', '<p:cNvPr id="2">' + go + '</p:cNvPr>')
      .replace('</a:p>', run(go) + jumps + run('<a:hlinkClick r:id="rhyperlink"/>') + '</a:p>'))
    zip.file(rels, (await zip.file(rels).async('string')).replace('</Relationships>',
      rel('slide', 'slide9.xml') + rel('hyperlink', 'https://example.org/').replace('/>', ' TargetMode="External"/>') + '</Relationships>'))
    const bytes = await zip.generateAsync({ type: 'arraybuffer' })
    const read = async (options = {}) => (await render(bytes, 0, { slides: [2], ...options })).slides[0].data
    const normal = await read()
    expect(normal).toContain("href='https://example.org/'")
    expect(normal).not.toContain('slide9.xml')
    const targets = (s: string) => [...s.matchAll(/data-pptx-slide-link='(\d+)'/g)].map(m => Number(m[1]))
    expect(targets(normal)).toEqual([3, 3, 1, 1, 3, 3])
    const blocked = await read({ externalLinkPolicy: 'block' })
    expect(targets(blocked)).toEqual(targets(normal))
    expect(blocked).not.toContain('href=')
    expect(await read({ interactive: false })).not.toMatch(/href=|data-pptx-slide-link|tabindex=/)
  })

  it('transfers only paired model data, keeps the authored poster and shares transition audio', async () => {
    const zip = await JSZip.loadAsync(await deck('Model'))
    const choice = '<mc:AlternateContent><mc:Choice Requires="am3d"><p:graphicFrame><a:graphic>' +
      '<a:graphicData uri="http://schemas.microsoft.com/office/drawing/2017/model3d">' +
      '<am3d:model3d r:embed="rmodel3d"><am3d:trans><am3d:rot ay="5400000"/></am3d:trans>' +
      '<am3d:ambientLight><am3d:clr><a:scrgbClr r="50000" g="50000" b="50000"/></am3d:clr>' +
      '<am3d:illuminance n="0" d="1"/></am3d:ambientLight>' +
      ('<am3d:ptLight><am3d:clr><a:scrgbClr r="100000" g="75000" b="50000"/></am3d:clr>' +
      '<am3d:intensity n="5" d="2"/><am3d:pos x="-36000000" y="0" z="18000000"/></am3d:ptLight>').repeat(6) +
      '</am3d:model3d>' +
      '</a:graphicData></a:graphic></p:graphicFrame></mc:Choice><mc:Fallback>'
    for (const n of [1, 4, 9]) {
      const path = 'ppt/slides/slide' + n + '.xml'
      const rels = 'ppt/slides/_rels/slide' + n + '.xml.rels'
      const audio = n === 9 ? '<p:endSnd/>' : '<p:stSnd loop="1"><p:snd r:embed="raudio"/></p:stSnd>'
      const transition = '<p:transition><p:fade/><p:sndAc>' + audio + '</p:sndAc></p:transition>'
      // A stale compatibility picture can have different slide coordinates
      // from the model frame. Exercise a missing and a corrupt frame too.
      const transform = n === 4 ? '' : '<p:xfrm><a:off x="-95250" y="285750"/>' +
        '<a:ext cx="190500" cy="' + (n === 1 ? '381000' : '0') + '"/></p:xfrm>'
      zip.file(path, (await zip.file(path).async('string'))
        .replace('<p:pic>', choice.replace('<a:graphic>', transform + '<a:graphic>') + '<p:pic>')
        .replace('</p:pic>', '</p:pic></mc:Fallback></mc:AlternateContent>')
        .replace('</p:sld>', transition + '</p:sld>'))
      zip.file(rels, (await zip.file(rels).async('string')).replace('</Relationships>',
        '<Relationship Id="rmodel3d" Type="http://schemas.microsoft.com/office/2017/06/relationships/model3d" ' +
        'Target="../media/object.glb"/>' + rel('audio', '../media/cue.wav') + '</Relationships>'))
    }
    zip.file('ppt/media/object.glb', new Uint8Array([1, 2, 3, 4]))
    zip.file('ppt/media/cue.wav', new Uint8Array([4, 5, 6]))
    const run = async (options = {}) => render(await zip.generateAsync({ type: 'arraybuffer' }), 0, {
      mediaProcess: true, ...options,
    })
    const plain = await run()
    expect(plain.assets.map(a => a.kind)).toEqual(['audio'])
    const sound = { id: plain.assets[0].id, loop: true }
    expect(plain.slides.map(s => s.playback.sound)).toEqual([sound, sound, { stop: true }])
    for (const n of [4, 9]) {
      const path = 'ppt/slides/slide' + n + '.xml'
      zip.file(path, (await zip.file(path).async('string')).replace('<p:fade/>', '<p159:morph option="byObject"/>'))
    }
    const paired = await run()
    expect(paired.assets.map(a => a.kind)).toEqual(['audio', 'model'])
    expect(paired.slides.map(slide => slide.data.match(/data-pptx-model='[^']+'[^>]*?style='([^']+)'/)[1])).toEqual([
      expect.stringContaining('top:30px; left:-10px;width:20px; height:40px;'),
      expect.stringContaining('top:0px; left:0px;width:10px; height:10px;'),
      expect.stringContaining('top:0px; left:0px;width:10px; height:10px;'),
    ])
    for (const slide of paired.slides) {
      expect(slide.data).toContain(paired.assets[1].id)
      expect(slide.data).toContain('data:image/png')
      const pose = JSON.parse(slide.data.match(/data-pptx-pose='([^']+)'/)[1].replaceAll('&quot;', '"'))
      expect(pose.lamps).toHaveLength(5)
      expect(pose.lamps[0]).toEqual({ color: [0.5, 0.5, 0.5], intensity: 0 })
      expect(pose.lamps[1]).toEqual({ color: [1, 0.75, 0.5], intensity: 2.5, position: [-1, 0, 0.5] })
    }
    expect((await run({ mediaProcess: false })).assets).toEqual([])
    expect((await run({ playback: { transitions: false } })).assets).toEqual([])

    // A same-slide track needs only its own model even with Morph disabled.
    const path = 'ppt/slides/slide1.xml'
    const xml = await zip.file(path).async('string')
    const timeline = (id: number) => '<p:timing><p:tnLst><p:seq><p:cTn nodeType="mainSeq"><p:childTnLst>' +
      '<p:par><p:cTn nodeType="clickEffect"><p:childTnLst><p:anim valueType="num" from="0" to="360">' +
      '<p:cBhvr><p:cTn dur="1000"/><p:tgtEl><p:spTgt spid="' + id + '"/></p:tgtEl>' +
      '<p:attrNameLst><p:attrName>3d.object.rotation.y</p:attrName></p:attrNameLst></p:cBhvr></p:anim>' +
      '</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:seq></p:tnLst></p:timing>'
    const noTransitions = { playback: { transitions: false } }
    zip.file(path, xml.replace('</p:sld>', timeline(2) + '</p:sld>'))
    expect((await run(noTransitions)).assets).toEqual([])
    zip.file(path, xml.replace('</p:sld>', timeline(3) + '</p:sld>'))
    const animated = await run(noTransitions)
    expect(animated.assets.map(a => a.kind)).toEqual(['model'])
    expect(animated.slides[0].data).toContain("data-pptx-playback-id='3'")
    expect((await run({ playback: { transitions: false, animations: false } })).assets).toEqual([])
    expect((await run({ ...noTransitions, mediaProcess: false })).assets).toEqual([])
  })

  it.each(['right', 'down', 'left', 'up'])('renders a %s arrow callout with a single explicit guide', async direction => {
    const zip = await JSZip.loadAsync(await deck('Shapes'))
    const path = 'ppt/slides/slide1.xml'
    const xml = await zip.file(path)!.async('string')
    const geometry = '<a:prstGeom prst="' + direction + 'ArrowCallout"><a:avLst>' +
      '<a:gd name="adj4" fmla="val 42000"/></a:avLst></a:prstGeom>'
    zip.file(path, xml.replace('<a:prstGeom prst="rect"/>', geometry))
    const { slides } = await render(await zip.generateAsync({ type: 'arraybuffer' }))
    const outline = slides[0].data.match(/<path d='([^']+)'/)?.[1]
    expect(outline).not.toMatch(/NaN|Infinity/)
    expect(outline).toContain(direction === 'right' || direction === 'down' ? '42' : '58')
    expect(outline).toContain(({ right: '100,50', down: '50,100', left: '0,50', up: '50,0' })[direction])
  })

  it('preserves opacity while applying a hue multiplier', async () => {
    const zip = await JSZip.loadAsync(await deck('Color'))
    const path = 'ppt/slides/slide1.xml'
    const xml = await zip.file(path)!.async('string')
    zip.file(path, xml.replace('<a:srgbClr val="0055AA"/>',
      '<a:srgbClr val="00FF00"><a:alpha val="50000"/><a:hueMod val="50000"/></a:srgbClr>'))
    const result = await render(await zip.generateAsync({ type: 'arraybuffer' }))
    expect(result.css.toLowerCase()).toContain('#ffff0080')
  })

  it('uses an explicit invisible SVG stroke for a no-fill outline', async () => {
    const zip = await JSZip.loadAsync(await deck('Border'))
    const path = 'ppt/slides/slide1.xml'
    const xml = await zip.file(path)!.async('string')
    zip.file(path, xml.replace('</p:spPr>', '<a:ln><a:noFill/></a:ln></p:spPr>'))
    const { slides } = await render(await zip.generateAsync({ type: 'arraybuffer' }))
    expect(slides[0].data).toContain("stroke='none' stroke-width='0' stroke-dasharray='none'")
    expect(slides[0].data).not.toContain("stroke='undefined'")
  })

  it('keeps literal diagram text and attributes and resets order for each part', async () => {
    const zip = new JSZip()
    zip.file('drawing.xml', '<dsp:drawing><dsp:sp name="dsp:literal"><a:t>dsp:value</a:t></dsp:sp></dsp:drawing>')
    const diagram = await readXmlFile(zip, 'drawing.xml', { diagram: true })
    const ordinary = await readXmlFile(zip, 'drawing.xml')
    const node = diagram['p:drawing']['p:sp']
    expect(node['a:t']).toBe('dsp:value')
    expect(node.attrs.name).toBe('dsp:literal')
    expect(ordinary['dsp:drawing']['dsp:sp'].attrs.order).toBe(node.attrs.order)
  })

  it('honours relationship order and appends unreferenced local slides in their original order', async () => {
    const zip = await JSZip.loadAsync(await deck('Order'))
    zip.file('ppt/presentation.xml', '<p:presentation><p:sldIdLst><p:sldId r:id="s9"/><p:sldId r:id="s1"/>' +
      '<p:sldId r:id="external"/></p:sldIdLst></p:presentation>')
    zip.file('ppt/_rels/presentation.xml.rels', '<Relationships>' +
      '<Relationship Id="s1" Type="slide" Target="/ppt/slides/slide1.xml"/>' +
      '<Relationship Id="s9" Type="slide" Target="./slides/slide9.xml"/>' +
      '<Relationship Id="external" TargetMode="External" Type="slide" Target="slides/slide1.xml"/>' +
      '</Relationships>')
    const parts = new PresentationParts(zip)
    expect(await parts.slideOrder()).toEqual([9, 1, 4].map(n => 'ppt/slides/slide' + n + '.xml'))
    for (let i = 0; i < 64; i++) await parts.layer('ppt/layout' + i + '.xml', 'p:sldLayout')
    expect(parts.layers.size).toBeLessThanOrEqual(32)
  })

  it('closes a decoded pattern bitmap immediately after reading its dimensions', async () => {
    const close = vi.fn()
    vi.stubGlobal('createImageBitmap', async () => ({ width: 42, height: 27, close }))
    expect(await imageDimensions('data:image/png;base64,AA==')).toEqual([42, 27])
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('isolates simultaneous options, generated styles and chart snapshots', async () => {
    vi.stubGlobal('self', { postMessage: vi.fn() })
    const [a, b] = await Promise.all([deck('FixtureAlpha', '112233'), deck('FixtureBeta', '665544')])
    const [left, right] = await Promise.all([render(a, 10), render(b, 80)])
    expect([left.size.width, right.size.width]).toEqual([970, 1040])
    expect(left.slides[0].data).toContain('FixtureAlpha')
    expect(right.slides[0].data).toContain('FixtureBeta')
    expect(left.css).toContain('#112233')
    expect(left.css).not.toContain('#665544')
    expect(right.css).toContain('#665544')
    expect(right.css).not.toContain('#112233')
    expect(left.charts).not.toBe(right.charts)
    const again = await render(a, 10)
    expect(again.slides).toEqual(left.slides)
    expect(again.css).toBe(left.css)
  })

  it('reads shared parts once and preserves sparse part order', async () => {
    vi.stubGlobal('self', { postMessage: vi.fn() })
    const bytes = await deck('SharedLayout')
    const proto = Object.getPrototypeOf(new JSZip().file('test', '').file('test'))
    const read = proto.async
    const calls = new Map<string, number>()
    vi.spyOn(proto, 'async').mockImplementation(function (this: { name: string }, ...args) {
      calls.set(this.name, (calls.get(this.name) ?? 0) + 1)
      return read.apply(this, args)
    })
    const { slides } = await render(bytes)
    expect(slides.map(m => [m.slide_num, m.file_name])).toEqual([[1, 'slide1'], [2, 'slide4'], [3, 'slide9']])
    for (const path of ['ppt/presentation.xml', 'ppt/slideLayouts/layout.xml', 'ppt/slideMasters/master.xml',
      'ppt/theme/shared.xml', 'ppt/media/icon.png']) {
      expect(calls.get(path), path).toBe(1)
    }
  })
})
