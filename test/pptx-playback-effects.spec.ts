import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { geometryFrames, geometryValue, motionFrames } from '../packages/renderers/pptx/src/playback-geometry'
import { revealFrames } from '../packages/renderers/pptx/src/playback-effects'
import { transitionFrames } from '../packages/renderers/pptx/src/playback-transitions'
import { PlaybackText } from '../packages/renderers/pptx/src/playback-text'
import { PptxShowAudio, PptxSlidePlayer } from '../packages/renderers/pptx/src/playback'
import { getSlidePlayback } from '../packages/renderers/pptx/src/engine/support/playback-timing.js'
import { parse } from '../packages/renderers/pptx/src/engine/support/txml.js'

const model = (body: string) => parse('<p:sld>' + body + '</p:sld>', { simplify: true, keepWhitespace: true })
const box = { width: 1000, height: 500, x: 300, y: 150, w: 200, h: 100 }
const base = { id: '2', duration: 400, at: 0 }
const target = '<p:tgtEl><p:spTgt spid="2"/></p:tgtEl>'
const start = (delay: string) => '<p:stCondLst><p:cond delay="' + delay + '"/></p:stCondLst>'
const behavior = (prop: string, attrs = '') =>
  '<p:cBhvr><p:cTn dur="400" fill="hold" ' + attrs + '/>' + target +
  '<p:attrNameLst><p:attrName>' + prop + '</p:attrName></p:attrNameLst></p:cBhvr>'
const group = (body: string, delay = 'indefinite') => '<p:par><p:cTn fill="hold">' + start(delay) +
  '<p:childTnLst>' + body + '</p:childTnLst></p:cTn></p:par>'
const timing = (main: string, extra = '') =>
  '<p:timing><p:tnLst><p:par><p:cTn nodeType="tmRoot"><p:childTnLst><p:seq>' +
  '<p:cTn nodeType="mainSeq" id="2"><p:childTnLst>' + main + '</p:childTnLst></p:cTn></p:seq>' +
  extra + '</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'

describe('PowerPoint paint fallbacks', () => {
  it('keeps the landing displacement for a relative bounce but releases a repeated absolute origin', () => {
    const axis = (from: string, to: string, delay: number) => '<p:anim valueType="num">' +
      behavior('ppt_y').replace('/>', '>' + start(String(delay)) + '</p:cTn>') +
      '<p:tavLst><p:tav tm="0"><p:val><p:strVal val="' + from + '"/></p:val></p:tav>' +
      '<p:tav tm="100000"><p:val><p:strVal val="' + to + '"/></p:val></p:tav></p:tavLst></p:anim>'
    const sequence = (origin: string, delay = 400, bounce = false) => getSlidePlayback(model(timing(group(
      '<p:par><p:cTn nodeType="clickEffect"><p:childTnLst>' +
      (bounce ? axis('ppt_y+0.25','ppt_y',0).replace('dur="400"', 'dur="400" autoRev="1"') :
        axis('ppt_y','ppt_y+0.25',0)) + axis(origin,'ppt_y-0.1',delay) +
      '</p:childTnLst></p:cTn></p:par>')))).steps[0].actions
    expect(sequence('ppt_y')[0].hold).toBe(true)
    expect(sequence('#ppt_y+0.25')[0].hold).toBeUndefined()
    const paused = sequence('#ppt_y+0.25', 935, true)
    expect(paused.map(({ at, duration }) => [at, duration])).toEqual([[0,400],[800,135],[935,400]])
    expect(paused[0].hold).toBeUndefined()
    expect(paused[1].hold).toBeUndefined()
    expect(paused[1].reverse).toBeUndefined()
    expect(paused[1].values.map(v => v.value)).toEqual(['#ppt_y+0.25','#ppt_y+0.25'])
    expect(sequence('ppt_y', 935, true)).toHaveLength(2)
    expect(sequence('#ppt_y+0.25', 250)).toHaveLength(2)
  })

  it('chains relative turns around the previous angle and respects an explicit origin', () => {
    const turn = (delay: number, by: number, from = '') => '<p:animRot by="' + by * 60000 + '" ' + from + '>' +
      behavior('r').replace('/>', '>' + start(String(delay)) + '</p:cTn>') + '</p:animRot>'
    const series = turn(0,25) + turn(400,-25) + turn(800,-25) + turn(1200,25) +
      turn(1600,20,'from="600000"') + turn(2000,10,'from="0"')
    const actions = getSlidePlayback(model(timing(group(series)))).steps[0].actions
    expect(actions.map(({ from, to }) => [from, to])).toEqual([
      [0,25], [25,0], [0,-25], [-25,0], [10,30], [0,10],
    ])
    // A held end angle also applies after a rest. The next turn in the
    // timeline can precede it in the XML. Overlaps cannot use a future pose.
    const rest = getSlidePlayback(model(timing(group(turn(500, -4) + turn(0, 2) + turn(900, 2))))).steps[0]
    expect(rest.actions.map(({ from, to }) => [from, to])).toEqual([[0,2], [2,-2], [-2,0]])
    const overlap = getSlidePlayback(model(timing(group(turn(0, 15) + turn(200, 10))))).steps[0]
    expect(overlap.actions[1]).toMatchObject({ from: 0, to: 10 })
  })

  it('restores the original colour after a finite highlight unless the track asks to hold', () => {
    const highlight = (fill: boolean) => '<p:anim calcmode="discrete" valueType="clr">' +
      behavior('style.color').replace('fill="hold"', fill ? 'fill="hold"' : '') +
      '<p:tavLst><p:tav tm="0"><p:val><p:clrVal><a:srgbClr val="A04523"/></p:clrVal></p:val></p:tav></p:tavLst></p:anim>'
    const play = getSlidePlayback(model(timing(group(highlight(false)) + group(highlight(true)))))
    expect(play.steps.map(s => s.actions[0].hold)).toEqual([undefined, true])
  })

  it('binds an animated shape background once, separately from letter iteration, by shape and build group', () => {
    const show = '<p:set>' + behavior('style.visibility') + '<p:to><p:strVal val="visible"/></p:to></p:set>'
    const step = (id: number) => group('<p:par><p:cTn nodeType="clickEffect" grpId="' + id +
      '"><p:iterate type="lt"><p:tmAbs val="50"/></p:iterate><p:childTnLst>' + show +
      '</p:childTnLst></p:cTn></p:par>')
    const xml = timing(step(3) + step(4)).replace('</p:timing>',
      '<p:bldLst><p:bldP spid="2" grpId="3" animBg="1"/><p:bldP spid="3" grpId="4" animBg="1"/></p:bldLst></p:timing>')
    const play = getSlidePlayback(model(xml))
    const { document } = new JSDOM('<div id="s"><svg data-pptx-playback-id="2"></svg>' +
      '<div data-pptx-playback-id="2"><div class="slide-prgrph"><span data-office-paragraph>AB</span></div></div></div>').window
    const player = new PptxSlidePlayer(document.getElementById('s')!, play)
    try {
      const steps = (player as unknown as { steps: { actions: { at: number; elements: Element[] }[] }[] }).steps
      const svg = document.querySelector('svg')!
      const times = steps.map(step => step.actions.filter(a => a.elements.includes(svg)).map(a => a.at))
      expect(times).toEqual([[0], []])
      expect(steps[0].actions.map(a => a.at)).toEqual([0, 50, 100])
      expect(steps[0].actions.flatMap(a => a.elements)).toHaveLength(3)
      expect(svg.hasAttribute('data-pptx-playback-hidden')).toBe(true)
    } finally { player.destroy() }
  })

  it('preserves a transient Flash Once and resolves only the actual empty Random Effects cue', () => {
    const effect = (preset: number, children: string) => getSlidePlayback(model(timing(group(
      '<p:par><p:cTn nodeType="clickEffect" presetClass="entr" presetID="' + preset + '">' +
      '<p:childTnLst>' + children + '</p:childTnLst></p:cTn></p:par>'))))?.steps?.[0]?.actions
    const show = '<p:set>' + behavior('style.visibility') + '<p:to><p:strVal val="visible"/></p:to></p:set>'
    const placeholder = '<p:anim to="" calcmode="lin" valueType="num">' +
      behavior('').replace('dur="400"', 'dur="1"') + '</p:anim>'
    expect(effect(24, show + placeholder)).toMatchObject([{ kind: 'show', effect: 'random', duration: 500 }])
    expect(effect(24, show)).toMatchObject([{ kind: 'show', duration: 0 }])
    expect(effect(11, show.replace(' fill="hold"', ''))).toMatchObject([
      { kind: 'show', at: 0 }, { kind: 'hide', at: 400 },
    ])
  })

  it('does not double-apply a transparency cue with an equivalent image filter', () => {
    const common = '<p:cTn dur="indefinite"/>' + target
    const standard = '<p:set><p:cBhvr>' + common + '<p:attrNameLst><p:attrName>style.opacity</p:attrName>' +
      '</p:attrNameLst></p:cBhvr><p:to><p:strVal val="0.5"/></p:to></p:set>'
    const legacy = '<p:animEffect filter="image" prLst="opacity: 0.5"><p:cBhvr rctx="IE">' +
      common + '</p:cBhvr></p:animEffect>'
    for (const contents of [standard, legacy, standard + legacy]) {
      const fx = '<p:par><p:cTn nodeType="clickEffect"><p:childTnLst>' + contents + '</p:childTnLst></p:cTn></p:par>'
      expect(getSlidePlayback(model(timing(group(fx)))).steps[0].actions).toEqual([
        { ...base, duration: 0, kind: 'paint', property: 'opacity', value: 0.5, hold: true },
      ])
    }
  })
})

