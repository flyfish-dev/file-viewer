import { describe, expect, it } from 'vitest'
import { getSlidePlayback } from '../packages/renderers/pptx/src/engine/support/playback-timing.js'
import { getEmbeddedMedia } from '../packages/renderers/pptx/src/engine/support/media-resource.js'
import { parse } from '../packages/renderers/pptx/src/engine/support/txml.js'
import { sampleModelTrack } from '../packages/renderers/pptx/src/playback-model-timeline'
import type { ModelTrack } from '../packages/renderers/pptx/src/playback-types'

const model = (xml: string) => parse(xml, { simplify: true, keepWhitespace: true })
const target = (id: string, child = '') => `<p:tgtEl><p:spTgt spid="${id}">${child}</p:spTgt></p:tgtEl>`
const property = (name: string) => `<p:attrNameLst><p:attrName>${name}</p:attrName></p:attrNameLst>`
const behavior = (id: string, dur: number, name = '', child = '') =>
  `<p:cBhvr><p:cTn dur="${dur}" fill="hold"/>${target(id, child)}${name ? property(name) : ''}</p:cBhvr>`
const set = (id: string, visible: boolean, child = '') =>
  `<p:set>${behavior(id, 1, 'style.visibility', child)}<p:to><p:strVal val="${visible ? 'visible' : 'hidden'}"/></p:to></p:set>`
const fade = (id: string, duration: number) =>
  `<p:animEffect transition="in" filter="fade">${behavior(id, duration)}</p:animEffect>`
const par = (nodes: string, attrs = '', start = '') =>
  `<p:par><p:cTn ${attrs}>${start}<p:childTnLst>${nodes}</p:childTnLst></p:cTn></p:par>`
const start = (delay: string) => `<p:stCondLst><p:cond delay="${delay}"/></p:stCondLst>`
const timeline = (nodes: string, attrs = '') =>
  `<p:timing><p:tnLst>${par(`<p:seq><p:cTn id="2" nodeType="mainSeq" ${attrs}><p:childTnLst>${nodes}</p:childTnLst></p:cTn></p:seq>`, 'nodeType="tmRoot"')}</p:tnLst></p:timing>`
const slide = (body: string) => model(`<p:sld>${body}</p:sld>`)