describe('PowerPoint slide timers and independent media players', () => {
  it.each([
    ['blob:local', 400, 0, 1],
    ['blob:local', 60, 0, 0],
    ['blob:local', 400, 200, 0],
    ['https://example.invalid/movie.mp4', 400, 0, 0],
  ] as const)('prepares the local entry cue only (%s, %d ms transition, %d ms delay)', (src, delay, at, loads) => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="2">' +
      '<video controls preload="none" data-pptx-media-id="v" poster="data:image/png;base64,AA=="></video>' +
      '</div></section>')
    const root = dom.window.document.querySelector('section')!
    const video = root.querySelector('video')!
    let started = 0, prepared = 0
    Object.defineProperty(video, 'poster', {
      get() { throw new Error('A local poster must not require URL resolution') }
    })
    video.load = () => { prepared++ }
    video.play = async () => { started++ }
    video.src = src
    const player = new PptxSlidePlayer(root, {
      initial: { actions: [{ ...base, at, kind: 'play', duration: 0 }], duration: at },
    })
    player.start(delay)
    expect(prepared).toBe(loads)
    expect(video.preload).toBe(loads ? 'auto' : 'none')
    player.destroy()
    expect(video.preload).toBe('none')
    expect(root.querySelector('img')).toBeNull()
    expect(started).toBe(0)
    dom.window.close()
  })

  it.each(['idle', 'cancel', 'override', 'replace', 'manual', 'buffered', 'seeking'] as const)(
    'warms a selected blob only after the initial resource probe suspends (%s)', outcome => {
      const { window } = new JSDOM('<section><div data-pptx-playback-id="2">' +
        '<video controls preload="none" src="blob:movie" data-pptx-media-id="v" poster="data:image/png;base64,AA=="></video>' +
        '</div></section>')
      const root = window.document.querySelector('section')!
      const video = root.querySelector('video')!
      let busy = true, loads = 0
      Object.defineProperties(video, {
        networkState: { get: () => busy ? video.NETWORK_LOADING : video.NETWORK_IDLE },
        readyState: { get: () => !busy && outcome === 'buffered' ? video.HAVE_CURRENT_DATA : video.HAVE_NOTHING },
        paused: { get: () => busy || outcome !== 'manual' },
        seeking: { get: () => !busy && outcome === 'seeking' }
      })
      video.load = () => { loads++ }
      const player = new PptxSlidePlayer(root, {
        initial: { actions: [{ ...base, at: 0, kind: 'play', duration: 0 }], duration: 0 }
      })
      try {
        player.start(400)
        expect(loads).toBe(0)
        expect(video.preload).toBe('none')
        if (outcome === 'cancel') player.destroy()
        if (outcome === 'override') video.preload = 'metadata'
        if (outcome === 'replace') video.src = 'blob:changed'
        busy = false
        video.dispatchEvent(new window.Event('suspend'))
        video.dispatchEvent(new window.Event('suspend'))
        expect(loads).toBe(outcome === 'idle' ? 1 : 0)
        if (outcome === 'idle') expect(video.preload).toBe('auto')
        player.destroy()
        expect(video.preload).toBe(outcome === 'override' ? 'metadata' : 'none')
      } finally {
        window.close()
      }
    }
  )

  it.each(['playing', 'denied', 'leave', 'override'])('keeps an unfinished local load through play() and restores preload on %s', async outcome => {
    const { window } = new JSDOM('<section><div data-pptx-playback-id="2">' +
      '<video preload="none" controls data-pptx-media-id="v" poster="data:image/png;base64,AA=="></video>' +
      '</div></section>')
    const root = window.document.querySelector('section')!
    const video = root.querySelector('video')!
    const player = new PptxSlidePlayer(root, {
      initial: { actions: [{ ...base, kind: 'play', duration: 0 }], duration: 0 },
    })
    let due!: () => void, settle!: () => void
    Object.assign(window, { setTimeout(fn: () => void) { due = fn; return 1 } })
    video.src = 'blob:local'
    video.load = () => {}
    const requests: string[] = []
    video.play = () => new Promise<void>((resolve, reject) => {
      requests.push(video.preload)
      settle = () => outcome === 'denied' ? reject(new Error('Denied')) : resolve()
    })
    try {
      player.start(400)
      Object.defineProperty(video, 'readyState', { value: outcome === 'playing' ? 1 : 0 })
      due()
      expect(requests).toEqual(['auto'])
      expect(video.preload).toBe('auto')
      expect(root.querySelector('img')).toBeNull()
      if (outcome === 'leave') {
        player.destroy()
        expect(video.preload).toBe('none')
        video.preload = 'auto'
      }
      if (outcome === 'override') video.preload = 'metadata'
      settle()
      await Promise.resolve()
      expect(video.preload).toBe(outcome === 'leave' ? 'auto' : outcome === 'override' ? 'metadata' : 'none')
    } finally {
      player.destroy()
      window.close()
    }
  })

  it('keeps the poster for an embedded URL with surrounding whitespace and a mixed-case scheme', () => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="2">' +
      '<video data-pptx-media-id="v"></video></div></section>')
    const root = dom.window.document.querySelector('section')!
    const video = root.querySelector('video')!
    video.setAttribute('poster', '  DaTa:image/png;base64,AA==  ')
    const player = new PptxSlidePlayer(root, {
      initial: { actions: [{ ...base, kind: 'play', duration: 0 }], duration: 0 },
    })
    try {
      player.start(500)
      expect(root.querySelector('img')?.src).toBe(video.poster)
    } finally {
      player.destroy()
      dom.window.close()
    }
  })

  it('keeps one static poster until the initial video cue and removes it on interruption', async () => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="2">' +
      '<video controls playsinline data-pptx-media-id="v1" poster="data:image/png;base64,AA=="></video>' +
      '</div></section>')
    const root = dom.window.document.querySelector('section')!
    const video = root.querySelector('video')!
    let calls = 0
    video.play = async () => {
      expect(video.previousElementSibling).toBeNull()
      calls++
    }
    const player = new PptxSlidePlayer(root, {
      initial: { actions: [{ ...base, kind: 'play', from: 0, duration: 0 }], duration: 0 },
    })
    player.start(500)
    expect(root.querySelector('img')?.src).toEqual(video.poster)
    player.finish()
    expect(root.querySelector('img')).toBeNull()
    expect(calls).toBe(0)
    player.start(1)
    await new Promise(resolve => dom.window.setTimeout(resolve, 15))
    expect(calls).toBe(1)
    expect(root.querySelector('img')).toBeNull()
    player.destroy()
    expect(root.querySelector('video')).toBe(video)
    expect(video.controls).toBe(true)
    dom.window.close()
  })

  const action = '<p:cmd type="call" cmd="playFrom(0)">' + behavior('media') + '</p:cmd>'
  const media = '<p:video><p:cMediaNode vol="0"><p:cTn repeatCount="indefinite">' +
    start('indefinite') + '</p:cTn>' + target + '</p:cMediaNode></p:video>'

  it('starts a zero-delay group on entry, ignoring the indefinite media-node start condition', () => {
    const source = model(timing(group(group(action, '0'), '0'), media))
    const cue = getSlidePlayback(source)
    expect(cue.steps).toBeUndefined()
    expect(cue.initial.actions).toEqual([{ ...base, duration: 0, kind: 'play', volume: 0, loop: true, from: 0 }])
    expect(getSlidePlayback(source, { animations: false })).toBeUndefined()
  })

  const audioCue = (count: string) => getSlidePlayback(model(timing(group(group(action, '0'), '0'),
    media.replaceAll('p:video','p:audio').replace('vol="0"', `vol="20000" numSld="${count}" showWhenStopped="0"`))))

  it('reads the audio span and icon visibility without extending videos or invalid counts', () => {
    expect(audioCue('999').initial.actions[0]).toMatchObject({
      kind: 'play', volume: .2, loop: true, slides: 999, hideIcon: true
    })
    for (const count of ['1', '0', '-1', '1.5', '2e2', '4294967296']) {
      expect(audioCue(count).initial.actions[0].slides).toBeUndefined()
    }
    const video = media.replace('vol="0"', 'numSld="3" showWhenStopped="0"')
    const play = getSlidePlayback(model(timing(group(group(action, '0'), '0'), video))).initial.actions[0]
    expect(play.slides).toBeUndefined()
    expect(play.hideIcon).toBeUndefined()
  })

  it.each(['beyond', 'restart', 'exit'] as const)('keeps the same audio decoder through slide eviction until %s', reason => {
    const dom = new JSDOM('<main><section><div data-pptx-playback-id="2"><audio data-pptx-media-id="a1" controls></audio></div></section></main>')
    const overlay = dom.window.document.querySelector('main')!
    const root = overlay.querySelector('section')!
    const shape = root.querySelector('div')!
    const audio = root.querySelector('audio')!
    let playing=false, starts=0, pauses=0
    Object.defineProperty(audio, 'paused', { get: () => !playing })
    audio.play=async () => { playing=true; starts++ }
    audio.pause=() => { playing=false; pauses++ }
    const player = new PptxSlidePlayer(root,audioCue('3'))
    player.start(0)
    expect(playing).toBe(true)
    expect(shape.hasAttribute('data-pptx-playback-hidden')).toBe(true)
    const show = new PptxShowAudio(overlay)
    show.advance(2,3,player)
    player.destroy()
    expect(shape.hasAttribute('data-pptx-playback-hidden')).toBe(false)
    expect(shape.querySelector('audio')?.volume).toBe(1)
    expect(shape.querySelector('audio')?.loop).toBe(false)
    root.remove()
    show.advance(3,4,null)
    expect(audio.isConnected).toBe(true)
    expect(audio.loop).toBe(true)
    expect(audio.volume).toBe(.2)
    expect([playing,starts,pauses]).toEqual([true,1,0])
    if (reason==='exit') show.stop()
    else show.advance(4,reason==='beyond'?5:2,null)
    show.stop()
    expect([playing,starts,pauses]).toEqual([false,1,1])
    expect(audio.isConnected).toBe(false)
    dom.window.close()
  })

  it('does not turn a click-controlled video into autoplay', () => {
    const cue = getSlidePlayback(model(timing(group(action), media)))
    expect(cue.initial).toBeUndefined()
    expect(cue.steps).toHaveLength(1)
    expect(cue.steps[0].actions[0]).toMatchObject({ kind: 'play', volume: 0, loop: true })
  })

  it('limits commands to media controls, including interactive pause/resume', () => {
    const trigger = '<p:seq><p:cTn nodeType="interactiveSeq"><p:stCondLst><p:cond evt="onClick">' +
      target + '</p:cond></p:stCondLst><p:childTnLst>' + group(action.replace('playFrom(0)', 'togglePause')) +
      '</p:childTnLst></p:cTn></p:seq>'
    const cue = getSlidePlayback(model(timing(group(action.replace('playFrom(0)', 'open(1)')), trigger)))
    expect(cue.steps).toBeUndefined()
    expect(cue.triggers[0].steps[0].actions[0].kind).toEqual('togglePause')
  })

  it('scales effect timing without speeding up the media or the page timer', () => {
    const source = model(timing(group(action, '120'), media) +
      '<p:transition advTm="3000" p14:dur="400"><p:fade/></p:transition>')
    const cue = getSlidePlayback(source, { speed: 2, autoAdvance: true })
    expect(cue.initial.actions[0].at).toBe(60)
    expect(cue.transition.duration).toBe(200)
    expect(cue.advanceAfter).toBe(3000)
    expect(getSlidePlayback(source, { speed: 30 }).transition.duration).toBe(100)
    expect(getSlidePlayback(source, { speed: NaN }).transition.duration).toBe(400)
  })
})

describe('PPTX transform tracks', () => {
  it('preserves text emphasis and font-size multipliers on character ranges', () => {
    const selection = (key: string) => behavior(key).replace('spid="2"/>',
      'spid="2"><p:txEl><p:charRg st="1" end="4"/></p:txEl></p:spTgt>')
    const emphasis = (key: string, value: string) => '<p:set>' + selection(key) +
      '<p:to><p:strVal val="' + value + '"/></p:to></p:set>'
    const cue = getSlidePlayback(model(timing(group(
      '<p:anim to="1.5" calcmode="lin" valueType="num">' + selection('style.fontSize') + '</p:anim>' +
      emphasis('style.fontWeight', 'bold') + emphasis('style.fontStyle', 'italic') +
      emphasis('style.textDecorationUnderline', 'true') + emphasis('style.fontWeight', 'url(unsafe)'),
    ))))
    expect(cue.steps[0].actions).toMatchObject([
      { property: 'style.fontSize', characters: [1, 4], values: [{ value: 1 }, { value: 1.5 }] },
      { property: 'fontWeight', value: 'bold', hold: true },
      { property: 'fontStyle', value: 'italic' },
      { property: 'textDecorationLine', value: 'underline' },
    ])
  })

  it('animates an authored percentage against the original run font size', () => {
    const frames = geometryFrames({ ...base, kind: 'numeric', property: 'style.fontSize', values: [
      { offset: 0, value: 1 }, { offset: 1, value: 1.5 },
    ] }, { ...box, fontSize: 24 })
    expect(frames.map(f => f.fontSize)).toEqual(['24px', '36px'])
  })

  it('parses simultaneous rotation, percentage scale, themed color and a paced curve', () => {
    const actions = '<p:animRot by="5400000">' + behavior('r', 'autoRev="1" repeatCount="2000" accel="30000"') +
      '</p:animRot><p:animScale>' + behavior('ppt_w') + '<p:by x="125000" y="50000"/></p:animScale>' +
      '<p:animClr>' + behavior('style.color') + '<p:to><a:schemeClr val="accent1"/></p:to></p:animClr>' +
      '<p:animMotion origin="layout" path="M 0 0 C 0 0.5 1 0.5 1 0 E">' + behavior('ppt_x') + '</p:animMotion>'
    const cue = getSlidePlayback(model(timing(group(actions))), {}, () => '001AFF')
    expect(cue.steps[0].duration).toBe(1600)
    expect(cue.steps[0].actions).toMatchObject([
      { ...base, kind: 'rotate', from: 0, to: 90, reverse: true, repeat: 2, accelerate: .3 },
      { ...base, kind: 'scale', from: [1, 1], to: [1.25, .5] },
      { ...base, kind: 'color', property: 'color', to: '#001AFF' },
      { ...base, kind: 'motion', origin: 'layout' },
    ])
  })

  it('interprets the slide coordinate system and bounded arithmetic without evaluating document code', () => {
    expect(geometryValue('#ppt_y', box)).toBe(.3)
    expect(geometryValue('1+#ppt_h/2', box)).toBe(1.1)
    expect(geometryValue('0-#ppt_w/2', box)).toBe(-.1)
    expect(geometryValue('#ppt_y-sin(pi*$)/3', box, .5)).toBeCloseTo(.3 - 1 / 3)
    expect(geometryValue('#ppt_w*sin(2.5*pi*$)', box, 1)).toBeCloseTo(.2)
    for (const source of ['#ppt_x/0', 'window.alert(1)', '#ppt_y+url(x)', '2e999', '(', '1+2x', '1'.repeat(200)]) {
      expect(geometryValue(source, box)).toBeUndefined()
    }
  })

  it('keeps long, shallow motion paths playable on large slides without expanding straight segments', () => {
    const wide = { ...box, width: 3840, height: 2160 }
    const wave = 'c .1 .002 .2 .002 .3 0 c -.1 -.002 -.2 -.002 -.3 0 '
    const path = motionFrames('M 0 0 ' + wave.repeat(18) + 'E', wide, true)
    expect(path.at(-1)).toMatchObject({ offset: 1, translate: '0.000px 0.000px' })
    expect(path.some(frame => parseFloat(String(frame.translate).split(' ')[1]) > 3)).toBe(true)
    expect(path.length).toBeLessThanOrEqual(768)
    expect(motionFrames('M 0 0 C .25 0 .5 0 .75 0 Q .875 0 1 0 E', wide, true)).toHaveLength(3)
    const turn = motionFrames('M 0 0 C .2 0 .2 0 0 0 E', wide, true)
    expect(Math.max(...turn.map(frame => parseFloat(String(frame.translate))))).toBeCloseTo(576, 0)
    expect(motionFrames('M 0 0 C 0 .1 .1 .1 .1 E', wide, true)).toEqual([])
  })

  it('reads opacity from OOXML theme and RGB endpoints for shape and text animation', () => {
    const paint = (alpha: string) => '<p:animClr clrSpc="hsl">' + behavior('fillcolor') +
      '<p:from><a:schemeClr val="accent1"><a:alpha val="25000"/></a:schemeClr></p:from>' +
      '<p:to><a:srgbClr val="00ff00"><a:alpha val="' + alpha + '"/></a:srgbClr></p:to></p:animClr>'
    const action = (value: string) =>
      getSlidePlayback(model(timing(group(paint(value)))), {}, () => 'FF0000').steps[0].actions[0]
    expect(action('0')).toMatchObject({ from: 'rgba(255,0,0,0.25)', to: 'rgba(0,255,0,0)' })
    expect(action('75%').to).toBe('rgba(0,255,0,0.75)')
    expect(action('100000').to).toBe('#00ff00')
    expect(action('1);color:red').to).toBe('#00ff00')
  })

  it('paces motion in slide fractions even when horizontal and vertical pixel distances differ', () => {
    for (const [width, height] of [[1280, 720], [720, 1280], [960, 960]]) {
      const slide = { ...box, width, height }
      const loop = motionFrames('M 0 0 H .25 v .25 L 0 .25 Z', slide, true)
      expect(loop.map(f => f.offset)).toEqual([0, .25, .5, .75, 1])
      expect(loop[2].translate).toBe((width / 4).toFixed(3) + 'px ' + (height / 4).toFixed(3) + 'px')
      const parent = motionFrames('M .25 .25 L .55 .65 l 0 -.5', slide, false)
      expect(parent[1].offset).toBeCloseTo(.5, 6)
    }
  })

  it('moves the intact text run and outline together for simultaneous layout paths', () => {
    const dom = new JSDOM('<section><svg data-pptx-playback-id="2"></svg><div data-pptx-playback-id="2">' +
      '<div class="slide-prgrph"><span data-office-paragraph="0"><a>AV形</a></span></div></div></section>')
    const slide = dom.window.document.querySelector('section')!
    const text = slide.querySelector('a')!.firstChild!
    const targets: Element[] = []
    dom.window.Element.prototype.animate = function () {
      targets.push(this)
      return { cancel() {} } as Animation
    }
    const motion = { ...base, kind: 'motion' as const, origin: 'layout' as const, path: 'M 0 0 L .25 0 E',
      animateBackground: true, iterate: { type: 'lt' as const, delay: 0, backwards: false } }
    const player = new PptxSlidePlayer(slide, { steps: [{ duration: 400, actions: [motion] }] })
    player.next()
    expect(targets).toEqual(Array.from(slide.children))
    expect(slide.querySelector('a')!.firstChild).toBe(text)
    player.destroy()
    dom.window.close()
  })

  it('keeps glyph targets for staggered, scoped, text-only and absolute paths', () => {
    const dom = new JSDOM('<div><p class="slide-prgrph">AV形</p></div>')
    const roots = [dom.window.document.querySelector('div')!]
    const motion = { ...base, kind: 'motion' as const, origin: 'layout' as const, path: 'M 0 0 L .25 0 E',
      animateBackground: true, iterate: { type: 'lt' as const, delay: 0, backwards: false } }
    const text = new PlaybackText()
    expect(text.groups(roots, { ...motion, iterate: { ...motion.iterate, delay: 25 } })).toHaveLength(3)
    expect(text.groups(roots, { ...motion, characters: [0, 1] })).toHaveLength(2)
    expect(text.groups(roots, { ...motion, animateBackground: false })).toHaveLength(3)
    expect(text.groups(roots, { ...motion, origin: 'parent' })).toHaveLength(3)
    text.destroy()
    dom.window.close()
  })

  it('integrates smooth velocity ramps without overriding an explicit time filter', () => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="2"></div></section>')
    const values: string[] = []
    dom.window.Element.prototype.animate = (_, options) => {
      values.push((options as KeyframeAnimationOptions).easing!)
      return { cancel() {} } as Animation
    }
    const configs = [
      { accelerate: .5, decelerate: .5 }, { accelerate: 1 }, { decelerate: 1 },
      { accelerate: .25, decelerate: .5 }, { accelerate: .5, timeFilter: [[0, 0], [.25, .75], [1, 1]] as [number, number][] },
    ]
    const steps = configs.map(timing => ({
      duration: 400,
      actions: [{ ...base, ...timing, kind: 'motion' as const, origin: 'layout' as const, path: 'M 0 0 L .25 0 E' }],
    }))
    vi.stubGlobal('CSS', { supports: () => true })
    const player = new PptxSlidePlayer(dom.window.document.querySelector('section')!, { steps })
    try {
      for (const _step of steps) player.next()
      expect(values).toHaveLength(5)
      const at = (index: number, fraction: number) => {
        expect(values[index]).toMatch(/^linear\(/)
        const points = values[index].slice(7, -1).split(',').map(Number)
        return points[(points.length - 1) * fraction]
      }
      expect(at(0, .25)).toBeCloseTo(.09375, 5)
      expect(at(0, .75)).toBeCloseTo(.90625, 5)
      expect(at(1, .5)).toBeCloseTo(.1875, 5)
      expect(at(2, .5)).toBeCloseTo(.8125, 5)
      expect(at(3, .25)).toBeCloseTo(.2, 5)
      expect(at(3, .5)).toBeCloseTo(.6, 5)
      expect(values[4]).toBe('linear(0 0%,0.75 25%,1 100%)')
    } finally {
      player.destroy()
      vi.unstubAllGlobals()
      dom.window.close()
    }
  })

  it('converts curved, relative and closed paths into finite distance-paced keyframes', () => {
    const frames = motionFrames('M 0 0 l .1 .2 c .1 0 .1 .2 .2 .2 z e', box, true)
    expect(frames.length).toBeGreaterThan(5)
    expect(frames[1].translate).toBe('100.000px 100.000px')
    expect(frames[frames.length - 1]).toMatchObject({ offset: 1, translate: '0.000px 0.000px' })
    expect(frames.every((f, i) => !i || Number(f.offset) >= Number(frames[i - 1].offset))).toBe(true)
    expect(motionFrames('M .3 .3 L .5 .5', box, false)[0].translate).toBe('0.000px 0.000px')
    for (const path of ['M 0 0 L 1', 'M 0 0 C 1 0 2', 'M 0 0 L 1e999 0', 'L 0 0 E', 'M 0 0 ' + 'l 1 1 '.repeat(900)]) {
      expect(motionFrames(path, box, true)).toEqual([])
    }
  })

  it('samples PowerPoint bounce formulas and retains the exact end coordinate', () => {
    const frames = geometryFrames({ ...base, kind: 'numeric', property: 'ppt_y', values: [
      { offset: 0, value: 0, formula: '#ppt_y-sin(pi*$)/3' }, { offset: 1, value: 1 },
    ] }, box)
    expect(frames).toHaveLength(17)
    expect(parseFloat(String(frames[8].translate).split(' ')[1])).toBeCloseTo(-500 / 3)
    expect(parseFloat(String(frames[16].translate).split(' ')[1])).toBeCloseTo(0)
  })

  it('does not send unsafe commands, paths, colors or expression syntax to the player', () => {
    for (const candidate of [
      '<p:animMotion path="M 0 0 url(https://example.invalid)">' + behavior('ppt_x') + '</p:animMotion>',
      '<p:animClr>' + behavior('fillcolor') + '<p:to><a:srgbClr val="red;position:fixed"/></p:to></p:animClr>',
      '<p:animEffect transition="in" filter="fade(url)inject">' + behavior('ppt_y') + '</p:animEffect>',
      '<p:animRot by="Infinity">' + behavior('r') + '</p:animRot>',
    ]) expect(getSlidePlayback(model(timing(group(candidate))))).toBeUndefined()
  })
})