describe('PPTX slideshow timing', () => {
  it('retains authored 3D curves, including whole turns, overshoot, object and view axes', () => {
    const curve = (name: string, points: number[]) =>
      '<p:anim valueType="num">' + behavior('4', 2000, name) + '<p:tavLst>' +
      points.map((value, i) => '<p:tav tm="' + Math.round(100000 * i / (points.length - 1)) +
        '"><p:val><p:fltVal val="' + value + '"/></p:val></p:tav>').join('') + '</p:tavLst></p:anim>'
    const xml = slide(timeline(par(
      curve('3d.object.rotation.y', [0, -3, 180, 363, 360]) +
      curve('3d.view.rotation.x', [0, 15, 0, -15, 0]) +
      curve('3d.object.translation.y', [0, .5, 0]) +
      curve('3d.object.scale.y', [1, .9, 1]) +
      curve('3d.object.scale.z', Array.from({length: 121}, (_, i) => 1 + i / 120)),
      'nodeType="clickEffect" repeatCount="3000" autoRev="1"')))
    const step = getSlidePlayback(xml, { speed: 2, transitions: false })?.steps?.[0]
    expect(step?.duration).toBe(6000)
    const tracks = step!.actions as ModelTrack[]
    expect(tracks).toHaveLength(5)
    expect(tracks.every(track => track.kind === 'model')).toBe(true)
    expect([0, .25, .5, .75, 1].map(t => sampleModelTrack(tracks[0], t))).toEqual([0, -3, 180, 363, 360])
    expect(sampleModelTrack(tracks[1], .625)).toBeCloseTo(-7.5)
    expect(sampleModelTrack(tracks[2], .25)).toBeCloseTo(.25)
    expect(sampleModelTrack({ ...tracks[3], discrete: true }, .75)).toBeCloseTo(.9)
    expect(sampleModelTrack(tracks[4], .5)).toBeCloseTo(1.5)
    expect(getSlidePlayback(xml, { animations: false })).toBeUndefined()
  })

  it('skips invalid or unbounded 3D channels without dropping valid siblings', () => {
    const track = (property: string, value: string) =>
      '<p:anim valueType="num" from="0" to="' + value + '">' + behavior('2', 400, property) + '</p:anim>'
    const bad = track('3d.object.rotation.x', 'Infinity') + track('3d.object.rotation.z', 'ppt_x') +
      track('3d.object.rotation.w', '1') + track('3d.object.scale.x', '1e10') +
      '<p:anim valueType="num">' + behavior('2', 200, '3d.view.rotation.x') + '<p:tavLst>' +
      '<p:tav tm="0"><p:val><p:fltVal val="1"/></p:val></p:tav>'.repeat(513) + '</p:tavLst></p:anim>'
    const item = getSlidePlayback(slide(timeline(par(bad + fade('3', 200), 'nodeType="clickEffect"'))))
    expect(item?.steps?.[0].actions.map(a => a.kind)).toEqual(['show'])
  })

  it('does not invent click steps from untriggered, held visibility states', () => {
    const early = set('10', true)
    const replacement = set('10', false) + set('11', true)
    expect(getSlidePlayback(slide(timeline(par(early) + par(replacement))))).toBeUndefined()
    const explicit = par(early, 'nodeType="clickEffect"') + par(replacement, '', start('indefinite'))
    expect(getSlidePlayback(slide(timeline(explicit)))?.steps?.map(step => step.actions.length)).toEqual([1, 2])
    expect(getSlidePlayback(slide(timeline(par(par(early, 'nodeType="clickEffect"')))))?.steps).toHaveLength(1)
  })

  it('preserves click groups, simultaneous actions, explicit delays and paragraph targets', () => {
    const xml = slide(timeline(
      par(
        par(par(set('0003', true) + fade('3', 300), 'nodeType="clickEffect"') +
          par(set('4', true, '<p:txEl><p:pRg st="1" end="3"/></p:txEl>'), 'nodeType="withEffect"'), 'nodeType="withGroup"') +
        par(par(set('5', false), 'nodeType="afterEffect"'), 'nodeType="afterGroup"', start('80')),
        '', start('indefinite'),
      ) +
      par(set('3', false), '', start('indefinite')),
    ))
    const original = JSON.stringify(xml)
    expect(getSlidePlayback(xml)?.steps).toEqual([
      {
        duration: 380,
        actions: [
          { id: '3', at: 0, duration: 300, kind: 'show', effect: 'fade' },
          { id: '4', at: 0, duration: 0, kind: 'show', paragraphs: [1, 3] },
          { id: '5', at: 380, duration: 0, kind: 'hide' },
        ],
      },
      { duration: 0, actions: [{ id: '3', at: 0, duration: 0, kind: 'hide' }] },
    ])
    expect(JSON.stringify(xml)).toBe(original)
  })

  it('starts authored onBegin sequences on slide entry and reads media cues', () => {
    const timed = par(
      par(set('4', true), 'nodeType="afterEffect"', start('25')) +
      par(`<p:cmd type="call" cmd="playFrom(0.25)">${behavior('5', 1)}</p:cmd>`, 'nodeType="afterEffect"'),
      '',
      '<p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst>',
    )
    expect(getSlidePlayback(slide(timeline(timed)))?.initial).toEqual({
      actions: [
        { id: '4', at: 25, duration: 0, kind: 'show' },
        { id: '5', at: 26, duration: 0, kind: 'play', from: 0.25 },
      ],
      duration: 26,
    })
  })

  it('resolves onEnd dependencies by timing-node identity', () => {
    const first = par(fade('3', 350), 'id="8" nodeType="clickEffect"')
    const cond = '<p:stCondLst><p:cond evt="onEnd" delay="75"><p:tn val="8"/></p:cond></p:stCondLst>'
    const next = par(set('3', false), 'nodeType="afterEffect"', cond)
    expect(getSlidePlayback(slide(timeline(par(first + next, '', start('indefinite')))))?.steps?.[0].actions[1])
      .toEqual({ id: '3', at: 425, duration: 0, kind: 'hide' })
  })

  it('keeps object triggers separate from the slide click sequence', () => {
    const click = (node: string) => `<p:stCondLst><p:cond evt="onClick" delay="0"><p:tgtEl>${node}</p:tgtEl></p:cond></p:stCondLst>`
    const nodes = par(set('3', true), '', click('<p:spTgt spid="3"/>')) +
      par(set('4', true), '', click('<p:sldTgt/>'))
    expect(getSlidePlayback(slide(timeline(nodes)))?.steps)
      .toEqual([{ duration: 0, actions: [{ id: '4', kind: 'show', at: 0, duration: 0 }] }])
    expect(getSlidePlayback(slide(timeline(nodes)))?.triggers)
      .toEqual([{ id: '3', steps: [{ duration: 0, actions: [{ id: '3', kind: 'show', at: 0, duration: 0 }] }] }])
  })

  it('accepts relative moves and text ranges while rejecting unknown functions and unbounded setters', () => {
    const move = (id: string, from: string) =>
      `<p:anim calcmode="lin" valueType="num">${behavior(id, 200, 'ppt_y')}<p:tavLst><p:tav tm="0"><p:val><p:strVal val="${from}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="#ppt_y"/></p:val></p:tav></p:tavLst></p:anim>`
    const nodes = par(
      move('3', '#ppt_y+.1') + move('4', '#ppt_y+sin(1)') +
      set('5', true, '<p:txEl><p:charRg st="0" end="2"/></p:txEl>') +
      par(set('7', false), 'repeatCount="indefinite"'),
      '', start('indefinite'),
    )
    expect(getSlidePlayback(slide(timeline(nodes)))?.steps?.[0].actions)
      .toEqual([
        { id: '3', at: 0, duration: 200, kind: 'move', x: 0, y: 0.1 },
        { id: '5', at: 0, duration: 0, kind: 'show', characters: [0, 2] },
      ])
    expect(getSlidePlayback(slide(timeline(nodes, 'repeatCount="indefinite"')))).toBeUndefined()
  })

  it('selects an authored transition, honors explicit milliseconds and keeps timed page advance opt-in', () => {
    const node = slide('<mc:AlternateContent><mc:Choice Requires="p14"><p:transition p14:dur="400" advTm="2000" advClick="0"><p:fade/></p:transition></mc:Choice><mc:Fallback><p:transition spd="fast"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>')
    expect(getSlidePlayback(node)).toMatchObject({ transition: { effect: 'fade', duration: 400 }, advanceOnClick: false })
    expect(getSlidePlayback(node)?.advanceAfter).toBeUndefined()
    expect(getSlidePlayback(node, { transitions: false, autoAdvance: true }))
      .toMatchObject({ transition: undefined, advanceAfter: 2000 })
    expect(getSlidePlayback(slide(timeline(par(set('3', true)))), { animations: false })).toBeUndefined()
  })
})