describe('PPTX object and text effects', () => {
  it('keeps the original shaping inside each word and restores every formatted run', () => {
    const { window } = new JSDOM('<section><div data-pptx-playback-id="2"><p class="slide-prgrph">' +
      '<span data-office-paragraph="0">office  tw<b>o</b> السلام عليكم</span></p></div></section>')
    const slide = window.document.querySelector('section')!
    const original = [...slide.querySelector('[data-office-paragraph]')!.childNodes]
    const action = { ...base, kind: 'show', iterate: { type: 'wd', delay: 40, backwards: true } } as const
    const player = new PptxSlidePlayer(slide, { steps: [{ duration: 400, actions: [action] }] })
    try {
      const spans = Array.from(slide.querySelectorAll('[data-pptx-playback-text] > span'))
      expect(spans.map(el => el.textContent)).toEqual(['office', '  ', 'tw', 'o', ' ', 'السلام', ' ', 'عليكم'])
      expect(slide.querySelector('b')!.textContent).toBe('o')
    } finally {
      player.destroy()
      expect(slide.querySelector('[data-pptx-playback-text]')).toBeNull()
      original.forEach(node => expect(slide.contains(node)).toBe(true))
      window.close()
    }
  })

  it('plans letter ranges in later triggers before grouping words on the same target', () => {
    const { window } = new JSDOM('<section><button data-pptx-playback-id="1"></button>' +
      '<div data-pptx-playback-id="2"><p class="slide-prgrph">XYZ</p></div>' +
      '<div data-pptx-playback-id="3"><p class="slide-prgrph">office</p></div></section>')
    const slide = window.document.querySelector('section')!
    const action = { ...base, kind: 'show', iterate: { type: 'wd', delay: 40, backwards: false } } as const
    const calls: string[] = []
    window.Element.prototype.animate = function () {
      calls.push(this.textContent ?? '')
      return { cancel() {} } as Animation
    }
    const player = new PptxSlidePlayer(slide, {
      initial: { duration: 400, actions: [action, { ...action, id: '3' }] },
      triggers: [{ id: '1', steps: [{ duration: 400, actions: [{
        ...base, kind: 'color', property: 'color', to: '#fff', characters: [1, 1]
      }] }] }]
    })
    try {
      expect(Array.from(slide.querySelectorAll('[data-pptx-playback-text] > span'), el => el.textContent))
        .toEqual(['X', 'Y', 'Z', 'office'])
      expect(player.trigger(slide.querySelector('button')!)).toBe(true)
      expect(calls).toEqual(['Y'])
    } finally {
      player.destroy()
      window.close()
    }
  })

  it('keeps a bounded word sequence across links and runs without Intl.Segmenter', () => {
    const { window } = new JSDOM('<section><div class="slide-prgrph">A  <a>Bo</a><b>o</b>k ✨</div>' +
      '<div class="slide-prgrph">' + 'x'.repeat(763) + '</div></section>')
    const [formatted, long] = Array.from(window.document.querySelectorAll('div'))
    const original = formatted.innerHTML
    const text = new PlaybackText()
    const action = { ...base, kind: 'show', iterate: { type: 'wd', delay: 40, backwards: true } } as const
    const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')
    try {
      Object.defineProperty(Intl, 'Segmenter', { configurable: true, value: undefined })
      const words = text.groups([formatted], action, true)
      expect(words.map(parts => parts.map(el => el.textContent))).toEqual([['✨'], ['Bo', 'o', 'k'], ['A']])
      expect(text.groups([long], action, true)).toEqual([[long]])
      expect(long.querySelector('[data-pptx-playback-text]')).toBeNull()
    } finally {
      if (descriptor) Object.defineProperty(Intl, 'Segmenter', descriptor)
      else Reflect.deleteProperty(Intl, 'Segmenter')
      text.destroy()
      expect(formatted.innerHTML).toBe(original)
      window.close()
    }
  })

  it('moves words without attaching whitespace, including words split across formatted runs', () => {
    const dom = new JSDOM('<div class="slide-prgrph"><span>One  tw</span><b>o</b> three</div>')
    const p = dom.window.document.querySelector('div')!
    const text = new PlaybackText()
    const groups = text.groups([p], { ...base, kind: 'show', iterate: { type: 'wd', delay: 40, backwards: true } })
    expect(groups.map(g => g.map(el => el.textContent).join(''))).toEqual(['three', 'two', 'One'])
    expect(p.textContent).toBe('One  two three')
    text.destroy()
    expect(p.querySelector('b')?.firstChild?.nodeType).toBe(3)
    dom.window.close()
  })

  it('plays a character range on the original text runs when the action changes color', () => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="2"><div class="slide-prgrph"><div data-office-paragraph="0"><span>ABC</span></div></div></div></section>')
    const root = dom.window.document.querySelector('section')!
    const calls: string[] = []
    dom.window.Element.prototype.animate = function () {
      calls.push(this.textContent ?? '')
      return { cancel() {} } as Animation
    }
    const player = new PptxSlidePlayer(root, { steps: [{ duration: 400, actions: [{
      ...base, kind: 'color', property: 'color', from: '#000000', to: '#FF0000', characters: [1, 1],
    }] }] })
    player.next()
    expect(calls).toEqual(['B'])
    player.destroy()
    expect(root.querySelector('[data-pptx-playback-text]')).toBeNull()
    dom.window.close()
  })

  it('does not rebuild held animations when their step has already finished', () => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="2"></div></section>')
    const root = dom.window.document.querySelector('section')!
    const calls: Animation[] = []
    dom.window.Element.prototype.animate = function () {
      const animation = { cancel() {} } as Animation
      calls.push(animation)
      return animation
    }
    const player = new PptxSlidePlayer(root, { steps: [{ duration: 400, actions: [{
      ...base, kind: 'rotate', from: 0, to: 30, hold: true,
    }] }] })
    player.next()
    calls[0].onfinish!.call(calls[0], {} as AnimationPlaybackEvent)
    player.next()
    expect(calls).toHaveLength(1)
    player.destroy()
    dom.window.close()
  })

  it('uses grapheme boundaries, keeps the original text node and restores it on teardown', () => {
    const dom = new JSDOM('<div class="slide-prgrph"><span>中👩‍💻e\u0301</span></div>')
    const p = dom.window.document.querySelector('div')!
    const original = p.querySelector('span')!.firstChild
    const text = new PlaybackText()
    const action = { ...base, kind: 'show' as const, iterate: { type: 'lt' as const, delay: 40, backwards: true } }
    const groups = text.groups([p], action)
    expect(groups.map(g => g[0].textContent)).toEqual(['e\u0301', '👩‍💻', '中'])
    expect(text.groups([p], { ...base, kind: 'show', characters: [1, 2] })[0][0].textContent).toBe('👩‍💻')
    text.destroy()
    expect(p.querySelector('span')!.firstChild).toBe(original)
    dom.window.close()
  })

  it('binds shape clicks independently from the primary sequence and resets ARIA on exit', () => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="1"></div><div data-pptx-playback-id="2"></div></section>')
    const [one, two] = dom.window.document.querySelectorAll('div')
    const player = new PptxSlidePlayer(dom.window.document.querySelector('section')!, {
      triggers: [{ id: '1', steps: [{ duration: 0, actions: [{ ...base, duration: 0, kind: 'show' }] }] }],
    })
    expect(two.getAttribute('aria-hidden')).toBe('true')
    expect(player.hasNext).toBe(false)
    expect(player.trigger(one)).toBe(true)
    expect(two.getAttribute('aria-hidden')).toBeNull()
    expect(player.trigger(two)).toBe(false)
    player.destroy()
    expect(two.hasAttribute('data-pptx-playback-hidden')).toBe(false)
    dom.window.close()
  })

  it('preserves shaping for a simultaneous dissolve without merging staggered or ranged builds', () => {
    const { window } = new JSDOM('<svg></svg><section><div class="slide-prgrph">ABC</div></section>')
    const layers = Array.from(window.document.querySelectorAll('svg,section'))
    const text = new PlaybackText()
    const action = { ...base, kind: 'show', effect: 'dissolve', animateBackground: true,
      iterate: { type: 'lt', delay: 0, backwards: false } } as const
    try {
      expect(text.groups(layers, action)[0]).toBe(layers)
      expect(text.groups(layers, { ...action, kind: 'hide' })[0]).toBe(layers)
      expect(window.document.querySelector('[data-pptx-playback-text]')).toBeNull()
      expect(text.groups(layers, { ...action, iterate: { ...action.iterate, delay: 40 } })).toHaveLength(3)
      expect(text.groups(layers, { ...action, characters: [1, 1] })[0][0].textContent).toBe('B')
    } finally {
      text.destroy()
      window.close()
    }
  })

  it('prepares a clicked dissolve once on the active slide and never starts it on a cancelled player', async () => {
    const { window } = new JSDOM('<section><div data-pptx-playback-id="2"></div></section>')
    const root = window.document.querySelector('section')!
    const proto = window.HTMLCanvasElement.prototype
    let encodes = 0, sync = 0, reduced = true
    let complete!: BlobCallback
    Object.defineProperty(window, 'CSS', { value: { supports: () => true } })
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: reduced }) })
    Object.defineProperty(proto, 'getContext', { value: () => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData() {}
    }) })
    proto.toBlob = done => { encodes++; complete = done }
    proto.toDataURL = () => { sync++; return 'data:,' }
    const calls: Keyframe[][] = []
    window.Element.prototype.animate = function (frames) {
      calls.push(frames as Keyframe[])
      return { cancel() {} } as Animation
    }
    const selected = () => new PptxSlidePlayer(root, { steps: [{ duration: 400, actions: [{
      ...base, kind: 'show', effect: 'dissolve'
    }] }] })
    try {
      const inactive = selected()
      inactive.start(0)
      inactive.destroy()
      expect(encodes).toBe(0)
      reduced = false
      const first = selected()
      expect(encodes).toBe(0)
      first.start(0)
      first.destroy()
      const current = selected()
      current.start(0)
      expect(encodes).toBe(1)
      const read = new Promise<void>(resolve => {
        const original = window.FileReader.prototype.readAsDataURL
        window.FileReader.prototype.readAsDataURL = function (b) {
          this.addEventListener('loadend', () => resolve())
          original.call(this, b)
        }
      })
      complete(new window.Blob(['local'], { type: 'image/png' }))
      await read
      expect(calls).toHaveLength(0)
      current.next()
      expect(calls[0][0].maskImage).toContain('data:image/png;')
      expect(sync).toBe(0)
      current.destroy()
    } finally { window.close() }
  })

  it('uses one reversible object mask, with no canvas work for other filters or unsupported hosts', () => {
    const { window } = new JSDOM('<section><div data-pptx-playback-id="2"></div></section>')
    const root = window.document.querySelector('section')!
    const calls: Keyframe[][] = []
    let encodes = 0, supported = true
    Object.defineProperty(window, 'CSS', { value: { supports: () => supported } })
    window.Element.prototype.animate = function (frames) {
      calls.push(frames as Keyframe[])
      return { cancel() {} } as Animation
    }
    let image!: ImageData
    Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', { value: () => ({
      createImageData(width: number, height: number) {
        return { width, height, data: new Uint8ClampedArray(width * height * 4) }
      },
      putImageData(data: ImageData) { image = data }
    }) })
    window.HTMLCanvasElement.prototype.toDataURL = () => { encodes++; return 'data:image/png;base64,AA==' }
    const run = (kind: 'show' | 'hide', effect: 'fade' | 'dissolve') => {
      const player = new PptxSlidePlayer(root, { steps: [{ duration: 400, actions: [{ ...base, kind, effect }] }] })
      player.next()
      player.destroy()
      return calls.pop()!
    }
    try {
      expect(run('show', 'fade')[0].opacity).toBe(0)
      expect(encodes).toBe(0)
      supported = false
      expect(run('show', 'dissolve')[0].clipPath).toMatch(/^polygon/)
      supported = true
      const frames = run('show', 'dissolve')
      expect(frames[0].maskImage).toContain('data:image/png;')
      expect(frames[0].maskPosition).not.toBe(frames[1].maskPosition)
      expect(run('hide', 'dissolve')).toEqual([...frames].reverse())
      expect(encodes).toBe(1)
      const steps = Number(/steps\((\d+)/.exec(frames[0].easing!)![1])
      const cell = image.width * image.height / (steps + 1)
      expect(cell).toBeGreaterThan(4000)
      expect(image.data.length).toBeLessThanOrEqual(2 ** 20)
      const levels = new Array(steps + 1).fill(0)
      let reverted = 0
      for (let i = 3; i < image.data.length; i += 4) {
        if (image.data[i] < image.data[i - cell * 4]) reverted++
        levels[Math.floor(i / (cell * 4))] += image.data[i] / (255 * cell)
      }
      expect(reverted).toBe(0)
      expect(levels[0]).toBe(0)
      expect(levels[steps / 2]).toBeCloseTo(0.5, 1)
      expect(levels[steps]).toBeCloseTo(1)
    } finally { window.close() }
  })

  it.each(['barn', 'blinds', 'box', 'checkerboard', 'circle', 'diamond', 'dissolve', 'fade', 'image',
    'pixelate', 'plus', 'randombar', 'slide', 'stretch', 'strips', 'wedge', 'wheel', 'wipe'] as const)(
    'builds bounded reversible keyframes for %s', effect => {
      const frames = revealFrames(effect, '4', 'left')
      expect(frames.length).toBeGreaterThan(1)
      expect(frames.length).toBeLessThan(20)
      expect(JSON.stringify(frames)).not.toMatch(/NaN|Infinity|url\(/)
      expect(revealFrames(effect, '4', 'left')).toBe(frames)
    },
  )
})