describe('PPTX package-local media', () => {
  const video = model('<p:nvPr><a:videoFile r:link="legacy"/><p:extLst><p:ext><p14:media r:embed="modern"/></p:ext></p:extLst></p:nvPr>')['p:nvPr']
  const entry = {}
  const zip = { file: (path: string) => path === 'ppt/media/video.bin' ? entry : null }
  const contentType = async () => 'video/mp4'

  it('prefers the modern embedded relationship and declared MIME over the extension', async () => {
    const resources = {
      legacy: { type: 'video', target: 'https://example.invalid/external.mp4', external: true },
      modern: { type: 'media', target: 'ppt/media/video.bin' },
    }
    expect(await getEmbeddedMedia(video, resources, zip, contentType))
      .toEqual({ target: 'ppt/media/video.bin', mimeType: 'video/mp4', kind: 'video', entry })
  })

  it('ignores missing, externally targeted and wrong-kind relationships', async () => {
    for (const resources of [
      {},
      { modern: { type: 'media', target: 'https://example.invalid/clip.mp4' } },
      { modern: { type: 'image', target: 'ppt/media/video.bin' } },
      { modern: { type: 'media', target: 'ppt/media/video.bin', external: true } },
    ]) expect(await getEmbeddedMedia(video, resources, zip, contentType)).toBeUndefined()
  })
})