describe('DrawingML sub-object builds', () => {
  const guid = '{12345678-90ab-cdef-1234-567890abcdef}'
  const chart = (step: string, attrs = '') => '<a:chart bldStep="' + step + '" ' + attrs + '/>'
  const cue = (part: string) => group('<p:set>' + behavior('style.visibility').replace('spid="2"/>',
    'spid="2"><p:graphicEl>' + part + '</p:graphicEl></p:spTgt>') + '<p:to><p:strVal val="visible"/></p:to></p:set>')
  const parseBuild = (...parts: string[]) => getSlidePlayback(model(timing(parts.map(cue).join(''))))
  const hidden = (node: Element) => node.hasAttribute('data-pptx-playback-hidden')

  it('binds the label and geometry to one SmartArt data point without hiding siblings', () => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="2"><div data-pptx-dgm="' + guid +
      '"></div><div data-pptx-dgm="' + guid + '"></div><div></div></div></section>')
    const root = dom.window.document.querySelector('section')!
    const elements = Array.from(root.querySelectorAll('div'))
    const playback = parseBuild('<a:dgm id="' + guid.toUpperCase() + '"/>')
    expect(playback?.steps).toHaveLength(1)
    const player = new PptxSlidePlayer(root, playback!)
    expect(elements.map(hidden)).toEqual([false, true, true, false])
    player.next()
    expect(elements.some(hidden)).toBe(false)
    expect(player.previous()).toBe(true)
    expect(elements.map(hidden)).toEqual([false, true, true, false])
    player.destroy()
    expect(elements.some(hidden)).toBe(false)
    dom.window.close()
  })

  it('keeps chart series, categories, individual points and the grid distinct', () => {
    const playback = parseBuild(chart('series', 'seriesIdx="1"'), chart('category', 'categoryIdx="1"'),
      chart('ptInSeries', 'seriesIdx="0" categoryIdx="0"'), chart('gridLegend'))
    expect(playback?.steps).toHaveLength(4)
    const dom = new JSDOM('<section><div data-pptx-playback-id="2"><svg><g class="bb-axis"></g>' +
      [0, 1].map(i => '<g class="bb-target bb-target-fv-s' + i + '"><path class="bb-bar-0"/><path class="bb-bar-1"/></g>').join('') +
      '</svg></div></section>')
    const root = dom.window.document.querySelector('section')!
    const player = new PptxSlidePlayer(root, playback!)
    const state = () => Array.from(root.querySelectorAll('g,path'), hidden)
    expect(state()).toEqual([true, false, true, true, true, false, true])
    player.next()
    expect(state()).toEqual([true, false, true, true, false, false, true])
    player.next()
    expect(state()).toEqual([true, false, true, false, false, false, false])
    player.next()
    expect(state()).toEqual([true, false, false, false, false, false, false])
    player.next()
    expect(state().some(Boolean)).toBe(false)
    player.destroy()
    dom.window.close()
  })

  it('waits for lazy chart drawing and preserves an already advanced step', () => {
    const dom = new JSDOM('<section><div data-pptx-playback-id="2" id="chart0"></div></section>')
    const root = dom.window.document.querySelector('section')!
    const frame = root.querySelector('div')!
    const playback = parseBuild(chart('ptInCategory', 'seriesIdx="0" categoryIdx="1"'), chart('category', 'categoryIdx="0"'))
    expect(playback?.steps).toHaveLength(2)
    const player = new PptxSlidePlayer(root, playback!)
    player.next()
    frame.innerHTML = '<svg><g class="bb-target bb-target-fv-c0"></g><g class="bb-target bb-target-fv-c1"></g></svg>'
    frame.dispatchEvent(new dom.window.Event('pptxchartready'))
    const state = () => Array.from(root.querySelectorAll('g'), hidden)
    expect(state()).toEqual([true, false])
    expect(player.previous()).toBe(true)
    expect(state()).toEqual([true, true])
    player.destroy()
    expect(state()).toEqual([false, false])
    frame.dispatchEvent(new dom.window.Event('pptxchartready'))
    expect(state()).toEqual([false, false])
    dom.window.close()
  })

  it('does not apply malformed or ambiguous parts to the whole frame', () => {
    for (const part of [chart('ptInCategory', 'seriesIdx="1"'), chart('series', 'seriesIdx="-1"'),
      chart('category', 'categoryIdx="1.5"'), chart('series', 'seriesIdx="2"') + chart('allPts'),
      '<a:dgm id="arbitrary"/>', '<a:dgm id="' + guid + '" bldStep="unknown"/>']) {
      expect(parseBuild(part)).toBeUndefined()
    }
  })
})

describe('PPTX page transitions', () => {
  it('keeps the Office mosaic, fracture and curtain geometries distinct and interpolable', () => {
    const masks = ['honeycomb', 'glitter', 'fracture', 'curtains', 'drape', 'wind', 'shred', 'ripple'] as const
    const output = masks.map(effect => {
      const { incoming } = transitionFrames({ effect, duration: 600 })
      const vertices = incoming.map(f => String(f.clipPath).split(',').length)
      expect(vertices[0]).toBeGreaterThan(3)
      expect(new Set(vertices).size).toBe(1)
      expect(Math.max(...vertices)).toBeLessThan(640)
      expect(incoming.length).toBeLessThanOrEqual(12)
      expect(JSON.stringify(incoming)).not.toMatch(/NaN|Infinity/)
      return String(incoming[Math.floor(incoming.length / 2)].clipPath)
    })
    expect(new Set(output).size).toBe(masks.length)
  })

  it('distinguishes a single page curl from the two-page variant', () => {
    const read = (prst: string) => getSlidePlayback(model('<p:transition><p15:prstTrans prst="' + prst + '"/></p:transition>')).transition
    const single = transitionFrames(read('pageCurlSingle')), double = transitionFrames(read('pageCurlDouble'))
    expect(single).not.toEqual(double)
  })

  it.each('blinds checker circle comb cover cut diamond dissolve fade newsflash plus pull push random randomBar split strips wedge wheel wipe zoom'.split(' '))(
    'parses the standard %s transition and normalizes its duration', name => {
      const slide = model('<p:transition p14:dur="425"><p:' + name + '/></p:transition>')
      const transition = getSlidePlayback(slide).transition
      expect(transition.effect).toBe(name)
      expect(transition.duration).toBe(name === 'cut' ? 0 : 425)
      expect(transitionFrames(transition).incoming.length).toBeGreaterThan(1)
    },
  )

  it('selects a recognized extension before falling back, preserving direction and Morph settings', () => {
    const read = (effect: string) => getSlidePlayback(model('<mc:AlternateContent><mc:Choice Requires="p159">' +
      '<p:transition p14:dur="900">' + effect + '</p:transition></mc:Choice>' +
      '<mc:Fallback><p:transition><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>')).transition
    expect(read('<p159:morph option="byWord"/>')).toMatchObject({ effect: 'morph', duration: 900, morphBy: 'byWord' })
    expect(read('<p15:prstTrans prst="pageCurlDouble" invX="true"/>')).toMatchObject({ effect: 'pageCurl', direction: 'right' })
    expect(read('<p14:wheelReverse spokes="8"/>')).toMatchObject({ effect: 'wheelReverse', spokes: 8 })
    expect(read('<p15:prstTrans prst="unknown"/>').effect).toBe('fade')
  })
})
