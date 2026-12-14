import { JSDOM } from 'jsdom'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createModelClip } from '../packages/renderers/pptx/src/playback-model-clip'
import { describe, expect, it, vi } from 'vitest'
import { parse } from '../packages/renderers/pptx/src/engine/support/txml.js'
import { getSlidePlayback } from '../packages/renderers/pptx/src/engine/support/playback-timing.js'
import { preparePptxSlide, sanitizePptxMarkup } from '../packages/renderers/pptx/src/sanitize'
import { buildSurface, waveOrigin } from '../packages/renderers/pptx/src/playback-mesh'
import { particleFields, scatterMask } from '../packages/renderers/pptx/src/playback-particles'
import { playSurface } from '../packages/renderers/pptx/src/playback-surfaces'
import { ModelTimelines } from '../packages/renderers/pptx/src/playback-model-timeline'
import { animateContours } from '../packages/renderers/pptx/src/playback-morph'
import { ModelImages } from '../packages/renderers/pptx/src/playback-model-textures'
import { ModelBackdrop } from '../packages/renderers/pptx/src/playback-model-backdrop'
import { modelServices } from '../packages/renderers/pptx/src/playback-model-services'
import { ModelThread, modelWorkerEntry } from '../packages/renderers/pptx/src/playback-model-thread'
import { modelProgress, modelWindow } from '../packages/renderers/pptx/src/playback-model-view'
import { previewDuotone } from '../packages/renderers/pptx/src/drawing-duotone'
import {
  modelBufferViews,
  PptxModelSession,
  type Pose
} from '../packages/renderers/pptx/src/playback-model'
import { colorFrames } from '../packages/renderers/pptx/src/playback-color'
import { revealFrames } from '../packages/renderers/pptx/src/playback-effects'
import { PptxSlidePlayer } from '../packages/renderers/pptx/src/playback'
import { geometryFrames, geometryValue } from '../packages/renderers/pptx/src/playback-geometry'
import {
  animateSlideTransition,
  matchedModel,
  transitionFrames
} from '../packages/renderers/pptx/src/playback-transitions'
import { visualAction } from '../packages/renderers/pptx/src/engine/support/animation-values.js'
import { modelClip } from '../packages/renderers/pptx/src/engine/support/model-resource.js'
import type { PptxSlideTransition } from '../packages/renderers/pptx/src/playback-types'

it('prepares only the next timed video poster and never reuses a stale image', () => {
  const { window } = new JSDOM(
    '<section><div data-pptx-playback-id="2"><video data-pptx-media-id="v" poster="data:image/png;base64,AA=="></video></div></section>'
  )
  const slide = window.document.querySelector('section')!
  const video = slide.querySelector('video')!
  video.src = 'blob:local'
  video.load = vi.fn()
  video.play = vi.fn(async () => {})
  const action = { kind: 'play', id: '2', at: 0, duration: 0 } as const
  const initial = { actions: [action], duration: 0 }
  const prepare = () => PptxSlidePlayer.preparePoster(slide, initial)
  expect(
    PptxSlidePlayer.preparePoster(slide, { actions: [{ ...action, at: 10 }], duration: 10 })
  ).toBeUndefined()
  expect(
    PptxSlidePlayer.preparePoster(slide, { actions: [{ ...action, id: 'other' }], duration: 0 })
  ).toBeUndefined()
  const staged = prepare()!
  expect(staged.poster.isConnected).toBe(false)
  expect(video.load).not.toHaveBeenCalled()
  expect(video.play).not.toHaveBeenCalled()
  const first = new PptxSlidePlayer(slide, { initial })
  first.start(400, staged)
  expect(slide.querySelector('img')).toBe(staged.poster)
  first.destroy()
  expect(slide.querySelector('img')).toBeNull()
  video.setAttribute('poster', 'data:image/png;base64,BA==')
  const next = new PptxSlidePlayer(slide, { initial })
  next.start(400, staged)
  expect(slide.querySelector('img')).not.toBe(staged.poster)
  expect(slide.querySelector('img')?.src).toBe(video.poster)
  next.destroy()
  video.setAttribute('poster', 'https://example.invalid/poster.png')
  expect(prepare()).toBeUndefined()
  window.close()
})

it('starts the inline clip on cue but hands off the poster after the mobile fade or a bounded fallback', async () => {
  const { window } = new JSDOM(
    '<section><div data-pptx-playback-id="v"><video playsinline preload="metadata" data-pptx-media-id="1" poster="data:image/png;base64,AA=="></video></div></section>'
  )
  const slide = window.document.querySelector('section')!
  const video = slide.querySelector('video')!
  const tasks = new Map<number, () => void>()
  let sequence = 0
  let coarse = true
  Object.assign(window, {
    CSS: { supports: (key: string) => key === '-webkit-touch-callout' },
    matchMedia: (q: string) => ({ matches: coarse && q === '(pointer: coarse)' }),
    setTimeout: (fn: () => void) => {
      tasks.set(++sequence, fn)
      return sequence
    },
    clearTimeout: (id: number) => tasks.delete(id)
  })
  video.src = 'blob:movie'
  video.play = vi.fn(async () => {})
  Object.defineProperty(video, 'readyState', { value: 4 })
  const play = { kind: 'play', id: 'v', at: 0, duration: 0 } as const
  const run = () => {
    const player = new PptxSlidePlayer(slide, { initial: { actions: [play], duration: 0 } })
    let done!: () => void
    const finished = new Promise<void>((resolve) => {
      done = resolve
    })
    const clock = { playState: 'running', finished } as unknown as Animation
    player.start(400, undefined, clock)
    const poster = slide.querySelector('img')!
    const due = tasks.get(sequence)!
    tasks.delete(sequence)
    due()
    return { player, poster, done }
  }
  const first = run()
  expect(video.play).toHaveBeenCalledOnce()
  expect(first.poster.isConnected).toBe(true)
  first.done()
  await Promise.resolve()
  expect(first.poster.isConnected).toBe(false)
  expect(tasks.size).toBe(0)
  first.player.destroy()
  // When Safari has started the selected clip, the final opacity update
  // and the native control layer must not land in the same paint.
  const frames = new Map<number, FrameRequestCallback>()
  window.requestAnimationFrame = fn => {
    frames.set(++sequence, fn)
    return sequence
  }
  window.cancelAnimationFrame = id => { frames.delete(id) }
  const paint = () => {
    const batch = [...frames.values()]
    frames.clear()
    batch.forEach(fn => fn(0))
  }
  let paused = true
  Object.defineProperty(video, 'paused', { get: () => paused })
  video.play = vi.fn(async () => { paused = false })
  video.pause = vi.fn(() => { paused = true })
  for (const end of ['paint', 'timeout', 'replace'] as const) {
    const item = run()
    expect(paused).toBe(false)
    item.done()
    await Promise.resolve()
    expect(item.poster.isConnected).toBe(true)
    expect(frames.size).toBe(1)
    paint()
    expect(item.poster.isConnected).toBe(true)
    if (end === 'paint') paint()
    if (end === 'timeout') [...tasks.values()][0]()
    if (end === 'replace') item.player.destroy()
    expect(item.poster.isConnected).toBe(false)
    expect(frames.size).toBe(0)
    expect(tasks.size).toBe(0)
    if (end !== 'replace') item.player.destroy()
    expect(paused).toBe(true)
  }
  const interrupted = run()
  interrupted.player.destroy()
  expect(tasks.size).toBe(0)
  video.play = vi.fn(async () => {
    throw new Error('Play denied')
  })
  const blocked = run()
  interrupted.done()
  await Promise.resolve()
  expect(blocked.poster.isConnected).toBe(true)
  tasks.get(sequence)!()
  expect(blocked.poster.isConnected).toBe(false)
  blocked.player.destroy()
  coarse = false
  const desktop = run()
  expect(desktop.poster.isConnected).toBe(false)
  desktop.player.destroy()
  expect(tasks.size).toBe(0)
  window.close()
})

describe('embedded GLB sequences', () => {
  it('warms only a single unambiguous matching model across adjacent slides', () => {
    const { document } = new JSDOM('<main><section></section><section></section></main>').window
    const [outgoing, incoming] = Array.from(document.querySelectorAll('section'))
    const source = document.createElement('div')
    source.dataset.pptxModel = 'source'
    source.dataset.pptxMorph = '!!shape'
    outgoing.appendChild(source)
    expect(matchedModel(source, outgoing, incoming)).toBe(false)
    const target = incoming.appendChild(source.cloneNode(true)) as HTMLElement
    expect(matchedModel(source, outgoing, incoming)).toBe(true)
    target.dataset.pptxModel = 'other'
    expect(matchedModel(source, outgoing, incoming)).toBe(false)
    target.dataset.pptxModel = 'source'
    target.dataset.pptxMorph = '!!other'
    expect(matchedModel(source, outgoing, incoming)).toBe(false)
    target.dataset.pptxMorph = '!!shape'
    incoming.appendChild(target.cloneNode(true))
    expect(matchedModel(source, outgoing, incoming)).toBe(false)
    incoming.lastChild!.remove()
    outgoing.appendChild(source.cloneNode(true))
    expect(matchedModel(source, outgoing, incoming)).toBe(false)
  })

  it('binds unnamed GLTF nodes, bones and morph weights on isolated instances, including seeks', async () => {
    const require = createRequire(
      new URL('../packages/renderers/pptx/package.json', import.meta.url)
    )
    const esm = new URL('three.module.js', pathToFileURL(require.resolve('three')))
    const {
      Group,
      Bone,
      Skeleton,
      SkinnedMesh,
      AnimationClip,
      NumberKeyframeTrack,
      VectorKeyframeTrack
    } = await import(/* @vite-ignore */ esm.href)
    const root = new Group()
    const bone = new Bone(),
      mesh = new SkinnedMesh()
    mesh.morphTargetInfluences = [0]
    mesh.add(bone)
    mesh.bind(new Skeleton([bone]))
    root.add(mesh)
    const sequence = new AnimationClip('walk', 1, [
      new VectorKeyframeTrack(bone.uuid + '.position', [0, 1], [0, 0, 0, 4, 0, 0]),
      new NumberKeyframeTrack(mesh.uuid + '.morphTargetInfluences', [0, 1], [0, 1])
    ])
    const a = createModelClip(root, sequence)!,
      b = createModelClip(root, sequence)!
    const read = (item: typeof a) => {
      const child = item.model.children[0] as typeof mesh
      return [child.skeleton.bones[0].position.x, child.morphTargetInfluences[0]]
    }
    a.sample(0.75)
    b.sample(0.25)
    expect(read(a)).toEqual([3, 0.75])
    expect(read(b)).toEqual([1, 0.25])
    a.sample(1)
    a.sample(0.5)
    expect(read(a)).toEqual([2, 0.5])
    a.dispose()
    expect(read(b)).toEqual([1, 0.25])
    expect(bone.position.x).toBe(0)
    expect(mesh.morphTargetInfluences).toEqual([0])
    expect(mesh.name).toBe('')
    b.dispose()
  })
  const clip = (properties: Record<string, string>, animId = '1') =>
    modelClip(
      {
        'am3d:extLst': {
          'a:ext': [
            {},
            {
              'a3danim:embedAnim': {
                attrs: { animId },
                'a3danim:animPr': { attrs: { length: '2s', ...properties } }
              }
            }
          ]
        }
      },
      '4',
      2
    )
  it('preserves clip selection and media time when playback speed changes', () => {
    expect(
      clip({ offset: '250ms', st: '500000µs', end: '0.25s', count: 'indefinite' })
    ).toMatchObject({
      at: 125,
      duration: 625,
      repeat: -1,
      id: '4',
      index: 1,
      property: '3d.clip',
      values: [
        { offset: 0, value: 0.5 },
        { offset: 1, value: 1.75 }
      ]
    })
    expect(clip({ st: '1.5s', end: '1s', count: '2' }, '0')).toMatchObject({
      duration: 250,
      repeat: 2,
      index: 0,
      values: [
        { offset: 0, value: 1.5 },
        { offset: 1, value: 1 }
      ]
    })
  })
  it('ignores disabled, malformed or empty sequences without inventing an autoplay track', () => {
    for (const attrs of [
      { count: '0' },
      { auto: 'false' },
      { length: '1e9' },
      { st: '1s', end: '1s' },
      { end: '3s' },
      { offset: '-1ms' },
      { count: '0.5' }
    ]) {
      expect(clip(attrs as Record<string, string>)).toBeUndefined()
    }
    expect(clip({}, '-1')).toBeUndefined()
    expect(clip({}, '4294967296')).toBeUndefined()
  })
  it('runs an independent clip clock and cancels it even if the slide has no click animations', () => {
    const { window } = new JSDOM(
      '<main><div data-pptx-model="m" data-pptx-playback-id="4"></div></main>'
    )
    const page = window.document.querySelector('main')!
    const actor = page.firstElementChild!
    const motion = { pause: vi.fn(), cancel: vi.fn() }
    const animate = vi.fn(() => motion as unknown as Animation)
    actor.animate = animate
    const playback = { modelClips: { duration: 0, actions: [clip({ count: 'indefinite' })!] } }
    const model = vi.fn(async () => {})
    const player = new PptxSlidePlayer(page, playback, model)
    expect(player.start(0)).toBe(0)
    expect(player.hasNext).toBe(false)
    expect(animate).toHaveBeenCalledWith(
      [{}, {}],
      expect.objectContaining({ iterations: Infinity, duration: 1000 })
    )
    expect(model).toHaveBeenCalledOnce()
    expect(player.next()).toBeUndefined()
    expect(motion.cancel).not.toHaveBeenCalled()
    player.finish()
    expect(motion.pause).toHaveBeenCalledOnce()
    player.destroy()
    expect(motion.cancel).toHaveBeenCalledOnce()
    Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: true }) })
    const reduced = new PptxSlidePlayer(page, playback, model)
    reduced.start(0)
    expect(model).toHaveBeenCalledOnce()
    reduced.destroy()
    window.close()
  })
})

it('keeps sharp bends between samples without moving the ends or adding geometry reads', () => {
  const { window } = new JSDOM(
    '<main><svg><path d="M0 0L32.25 0L32.25 30.75"/></svg><svg><path d="M0 0L63 0"/></svg></main>',
    { pretendToBeVisual: true }
  )
  const [bent, straight] = Array.from(window.document.querySelectorAll('svg'))
  const frame = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1)
  const cancel = vi.spyOn(window, 'cancelAnimationFrame')
  const sample = vi.fn((length: number) => ({
    x: Math.min(length, 32.25),
    y: Math.max(0, length - 32.25)
  }))
  const matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  for (const svg of [bent, straight]) {
    Object.defineProperty(svg, 'viewBox', {
      value: { baseVal: { x: 0, y: 0, width: 63, height: 63 } }
    })
    Object.assign(svg, { getScreenCTM: () => ({ inverse: () => ({ multiply: () => matrix }) }) })
    Object.assign(svg.querySelector('path')!, {
      getScreenCTM: () => matrix,
      getTotalLength: () => 63,
      getPointAtLength: svg === bent ? sample : (x: number) => ({ x, y: 0 })
    })
  }
  const stop = animateContours([[bent, straight]], { currentTime: 0 } as Animation, 1000)
  const d = bent.querySelector('[data-pptx-morph-path]')?.getAttribute('d')
  stop?.()
  expect(frame).toHaveBeenCalledOnce()
  expect(cancel).toHaveBeenCalledWith(1)
  expect(window.document.querySelector('[data-pptx-morph-path]')).toBeNull()
  expect(sample).toHaveBeenCalledTimes(64)
  expect(d).toMatch(/^M0 0L.*L32\.25 0L.*L32\.25 30\.75$/)
  window.close()
})

describe('compound Morph outlines', () => {
  // JSDOM does not implement SVG path metrics. Use axis-aligned squares with
  // real DOM overlays and count every call to the expensive geometry API.
  function scene(from: string[], to: string[]) {
    const { window } = new JSDOM('<main><svg></svg><svg></svg></main>', { pretendToBeVisual: true })
    const [a, b] = Array.from(window.document.querySelectorAll('svg'))
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1)
    const matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
    const points = vi.fn()
    function square(element: SVGElement) {
      const path = element.getAttribute('d') ?? ''
      const [x, y, size] = path.match(/-?\d+/g)!.map(Number)
      return { x, y, size }
    }
    Object.assign(window.SVGElement.prototype, {
      getScreenCTM: () => matrix,
      getTotalLength(this: SVGElement) {
        return square(this).size * 4
      },
      getPointAtLength(this: SVGElement, length: number) {
        points()
        const { x, y, size } = square(this)
        const along = (n: number) => Math.max(0, Math.min(n, size))
        return {
          x: x + along(length) - along(length - 2 * size),
          y: y + along(length - size) - along(length - 3 * size)
        }
      }
    })
    for (const svg of [a, b]) {
      Object.defineProperty(svg, 'viewBox', {
        value: { baseVal: { x: 0, y: 0, width: 100, height: 100 } }
      })
      Object.assign(svg, { getScreenCTM: () => ({ inverse: () => ({ multiply: () => matrix }) }) })
      for (const d of svg === a ? from : to) {
        const path = window.document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.setAttribute('d', d)
        svg.append(path)
      }
    }
    const animate = () => animateContours([[a, b]], { currentTime: 500 } as Animation, 1000)
    return { a, b, animate, points, window }
  }

  const square = (x: number, y: number, s: number) => `M${x} ${y}h${s}v${s}h-${s}z`
  const outer = square(0, 0, 100)
  const left = outer + square(11, 41, 18) + square(74, 44, 12)
  const right = outer + square(70, 40, 20) + square(15, 45, 10)
  const layer = '[data-pptx-morph-path]'

  it('keeps holes on their own side when contour order and size change', () => {
    const { a, b, animate, window } = scene([left], [right])
    const stop = animate()
    for (const svg of [a, b]) {
      const d = svg.querySelector(layer)!.getAttribute('d')!
      expect(d.match(/M[^L]+/g)).toEqual(['M0 0', 'M13 43', 'M72 42'])
    }
    stop?.()
    expect(window.document.querySelector(layer)).toBeNull()
    window.close()
  })

  it('rejects incompatible subpath counts before any path sampling', () => {
    const { animate, points, window } = scene([outer.repeat(16)], [right])
    expect(animate()).toBeUndefined()
    expect(points).not.toHaveBeenCalled()
    window.close()
  })

  it('charges every contour to the sample budget before measuring it', () => {
    const { a, animate, points, window } = scene(Array(32).fill(left), Array(32).fill(right))
    const stop = animate()
    expect(points.mock.calls.length).toBeLessThanOrEqual(8192)
    expect(a.querySelectorAll(layer)).toHaveLength(21)
    stop?.()
    window.close()
  })

  it('keeps overlays below the foreground and seeks stroke and fill with the paused clock', () => {
    const { a, b, window } = scene([left, outer], [right, outer])
    const frame = vi.spyOn(window, 'requestAnimationFrame')
    const motions: { currentTime: number; pause: () => void; cancel: () => void }[] = []
    Object.assign(window.SVGElement.prototype, {
      animate() {
        const motion = { currentTime: 0, pause: vi.fn(), cancel: vi.fn() }
        motions.push(motion)
        return motion
      }
    })
    for (const svg of [a, b]) {
      const style = svg.querySelector('path')!.style
      style.setProperty('fill', svg === a ? 'red' : 'blue')
      style.setProperty('stroke-width', svg === a ? '1px' : '4px')
    }
    const clock = { currentTime: 100, playState: 'paused' } as Animation
    const stop = animateContours([[a, b]], clock, 1000)
    for (const time of [100, 900, 250]) {
      clock.currentTime = time
      frame.mock.calls.at(-1)![0](time)
      expect(motions.map(m => m.currentTime)).toEqual([time, time])
    }
    expect(a.firstElementChild!.nextElementSibling).toBe(a.querySelector(layer))
    expect(b.firstElementChild!.nextElementSibling).toBe(b.querySelector(layer))
    stop?.()
    for (const motion of motions) expect(motion.cancel).toHaveBeenCalledOnce()
    window.close()
  })

  it('isolates a rejected SVG measurement from the other paths', () => {
    const { a, b, animate, window } = scene([outer, left], [square(5, 5, 90), right])
    Object.assign(b.firstElementChild!, { getTotalLength() { throw new Error('Invalid path') } })
    const stop = animate()
    expect(a.querySelectorAll(layer)).toHaveLength(1)
    expect(a.querySelector('path')!.style.visibility).toBe('')
    stop?.()
    expect(b.querySelectorAll('path')[1].style.visibility).toBe('')
    window.close()
  })
})

it('matches repeated Morph words and partitions only the cuts needed by both formatted runs', () => {
  const { window } = new JSDOM('<main><section></section><section></section></main>')
  const [from, to] = Array.from(window.document.querySelectorAll('section'))
  const shape = (runs: string) => '<div data-office-shape="tx"><p class="slide-prgrph">' + runs + '</p></div>'
  from.innerHTML = shape('echo tw<b>o</b> echo')
  to.innerHTML = shape('echo echo t<i>wo</i>')
  const originals = Array.from(window.document.querySelectorAll('p')).flatMap(p => [...p.childNodes])
  const targets = new Set<Element>()
  window.Element.prototype.getBoundingClientRect = () => new window.DOMRect(10, 15, 25, 25)
  window.Element.prototype.animate = function () {
    targets.add(this)
    return { cancel: vi.fn() } as unknown as Animation
  }
  const stop = animateSlideTransition(to, from, { effect: 'morph', duration: 800, morphBy: 'byWord' }, vi.fn())
  try {
    for (const side of [from, to]) {
      const runs = Array.from(side.querySelectorAll('[data-pptx-playback-text] > span')).filter(el => el.textContent!.trim())
      expect(runs.every(el => targets.has(el))).toBe(true)
      expect(runs.map(el => el.textContent)).toEqual(side === from
        ? ['echo', 't', 'w', 'o', 'echo'] : ['echo', 'echo', 't', 'w', 'o'])
    }
  } finally {
    stop()
    for (const node of originals) expect(window.document.contains(node)).toBe(true)
    expect(window.document.querySelector('[data-pptx-playback-text]')).toBeNull()
    window.close()
  }
})

it('keeps moving objects on the same Morph clock as words and groups, including short transitions', () => {
  const { window } = new JSDOM('<main><section></section><section></section></main>')
  const [from, to] = Array.from(window.document.querySelectorAll('section'))
  const clocks: KeyframeAnimationOptions[] = []
  window.Element.prototype.animate = vi.fn((_frames, timing) => {
    clocks.push(timing)
    return { cancel: vi.fn() } as unknown as Animation
  })
  for (const key of ['data-pptx-morph="!!Shape"', 'data-pptx-match="rect:1"']) {
    from.innerHTML = to.innerHTML = `<div ${key}></div>`
    for (const [slot, x] of [
      [from, 10],
      [to, 110]
    ] as const)
      slot.firstElementChild!.getBoundingClientRect = () => new window.DOMRect(x, 0, 30, 20)
    for (const duration of [1300, 2000]) {
      clocks.length = 0
      const stop = animateSlideTransition(
        to,
        from,
        { effect: 'morph', morphBy: 'byObject', duration },
        vi.fn()
      )
      expect(clocks).toHaveLength(3)
      for (const clock of clocks) {
        expect(clock.duration).toBe(duration)
        // Desktop playback covers about three quarters of travel by the halfway point.
        expect(clock.easing).toBe('cubic-bezier(.27,.06,.34,1)')
      }
      stop()
    }
  }
  window.close()
})

it('uses the 3D travel curve only for a paired model, not for a poster fading in', () => {
  const { window } = new JSDOM('<main><section></section><section></section></main>')
  const [from, to] = Array.from(window.document.querySelectorAll('section'))
  const timings: string[] = []
  const animate = vi.fn((_frames, timing) => {
    timings.push(timing.easing)
    return { cancel: vi.fn() } as unknown as Animation
  })
  window.Element.prototype.animate = animate
  const run = () => {
    timings.length = 0
    const stop = animateSlideTransition(to, from, { effect: 'morph', duration: 1250 }, vi.fn())
    stop()
    return timings[0]
  }
  const dissolve = run()
  to.innerHTML = '<div data-pptx-model="one" data-pptx-morph="!!a"></div>'
  expect(run()).toBe(dissolve)
  from.innerHTML = '<div data-pptx-model="one" data-pptx-morph="!!b"></div>'
  expect(run()).toBe(dissolve)
  from.innerHTML = to.innerHTML
  expect(run()).not.toBe(dissolve)
  from.innerHTML += to.innerHTML
  expect(run()).toBe(dissolve)
  window.close()
})

it('separates unmatched Morph exits and entrances without fading matched or nested shapes twice', () => {
  const { window } = new JSDOM()
  const animations = new Map<Element, { frames: Keyframe[]; cancel: ReturnType<typeof vi.fn> }>()
  const page = (name: string) => {
    const slide = window.document.createElement('section')
    slide.className = 'slide'
    slide.innerHTML = `
      <div class="group" data-pptx-morph="!!Keep"><div class="group-content">
        <div data-pptx-match="shared"></div><div data-pptx-match="${name}"></div>
      </div></div>
      <div class="group" data-pptx-morph="!!${name}"><div class="group-content">
        <div data-pptx-match="child"></div>
      </div></div>
      <div data-pptx-model="${name}" style="opacity:.5"></div>
      <div data-pptx-match="chart"><div class="chart"></div></div>
      <div class="group" data-pptx-match="mat-${name}" style="width:100px;height:80px"></div>
      <div class="slide-background"><div data-pptx-match="master-${name}"></div></div>
    `
    window.document.body.append(slide)
    for (const el of [slide, ...slide.querySelectorAll<HTMLElement>('*')]) {
      el.getBoundingClientRect = () => new window.DOMRect(0, 0, 100, 80)
      el.animate = vi.fn((frames) => {
        const animation = { frames: frames as Keyframe[], cancel: vi.fn() }
        animations.set(el, animation)
        return animation as unknown as Animation
      })
    }
    return slide
  }
  const first = page('first')
  const last = page('last')
  const stop = animateSlideTransition(last, first, { effect: 'morph', duration: 1250, morphBy: 'byObject' }, vi.fn())
  try {
    for (const el of [first, last]) {
      const frames = (selector: string) => animations.get(el.querySelector(selector)!)?.frames
      expect(frames('[data-pptx-match="shared"]')?.every(k => k.opacity == null)).toBe(true)
      expect(frames('[data-pptx-match="child"]')).toBeUndefined()
      expect(frames('[data-pptx-match="chart"]')).toBeUndefined()
      expect(frames('[data-pptx-match^="mat-"]')).toBeUndefined()
      expect(frames('[data-pptx-match^="master-"]')).toBeUndefined()
      for (const selector of ['[data-pptx-model]', '.group:nth-child(2)', '.group:first-child [data-pptx-match]:last-child']) {
        const keys = frames(selector)!
        expect(keys).toBeDefined()
        expect(keys.some(k => k.opacity === 0 && k.offset === (el === first ? 1 / 3 : 2 / 3))).toBe(true)
        expect(keys.some(k => k.opacity === 1)).toBe(false)
      }
    }
  } finally {
    stop()
    for (const entry of animations.values()) expect(entry.cancel).toHaveBeenCalledOnce()
    expect(first.querySelector<HTMLElement>('[data-pptx-model]')!.style.opacity).toBe('0.5')
    window.close()
  }
})

it.each([1, 2])('applies group Morph once, preserving local edits in %i group(s)', (count) => {
  const { window } = new JSDOM()
  const frames = new Map<Element, Keyframe[]>()
  const slide = (factor: number) => {
    const page = window.document.createElement('section')
    window.document.body.append(page)
    const box = (el: HTMLElement, x: number, width: number) => {
      el.getBoundingClientRect = () => new window.DOMRect(x, 0, width, 80)
      el.animate = vi.fn((keys) => {
        frames.set(el, keys as Keyframe[])
        return { cancel: vi.fn() } as unknown as Animation
      })
    }
    box(page, 0, 1200)
    Object.defineProperty(page, 'offsetWidth', { value: 1200 })
    for (let i = 0; i < count; i++) {
      const group = window.document.createElement('div')
      group.className = 'group'
      group.dataset.pptxMorph = '!!Container' + i
      const x = 200 * factor + 300 * i
      group.style.cssText = 'left:' + x + 'px;top:0;width:' + 100 * factor + 'px;height:80px'
      group.innerHTML = '<div class="group-content"><div data-pptx-morph="!!Child"></div></div>'
      const child = group.querySelector<HTMLElement>('[data-pptx-morph]')!
      const offset = factor === 1 ? 10 : 30
      child.style.cssText = 'left:' + offset + 'px;top:0;width:' + 20 * factor + 'px;height:80px'
      page.append(group)
      box(group, x, 100 * factor)
      box(child, x + offset, 20 * factor)
    }
    return page
  }
  const from = slide(1),
    to = slide(2)
  const cleanup = animateSlideTransition(to, from, { effect: 'morph', duration: 1000 }, vi.fn())
  try {
    for (const group of to.children) {
      expect(frames.get(group)?.[0]).toMatchObject({ translate: '-250px 0px', scale: '0.5 1' })
      expect(frames.get(group.querySelector('[data-pptx-morph]')!)?.[0]).toMatchObject({
        translate: '-10px 0px',
        scale: '1 1'
      })
    }
    for (const child of from.querySelectorAll('.group-content > div')) {
      expect(frames.get(child)?.[1]).toMatchObject({ translate: '5px 0px', scale: '1 1' })
    }
  } finally {
    cleanup()
    window.close()
  }
})

it('shares the validated GLB manifest with the decoder and concurrent model requests', async () => {
  const text = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [] }],
    buffers: [{ byteLength: 4 }],
    bufferViews: [{ buffer: 0, byteLength: 4 }]
  })
  const json = text.padEnd(Math.ceil(text.length / 4) * 4)
  const buffer = new ArrayBuffer(28 + json.length + 4)
  const data = new DataView(buffer)
  const header = [0x46546c67, 2, buffer.byteLength, json.length, 0x4e4f534a]
  header.forEach((value, index) => data.setUint32(index * 4, value, true))
  new Uint8Array(buffer, 20).set(new TextEncoder().encode(json))
  data.setUint32(20 + json.length, 4, true)
  data.setUint32(24 + json.length, 0x004e4942, true)
  const session = new PptxModelSession(modelServices)
  const parsed = vi.spyOn(JSON, 'parse')
  const ready = vi.fn(() => undefined)
  try {
    await Promise.all([session.prepare(buffer, ready), session.prepare(buffer, ready)])
    expect(ready).toHaveBeenCalledTimes(1)
    expect(parsed.mock.calls.filter(([value]) => value === json)).toHaveLength(1)
  } finally {
    parsed.mockRestore()
    session.dispose()
  }
})

it('reads only requested GLB views and excludes padding, compressed and external buffers', async () => {
  const data = new ArrayBuffer(40)
  const header = new DataView(data)
  header.setUint32(8, 40, true)
  header.setUint32(24, 8, true)
  header.setUint32(28, 0x004e4942, true)
  new Uint8Array(data, 32).set([8, 5, 3, 4, 2, 1, 0, 0])
  const json = {
    buffers: [{ byteLength: 6 }],
    bufferViews: [{ buffer: 0, byteOffset: 2, byteLength: 4 }]
  }
  const slice = vi.spyOn(data, 'slice')
  const load = modelBufferViews(data, 24, json)!
  expect(slice).not.toHaveBeenCalled()
  expect(new Uint8Array(await load(0))).toEqual(new Uint8Array([3, 4, 2, 1]))
  expect(slice).toHaveBeenCalledExactlyOnceWith(34, 38)
  expect(
    modelBufferViews(data, 24, { ...json, buffers: [{ byteLength: 6, uri: 'model.bin' }] })
  ).toBeUndefined()
  expect(
    modelBufferViews(data, 24, {
      ...json,
      bufferViews: [{ ...json.bufferViews[0], extensions: {} }]
    })
  ).toBeUndefined()
  for (const byteOffset of [-1, 0.5, 3, Number.MAX_SAFE_INTEGER]) {
    expect(() =>
      modelBufferViews(data, 24, { ...json, bufferViews: [{ ...json.bufferViews[0], byteOffset }] })
    ).toThrow(/view exceeds/)
  }
  expect(modelBufferViews(data.slice(0, 39), 24, json)).toBeUndefined()
})

it('allows only isolated same-origin model scripts to run as phone workers', () => {
  const origin = 'https://host.test'
  for (const [file, type] of [
    ['dist/playback-model.js', 'module'],
    ['assets/playback-model-aU_2sL1v.js?v=10', 'module'],
    ['renderers/pptx-model.js', 'classic']
  ]) {
    const url = origin + '/' + file
    expect(modelWorkerEntry(url, origin)).toEqual({ url, type })
  }
  for (const url of [
    origin + '/index.js',
    origin + '/main.umd.js',
    'playback-model.js',
    origin + '/playback-model-thread.js',
    origin + '/playback-model-services.js',
    '',
    origin + '/playback-model-clip.js',
    'https://other.test/playback-model.js',
    'file:///assets/playback-model.js',
    'blob:https://host.test/playback-model.js',
    'https://user:pass@host.test/playback-model.js'
  ])
    expect(modelWorkerEntry(url, origin)).toBeUndefined()
})

describe('phone Morph surface', () => {
  function setup() {
    const { window } = new JSDOM('<main><b></b><i></i></main>', { url: 'https://host.test/' })
    const stage = window.document.querySelector('main')!
    const bounds = new window.DOMRect(0, 0, 800, 450)
    stage.getBoundingClientRect = () => bounds
    const source = stage.children[0]
    const target = stage.children[1]
    const pair = { id: 'one', stage, source, target, from: bounds, to: bounds, bounds }
    const clock = { currentTime: 500, playState: 'paused' } as Animation
    const projection = { bounds } as Parameters<ModelThread['play']>[1]
    const postMessage = vi.fn()
    const terminate = vi.fn()
    const released = vi.fn()
    let worker: Worker
    let frame: FrameRequestCallback
    Object.assign(window, {
      OffscreenCanvas: class {},
      createImageBitmap: vi.fn(),
      requestAnimationFrame(fn: FrameRequestCallback) {
        frame = fn
        return 1
      },
      cancelAnimationFrame: vi.fn(),
      Worker: class {
        postMessage = postMessage
        terminate = terminate
        constructor() {
          worker = this as unknown as Worker
        }
      }
    })
    const surface = {} as OffscreenCanvas
    window.HTMLCanvasElement.prototype.transferControlToOffscreen = () => surface
    const data = new ArrayBuffer(16)
    const thread = ModelThread.open(
      'https://host.test/playback-model.js',
      data,
      stage,
      new ModelBackdrop(),
      undefined,
      released
    )!
    const receive = (message: unknown) =>
      worker.onmessage!(new window.MessageEvent('message', { data: message }))
    receive('file-viewer:pptx-model:1')
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'open', canvas: surface, data, initial: undefined },
      [surface]
    )
    return {
      stage,
      postMessage,
      terminate,
      released,
      thread,
      receive,
      clock,
      tick: () => frame(0),
      play: () => thread.play(pair, projection, clock, 1000, () => true),
      close: () => {
        thread.dispose()
        window.close()
      }
    }
  }

  it('mounts before the first draw, coalesces seeks and ignores stale replies', async () => {
    const s = setup()
    try {
      s.receive('loaded')
      const old = s.play()
      s.tick()
      s.tick()
      expect(s.postMessage).toHaveBeenCalledTimes(2)
      const latest = s.play()
      expect(await old).toBeUndefined()
      s.receive({ turn: 1 })
      expect(s.stage.querySelector('canvas')).toBeNull()
      s.tick()
      expect(s.postMessage).toHaveBeenCalledTimes(3)
      const canvas = s.stage.querySelector('canvas')!
      expect(canvas.style.opacity).toBe('0')
      expect(canvas.hasAttribute('data-pptx-static-hidden')).toBe(true)
      expect(canvas.hasAttribute('data-pptx-model-scene')).toBe(false)
      expect(s.stage.querySelector('[data-pptx-model-playing]')).toBeNull()
      s.receive({ turn: 2 })
      const stop = await latest
      expect(s.stage.querySelectorAll('[data-pptx-model-playing]')).toHaveLength(2)
      expect(canvas.hasAttribute('data-pptx-model-scene')).toBe(true)
      expect(canvas.style.opacity).toBe('')
      s.tick()
      s.tick()
      expect(s.postMessage).toHaveBeenCalledTimes(3)
      s.clock.currentTime = 80
      s.tick()
      s.clock.currentTime = 700
      s.tick()
      s.clock.currentTime = 100
      s.receive({ turn: 2 })
      s.tick()
      expect(s.postMessage).toHaveBeenCalledTimes(5)
      expect(s.postMessage).toHaveBeenLastCalledWith({ type: 'frame', turn: 2, progress: 0.1 })
      stop!()
      s.receive({ turn: 2 })
      expect(s.stage.querySelector('canvas,[data-pptx-model-playing]')).toBeNull()
    } finally {
      s.close()
    }
  })

  it.each([false, true])(
    'releases a pending turn exactly once on exit or decoder failure (failure: %s)',
    async (failed) => {
      const s = setup()
      try {
        const live = s.play()
        if (failed) s.receive('failed')
        else s.thread.dispose()
        s.receive('loaded')
        s.receive({ turn: 1 })
        s.thread.dispose()
        expect(await live).toBeUndefined()
        expect(s.terminate).toHaveBeenCalledTimes(1)
        expect(s.released).toHaveBeenCalledExactlyOnceWith(failed)
        expect(s.stage.querySelector('canvas,[data-pptx-model-playing]')).toBeNull()
      } finally {
        s.close()
      }
    }
  )
})

it('shares the eased animation clock with offscreen rendering, including seeks and zero progress', () => {
  const clock = {
    currentTime: 500,
    effect: { getComputedTiming: () => ({ progress: 0 }) }
  } as unknown as Animation
  expect(modelProgress(clock, 1000)).toBe(0)
  expect(modelProgress({ currentTime: 500 } as Animation, 1000)).toBe(0.5)
  expect(modelProgress({ currentTime: 1300 } as Animation, 1000)).toBe(1)
  expect(modelProgress({ currentTime: -100 } as Animation, 1000)).toBe(0)
})

it('projects Morph onto the model viewport even when the still picture is tightly cropped', () => {
  const { DOMRect } = new JSDOM('').window
  const bounds = new DOMRect(40, 60, 400, 300)
  // At half scale both crops describe the same object centre and projection.
  const wide = modelWindow(bounds, new DOMRect(150, 170, 180, 80), 360, 160, 400)
  const tall = modelWindow(bounds, new DOMRect(200, 120, 80, 180), 160, 360, 400)
  expect(wide).toEqual({ x: 100, y: 50, width: 200, height: 200 })
  expect(tall).toEqual(wide)
  // The bottom-left corner is outside the slide, but part of the model is visible.
  const edge = modelWindow(bounds, new DOMRect(20, 330, 60, 10), 120, 20, 160)
  expect(edge).toEqual({ x: -30, y: -15, width: 80, height: 80 })
})

it('preserves the authored master and accelerates only the opaque sRGB two-stop mapping', async () => {
  const { window } = new JSDOM('<div></div>', { pretendToBeVisual: true })
  const doc = window.document
  const mount = (replace: (src: string) => string) => {
    const slide = doc.createElement('div')
    doc.body.append(slide)
    slide.className = 'slide'
    slide.innerHTML = replace(`<div class="slide-background"><div class="group-content">
      <svg class="drawing" style="width:640px;height:360px">
      <defs><pattern id="p" width="1" height="1" patternContentUnits="objectBoundingBox">
      <filter id="f" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/>
      <feComponentTransfer><feFuncR type="table" tableValues="0.2 1"/><feFuncG type="table" tableValues="0 0.4"/>
      <feFuncB type="table" tableValues="0 0.6"/></feComponentTransfer></filter>
      <image href="data:image/jpeg;base64,/9j/AA==" filter="url(#f)" preserveAspectRatio="none" width="1" height="1"/></pattern></defs>
      <rect width="640" height="360" fill="url(#p)" stroke="none"/></svg></div></div>`)
    return slide
  }
  const original = mount(s => s)
  const markup = original.innerHTML
  previewDuotone(original)
  previewDuotone(original)
  const layer = original.querySelector<HTMLElement>('[data-pptx-duotone]')!
  expect(original.querySelectorAll('[data-pptx-duotone]')).toHaveLength(1)
  expect(layer.style.backgroundColor).toBe('rgb(51, 0, 0)')
  expect(layer.querySelector<HTMLElement>('img + div')?.style.backgroundColor).toBe('rgb(204, 102, 153)')
  expect(layer.nextElementSibling).toBe(original.querySelector('svg'))
  // An eager first turn must not encode, decode and paint the master again.
  const next = mount(s => s)
  previewDuotone(next)
  const decode = vi.fn(async () => {})
  window.HTMLImageElement.prototype.decode = decode
  const bg = new ModelBackdrop()
  await bg.paint(original, next)
  expect(decode).not.toHaveBeenCalled()
  expect(doc.querySelector('canvas')).toBeNull()
  expect(doc.querySelectorAll('[data-pptx-duotone]')).toHaveLength(2)
  bg.restore()
  next.remove()
  layer.querySelector('img')!.dispatchEvent(new window.Event('error'))
  expect(original.innerHTML).toBe(markup)
  original.remove()
  previewDuotone(original)
  expect(original.innerHTML).toBe(markup)
  for (const [from, to] of [
    ['jpeg', 'png'], ['sRGB', 'linearRGB'], ['0 0.6', '0.6 0.1'], ['0.2 1', '0.2 0.4 1'],
    ['<image ', '<image opacity="0.7" '], ['<image ', '<image x="-12" '],
    ['<rect ', '<rect rx="24" '], ['url(#f)', 'url(#unknown)'],
    ['<rect ', '<rect filter="url(#f)" '], ['<svg ', '<svg opacity="0.75" '],
    ['<feColorMatrix ', '<feColorMatrix color-interpolation-filters="linearRGB" '],
    ['<feComponentTransfer>', '<feComponentTransfer in="SourceAlpha">'],
    ['stroke="none"', 'stroke="red"']
  ]) {
    const slide = mount(s => s.replace(from, to))
    previewDuotone(slide)
    expect(slide.querySelector('[data-pptx-duotone]'), to).toBeNull()
    slide.remove()
  }
  window.close()
})

it('reuses only identical filtered master drawings and restores both originals even after cancellation', async () => {
  const { window } = new JSDOM('<div></div>')
  const doc = window.document
  const page = (id: string, tone = '0 1', picture = 'data:image/png;base64,AA==') => {
    const node = doc.createElement('div')
    node.className = 'slide'
    node.innerHTML = `<div class="slide-background"><svg class="drawing css_${id}" style="width:320px;height:180px">
      <defs><pattern id="p${id}"><filter id="f${id}"><feComponentTransfer><feFuncR type="table" tableValues="${tone}"/></feComponentTransfer></filter><image href="${picture}" filter="url(#f${id})"/></pattern></defs>
      <rect width="320" height="180" fill="url(#p${id})"/></svg></div><div data-pptx-model="model"></div>`
    doc.body.append(node)
    return node.lastElementChild!
  }
  const a = page('1'), b = page('2'), c = page('3')
  const original = doc.querySelector('svg')
  const decode = vi.fn(async () => {})
  const pixel = vi.fn(() => ({ data: [42, 28, 64, 255] }))
  const ctx = { drawImage: vi.fn(), getImageData: pixel }
  window.HTMLImageElement.prototype.decode = decode
  Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', { value: () => ctx })
  const bg = new ModelBackdrop()
  await bg.paint(a, page('4', '1 0'))
  await bg.paint(a, page('5', '0 1', 'data:image/png;base64,AQ=='))
  const remote = page('6', '0 1', 'https://example.invalid/unused.png')
  await bg.paint(remote, page('7', '0 1', 'https://example.invalid/unused.png'))
  expect(decode).not.toHaveBeenCalled()
  const late = bg.paint(a, b)
  bg.restore()
  await late
  expect(doc.querySelector('canvas')).toBeNull()
  await bg.paint(a, b)
  expect(doc.querySelectorAll('canvas')).toHaveLength(2)
  expect(doc.querySelector('canvas[data-pptx-backdrop] + svg')).toBe(original)
  bg.restore()
  expect(doc.querySelector('svg')).toBe(original)
  await bg.paint(b, c)
  expect(doc.querySelectorAll('canvas')).toHaveLength(2)
  expect(decode).toHaveBeenCalledTimes(1)
  bg.restore()
  expect(doc.querySelector('canvas')).toBeNull()

  // An SVG can finish decoding while its nested bitmap still paints clear.
  // Never cover the slide with an empty canvas or cache that failed attempt.
  const retry = new ModelBackdrop()
  pixel.mockReturnValueOnce({ data: [0, 0, 0, 0] })
  await retry.paint(a, b)
  expect(doc.querySelector('canvas')).toBeNull()
  expect(doc.querySelector('svg')).toBe(original)
  await retry.paint(a, b)
  expect(doc.querySelectorAll('canvas')).toHaveLength(2)
  expect(decode).toHaveBeenCalledTimes(3)
  retry.restore()
  window.close()
})

it('shares identical embedded texture bytes until the last model releases them', async () => {
  const cache = new Map()
  const first = new ModelImages(cache)
  const second = new ModelImages(cache)
  const third = new ModelImages(cache)
  const close = vi.fn()
  const decode = vi.fn(async () => ({ close }))
  const parser = {
    json: {
      textures: [{ source: 0, sampler: 0 }],
      images: [{ mimeType: 'image/png', bufferView: 0 }],
      samplers: [{ minFilter: 9985 }],
      bufferViews: [{ buffer: 0, byteLength: 65537 }]
    },
    associations: new Map()
  } as unknown as Parameters<ModelImages['load']>[0]
  const buffer = new ArrayBuffer(65545)
  const view = new DataView(buffer)
  view.setUint32(0, 65537, true)
  view.setUint32(4, 0x004e4942, true)
  view.setUint32(8, 0x89504e47)
  view.setUint32(12, 0x0d0a1a0a)
  view.setUint32(20, 0x49484452)
  view.setUint32(24, 4096)
  view.setUint32(28, 2048)
  vi.stubGlobal('createImageBitmap', decode)
  vi.stubGlobal('window', {
    innerWidth: 430,
    devicePixelRatio: 3,
    matchMedia: () => ({ matches: true })
  })
  try {
    const prime = vi.fn()
    const cancel = vi.fn()
    first.subscribe(prime)
    const unsubscribe = second.subscribe(cancel)
    expect(first.load(parser, 0, buffer.slice(0, -1), 0)).toBeNull()
    const a = first.load(parser, 0, buffer, 0)
    const b = second.load(parser, 0, buffer.slice(0), 0)
    const [left, right] = await Promise.all([a, b])
    unsubscribe()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(prime).toHaveBeenCalledExactlyOnceWith(left)
    expect(cancel).not.toHaveBeenCalled()
    expect(decode).toHaveBeenCalledTimes(1)
    expect(decode).toHaveBeenCalledWith(
      expect.any(Blob),
      expect.objectContaining({ resizeWidth: 1024, resizeHeight: 512 })
    )
    expect(left).not.toBe(right)
    expect(left!.source).toBe(right!.source)
    const distinct = buffer.slice(0)
    new Uint8Array(distinct)[65544] = 1
    const other = await third.load(parser, 0, distinct, 0)
    expect(decode).toHaveBeenCalledTimes(2)
    expect(other!.source).not.toBe(left!.source)
    const release = vi.fn()
    left!.addEventListener('dispose', release)
    left!.dispose()
    first.dispose()
    expect(release).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(close).not.toHaveBeenCalled()
    right!.dispose()
    second.dispose()
    await Promise.resolve()
    expect(close).toHaveBeenCalledTimes(1)
    expect(cache.size).toBe(1)
    other!.dispose()
    third.dispose()
    await Promise.resolve()
    expect(close).toHaveBeenCalledTimes(2)
    expect(cache.size).toBe(0)
  } finally {
    first.dispose()
    second.dispose()
    third.dispose()
    vi.unstubAllGlobals()
  }
})

it('releases a held or loading model on exit without releasing a sibling or a later replay', async () => {
  const dom = new JSDOM('<div></div><div></div>', { pretendToBeVisual: true })
  const [first, second] = dom.window.document.querySelectorAll('div')
  const models = new ModelTimelines()
  const released: string[] = []
  const pose: Pose = {
    rotation: [0, 0, 0],
    pre: [0, 0, 0],
    post: [0, 0, 0],
    scale: [1, 1, 1],
    unit: 1,
    camera: [0, 0, 2],
    target: [0, 0, 0],
    up: [0, 1, 0],
    fov: 45,
    viewport: 300
  }
  try {
    const old = models.add(first, pose, () => released.push('first'))
    old.canvas = first.appendChild(dom.window.document.createElement('canvas'))
    first.setAttribute('data-pptx-model-active', '')
    models.add(second, pose, () => released.push('second'))
    first.setAttribute('data-pptx-playback-hidden', '')
    await Promise.resolve()
    expect(first.querySelector('canvas')).toBeNull()
    expect(first.hasAttribute('data-pptx-model-active')).toBe(false)
    expect(released).toEqual(['first'])
    first.removeAttribute('data-pptx-playback-hidden')
    models.add(first, pose, () => released.push('replay'))
    models.remove(old)
    expect(models.size).toBe(2)
    models.dispose()
    expect(released).toEqual(['first', 'second', 'replay'])
  } finally {
    models.dispose()
    dom.window.close()
  }
})

const slide = (content: string) =>
  parse('<p:sld><p:transition>' + content + '</p:transition></p:sld>', { simplify: true })

describe('authored transition options', () => {
  it('keeps both stationary halves of a two-page spread at full height and folds around its spine', () => {
    for (const aspect of [9 / 16, 1.5]) {
      for (const incoming of [false, true]) {
        const mesh = buildSurface(
          { effect: 'pageCurl', duration: 1100, doublePage: true },
          aspect,
          incoming
        )
        const still = incoming ? 1 : 0
        for (const t of [0, 0.3, 0.5, 0.8, 1]) {
          expect(mesh.vertex(mesh.faces[0], [still, 1], t)).toEqual([still, 1, 0])
          expect(mesh.vertex(mesh.faces[0], [0.5, 1], t)).toEqual([0.5, 1, 0])
        }
        const edge = mesh.vertex(mesh.faces[0], [1 - still, 1], 0.5)
        expect(edge[0]).toBeCloseTo(0.5)
        expect(edge[2]).toBeGreaterThan(0)
      }
    }
  })

  it('opens curtains at the shared seam and propagates ripples toward the specified corner', () => {
    const mesh = buildSurface({ effect: 'curtains', duration: 1000 }, 9 / 16)
    const edges = mesh.faces.filter((f) => f.polygon.some((p) => p[0] === 0.5 && p[1] === 0))
    const x = edges.map((f) => mesh.vertex(f, [0.5, 0], 0.5)[0])
    expect(Math.min(...x)).toBeLessThan(0.25)
    expect(Math.max(...x)).toBeGreaterThan(0.75)
    expect(waveOrigin('rd')).toEqual([0, 0])
    expect(waveOrigin('lu')).toEqual([1, 1])
    expect(waveOrigin()).toEqual([0.5, 0.5])
  })

  it.each(['horizontal', 'vertical'] as const)(
    'staggers the %s comb without separating incoming and outgoing strips',
    (orientation) => {
      const options = { effect: 'comb', duration: 1000, orientation } as const
      const start = buildSurface(options, 9 / 16)
      const end = buildSurface(options, 9 / 16, true)
      const axis = orientation === 'vertical' ? 1 : 0
      const movement = start.faces.map((f) => {
        const a = start.vertex(f, f.center, 0.5)[axis] - f.center[axis]
        const b = end.vertex(f, f.center, 0.5)[axis] - f.center[axis]
        expect(Math.abs(a - b)).toBeCloseTo(1)
        return Math.abs(a)
      })
      expect(movement.at(-1)!).toBeGreaterThan(movement[0] + 0.3)
    }
  )
  it('pulls one printed page from the binding and lifts the front before exposing the next sheet', () => {
    const sheet = buildSurface({ effect: 'pageCurl', duration: 1200 }, 9 / 16)
    const face = sheet.faces.at(-1)!
    expect(sheet.vertex(face, [1, 0], 0.24)[0]).toBeGreaterThan(0.97)
    expect(sheet.vertex(face, [1, 0], 0.5)[0]).toBeGreaterThan(0.7)
    expect(sheet.vertex(face, [0.5, 0], 0.5)[2]).toBeGreaterThan(0.05)
    expect(sheet.vertex(face, [1, 0], 0.88)[0]).toBeLessThan(0)
  })
  it('tips the top of the falling page away from the screen and keeps its lower edge planted', () => {
    for (const [w, h] of [[960, 540], [720, 960]]) {
      const { outgoing, incoming } = transitionFrames({ effect: 'fallOver', duration: 1400 }, w, h)
      const angles = outgoing!.map((key) => parseFloat(String(key.transform).split('rotateX(')[1]))
      expect(angles[6]).toBeGreaterThan(5)
      expect(angles[6]).toBeLessThan(20)
      expect(angles[9]).toBeGreaterThan(35)
      expect(angles[9]).toBeLessThan(65)
      expect(angles.at(-1)).toBeGreaterThan(90)
      expect(incoming.every((key) => key.zIndex === 1 && key.opacity === 1)).toBe(true)
      for (const [i, key] of outgoing!.entries()) {
        const [, lift, depth] = String(key.transform).split('translate3d(')[1].split(',').map(parseFloat)
        const a = angles[i] * Math.PI / 180
        expect(depth + h * Math.sin(a) / 2).toBeCloseTo(0)
        expect(lift + h * Math.cos(a) / 2).toBeCloseTo(h / 2)
      }
    }
  })
  it('shows the back of Flip at mid-time and gives both Gallery pages a shared horizon', () => {
    for (const direction of ['left', 'right'] as const) {
      const flip = transitionFrames({ effect: 'flip', direction, duration: 1200 })
      const back = flip.incoming.find((key) => key.offset === 0.5)!
      expect(back.opacity).toBe(1)
      expect(Math.abs(parseFloat(String(back.transform).split('rotateY(')[1]))).toBeLessThan(78)
      const gallery = transitionFrames({ effect: 'gallery', direction, duration: 1600 }, 960, 540)
      const position = (frame: Keyframe) =>
        String(frame.transform).split('translate3d(')[1].split(',').map(parseFloat)
      const [x, y, z] = position(gallery.outgoing!.find((key) => key.offset === 0.5)!)
      const [nx, ny, nz] = position(gallery.incoming.find((key) => key.offset === 0.5)!)
      expect([y, ny]).toEqual([0, 0])
      expect(nz).toBeGreaterThan(z)
      expect(Math.sign(nx - x)).toBe(direction === 'left' ? 1 : -1)
    }
  })
  it('opens doors into the room, with the outer rails advancing and the new slide uncovered in time', () => {
    for (const orientation of ['horizontal', 'vertical'] as const) {
      const doors = buildSurface({ effect: 'doors', orientation, duration: 1400 }, 9 / 16)
      const panel = doors.faces[0]
      const hinge = doors.vertex(panel, [0, 0], 0.5)
      const seam = doors.vertex(panel, [0.5, 0.5], 0.5)
      expect(hinge[2]).toBeGreaterThan(0)
      expect(seam[2]).toBeGreaterThan(hinge[2])
      expect(doors.alpha(panel, 0.5)).toBeGreaterThan(0.4)
      expect(doors.alpha(panel, 0.5)).toBeLessThan(0.7)
      expect(doors.alpha(panel, 0.75)).toBe(0)
    }
  })
  it('pulls the middle of the Prestige sheet ahead of the corners without losing the lower edge early', () => {
    const sheet = buildSurface({ effect: 'prestige', duration: 1800 }, 0.75)
    const face = sheet.faces[0]
    const y = (x: number) => sheet.vertex(face, [x, 1], 0.64)[1]
    expect(y(0.5)).toBeLessThan(Math.min(y(0), y(1)) - 0.15)
    expect(y(0.5)).toBeGreaterThan(0.4)
    expect(y(0)).toBeGreaterThan(0.7)
    expect(sheet.vertex(face, [1, 1], 0.9)[1]).toBeLessThan(0)
  })
  it('closes the box before the inward zoom hold, leaving the shape filter unchanged', () => {
    const keys = transitionFrames({ effect: 'zoom', duration: 1400, inward: true }).incoming
    const hold = keys.find((key) => key.offset === 0.5)
    expect(hold?.clipPath).toBe(keys.at(-1)?.clipPath)
    expect(keys[0].clipPath).not.toBe(hold?.clipPath)
    expect(revealFrames('box', 'in')).toHaveLength(2)
  })
  it('eases the vertical inside prism into the shared hinge', () => {
    const pair = transitionFrames({
      effect: 'prism',
      direction: 'up',
      inverted: true,
      duration: 1000
    })
    const angle = (i: number) =>
      Math.abs(parseFloat(String(pair.outgoing![i].transform).split('rotateX(')[1]))
    expect(angle(3)).toBeLessThan(20)
    expect(angle(6)).toBe(45)
    expect(angle(9)).toBeGreaterThan(70)
  })
  it('keeps all four prism camera configurations distinct and preserves two camera planes for Prestige', () => {
    const midpoints = [false, true].flatMap((content) =>
      [false, true].map((inverted) => {
        const pair = transitionFrames({ effect: 'prism', duration: 1000, content, inverted })
        return pair.incoming[6].transform
      })
    )
    expect(new Set(midpoints).size).toBe(4)
    const pair = transitionFrames({ effect: 'prestige', duration: 1000 })
    expect(pair.incoming.every((frame) => frame.zIndex === 1)).toBe(true)
    expect(pair.outgoing?.every((frame) => frame.zIndex === 2)).toBe(true)
    expect(new Set(pair.incoming.map((frame) => frame.transform)).size).toBeGreaterThan(4)
    expect(pair.incoming[6].transform).toBe(pair.incoming.at(-1)?.transform)
  })
  it('keeps Reveal content in place and preserves a through-black midpoint', () => {
    for (const throughBlack of [true, false]) {
      const { incoming, outgoing } = transitionFrames({
        effect: 'reveal',
        duration: 600,
        direction: 'right',
        throughBlack
      })
      expect(outgoing?.[1]).toMatchObject({ opacity: 0, offset: 0.5 })
      expect(incoming[1]).toMatchObject({ opacity: 0, offset: 0.5 })
      expect([...incoming, ...outgoing!].every((k) => !k.transform)).toBe(true)
    }
  })
  it('keeps the reverse wheel presentation behaviour independent of forward wheels and shape animations', () => {
    const render = (effect: 'wheelReverse' | 'wheel', spokes?: number) =>
      transitionFrames({ effect, duration: 900, spokes }).incoming
    expect(render('wheelReverse')).toEqual(revealFrames('wheel', '4reverse'))
    expect(render('wheelReverse', 4)).toEqual(revealFrames('wheel', '4reverse'))
    for (const spokes of [1, 2, 3, 8]) {
      expect(render('wheelReverse', spokes)).toEqual(revealFrames('wheel', '1reverse'))
      expect(render('wheel', spokes)).toEqual(revealFrames('wheel', String(spokes)))
    }
  })
  it('moves the diagonal gradient toward the authored corner and retains hard strips for shapes', () => {
    const base = { effect: 'strips', duration: 1300 } as const
    vi.stubGlobal('CSS', { supports: () => false })
    try {
      expect(transitionFrames(base).incoming).toEqual(revealFrames('strips', 'lu'))
      vi.stubGlobal('CSS', { supports: () => true })
      for (const [variant, axis] of [
        ['lu', 'bottom right'], ['ru', 'bottom left'], ['rd', 'top left'], ['ld', 'top right']
      ] as const) {
        const frames = transitionFrames({ ...base, variant }).incoming
        expect(frames[0].maskImage).toContain('to ' + axis)
        expect(frames[0].maskSize).toBe('300% 300%')
        expect(frames.at(-1)?.maskImage).toBe(frames[0].maskImage)
        expect(frames.at(-1)?.maskPosition).not.toBe(frames[0].maskPosition)
        expect(revealFrames('strips', variant)[0].clipPath).toContain('polygon')
      }
      const plus = transitionFrames({ effect: 'plus', duration: 850 }).incoming
      expect(plus[0].maskComposite).toBe('add')
      expect(plus[0].maskPosition).toBe('center')
      expect(plus.at(-1)?.maskSize).not.toBe(plus[0].maskSize)
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('fades the newsflash in as it makes a single counterclockwise turn', () => {
    const keys = transitionFrames({ effect: 'newsflash', duration: 850 }).incoming
    expect(keys[0]).toMatchObject({ opacity: 0, transform: 'scale(0) rotate(360deg)' })
    expect(keys.at(-1)).toMatchObject({ opacity: 1, transform: 'scale(1) rotate(0deg)' })
    expect(keys.some(key => Number(key.opacity) > 0 && Number(key.opacity) < 1)).toBe(true)
  })
  it('feathers slide wipes and both split axes only with support for CSS masks', () => {
    const wipe = { effect: 'wipe', direction: 'up', duration: 700 } as const
    vi.stubGlobal('CSS', { supports: () => false })
    try {
      expect(transitionFrames(wipe).incoming[0].maskImage).toBeUndefined()
      vi.stubGlobal('CSS', { supports: () => true })
      const frames = transitionFrames(wipe).incoming
      expect(frames[0].maskImage).toContain('to bottom')
      expect(frames.at(-1)?.maskPosition).toBe('0% 100%')
      const split = { effect: 'split', duration: 700, orientation: 'vertical' } as const
      expect(transitionFrames(split).incoming[0]).toMatchObject({
        maskComposite: 'intersect',
        maskSize: '200% 100%'
      })
      expect(
        transitionFrames({ ...split, inward: true, orientation: 'horizontal' }).incoming[0]
      ).toMatchObject({ maskComposite: 'add', maskSize: '100% 200%' })
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('preserves a timed blackout on cut and the movement on either side of a flythrough', () => {
    const cut = getSlidePlayback(slide('<p:cut thruBlk="1"/>')).transition
    expect(cut.duration).toBeGreaterThan(0)
    expect(transitionFrames(cut).incoming[0]).toMatchObject({ opacity: 0, easing: 'steps(1, end)' })
    const through = getSlidePlayback(slide('<p14:flythrough dir="in" thruBlk="true"/>')).transition
    const frames = transitionFrames(through)
    expect(frames.outgoing?.[1]).toMatchObject({ opacity: 0, transform: 'scale(.3)' })
    expect(frames.incoming[1]).toMatchObject({ opacity: 0, transform: 'scale(2.2)' })
  })

  it('travels through both planes on a fly-through and keeps a continuous surface on zoom', () => {
    const forward = transitionFrames({ effect: 'flythrough', duration: 800 })
    expect(forward.incoming[0].zIndex).not.toBe(forward.outgoing?.[0].zIndex)
    for (const inward of [true, false]) {
      const pair = transitionFrames({ effect: 'flythrough', duration: 800, inward })
      expect(pair.outgoing?.[0].transform).toBe('scale(1)')
      expect(pair.incoming.at(-1)?.transform).toBe('scale(1)')
      expect(pair.outgoing?.at(-1)?.transform).not.toBe(pair.incoming[0].transform)
      const surface = buildSurface({ effect: 'warp', duration: 900, inward }, 0.5625)
      expect(surface.faces).toHaveLength(1)
    }
  })

  it('respects inward warp, vortex direction and independent fold layouts', () => {
    const geometry = (
      effect: PptxSlideTransition['effect'],
      extra: Partial<PptxSlideTransition> = {}
    ) => buildSurface({ effect, duration: 800, ...extra }, 0.5625)
    const warp = geometry('warp'),
      reverse = geometry('warp', { inward: true })
    const z = warp.vertex(warp.faces[0], [0, 0], 0.5)[2]
    expect(reverse.vertex(reverse.faces[0], [0, 0], 0.5)[2]).toBeCloseTo(-z)
    const left = geometry('vortex', { direction: 'left' })
    const up = geometry('vortex', { direction: 'up' })
    expect(left.vertex(left.faces[0], [0, 0], 0.5)).not.toEqual(up.vertex(up.faces[0], [0, 0], 0.5))
    expect(geometry('origami').faces).not.toEqual(geometry('airplane').faces)
  })
  it('retains the particle topology, prism configuration and both mirror axes', () => {
    const effect = (markup: string) => getSlidePlayback(slide(markup)).transition
    expect(effect('<p14:glitter dir="d" pattern="hexagon"/>')).toMatchObject({
      direction: 'down',
      pattern: 'hexagon'
    })
    expect(effect('<p14:shred dir="in" pattern="rectangle"/>')).toMatchObject({
      inward: true,
      pattern: 'rectangle'
    })
    expect(effect('<p14:shred/>')).toMatchObject({ inward: true, pattern: 'strip' })
    expect(effect('<p14:shred dir="out"/>')).toMatchObject({ inward: false, pattern: 'strip' })
    expect(effect('<p14:prism isInverted="1" isContent="true"/>')).toMatchObject({
      inverted: true,
      content: true
    })
    expect(effect('<p15:prstTrans prst="origami" invX="1" invY="true"/>')).toMatchObject({
      mirrorX: true,
      mirrorY: true
    })
    expect(effect('<p14:ripple dir="rd"/>')).toMatchObject({ variant: 'rd' })
  })
})

describe('incremental slideshow preparation', () => {
  it('parses the slide skeleton without feeding embedded pixels to the HTML parser', () => {
    const { window } = new JSDOM()
    const doc = window.document
    const jpeg = 'data:image/jpeg;base64,' + 'aaab'.repeat(40000)
    const png = 'data:image/png;base64,' + 'BB+/'.repeat(12500)
    const html =
      `<section class="slide"><div><img src='${jpeg}' onload="bad()"></div>` +
      `<video controls poster="${png}"></video><img src="${jpeg}">` +
      `<a href="javascript:alert(1)">test</a></section>`
    const expected = sanitizePptxMarkup(doc, html).firstElementChild!.outerHTML
    const parse = vi.spyOn(window.Element.prototype, 'innerHTML', 'set')
    try {
      const steps = preparePptxSlide(doc, html)
      let step = steps.next()
      while (!step.done) step = steps.next()
      expect(step.value?.outerHTML).toBe(expected)
      expect(step.value?.querySelectorAll('img[src],video[poster]')).toHaveLength(3)
      expect(step.value?.querySelector('[onload],[href]')).toBeNull()
      const sizes = parse.mock.calls.map(([s]) => String(s).length)
      expect(Math.max(...sizes)).toBeLessThan(1024)
    } finally {
      parse.mockRestore()
      window.close()
    }
  })

  it('lets navigation cancel picture preparation before parsing a whole image-heavy slide', () => {
    const { window } = new JSDOM()
    const doc = window.document
    const picture = '<img src="data:image/png;base64,' + 'ABCD'.repeat(18000) + '">'
    const html = '<section class="slide">' + picture.repeat(8) + '</section>'
    const parse = vi.spyOn(window.Element.prototype, 'innerHTML', 'set')
    try {
      const steps = preparePptxSlide(doc, html)
      expect(steps.next().done).toBe(false)
      expect(steps.return(null).done).toBe(true)
      expect(parse).not.toHaveBeenCalled()
      expect(doc.querySelector('img')).toBeNull()
    } finally {
      parse.mockRestore()
      window.close()
    }
  })

  it('preserves literal markup and ambiguous media attributes during incremental preparation', () => {
    const { window } = new JSDOM()
    const doc = window.document
    const png = 'data:image/png;base64,' + 'QUJD'.repeat(18000)
    try {
      for (const body of [
        `<img src="https://example.invalid" src="${png}"><img src="${png}">`,
        `<div title='a src="${png}"'>some text</div><img data-src="${png}">`,
        `<span>literal src='${png}'</span><img src="data:,fvImage0">`,
        `<div><img src="${png}!" onerror="bad()"><video poster="${png}"></video></div>`,
        `<img src="data:image/jpeg;base64,QUJ&#68;"><img src="${png}">`,
        `<svg><image href="${png}"/></svg><img src="${png}">`
      ]) {
        const html = '<section class="slide">' + body + '</section>'
        const expected = sanitizePptxMarkup(doc, html).firstElementChild!.outerHTML
        const steps = preparePptxSlide(doc, html)
        let next = steps.next()
        while (!next.done) next = steps.next()
        expect(next.value?.outerHTML).toBe(expected)
      }
    } finally {
      window.close()
    }
  })

  it('keeps large pictures out of a second HTML round trip without bypassing sanitization', () => {
    const { window } = new JSDOM()
    const doc = window.document
    const src = 'data:image/png;base64,' + 'AAAB'.repeat(16384)
    const html =
      '<section class="slide" style="position:fixed;color:navy">' +
      '<div><img src="' +
      src +
      '" onerror="bad()"></div>' +
      '<img src="https://example.invalid/image.png">' +
      '<video poster="' +
      src +
      '" controls></video><script>bad()</script>' +
      '<video poster="https://example.invalid/poster.jpg"></video>' +
      '<svg><image href="https://example.invalid/texture.png" /></svg></section>'
    const expected = sanitizePptxMarkup(doc, html).firstElementChild!.outerHTML
    const serialize = vi.spyOn(window.Element.prototype, 'outerHTML', 'get')
    const steps = preparePptxSlide(doc, html)
    let step = steps.next()
    let yields = 0
    while (!step.done) {
      yields++
      step = steps.next()
    }
    const serialized = serialize.mock.results.some((result) => result.value?.includes(src))
    serialize.mockRestore()
    const slide = step.value!
    expect(slide.outerHTML).toBe(expected)
    expect(slide.querySelectorAll('[poster],[src]')).toHaveLength(2)
    expect(slide.querySelector('script,[onerror],[href]')).toBeNull()
    expect(slide.isConnected).toBe(false)
    expect(serialized).toBe(false)
    // The shell and each media block offer a separate scheduling point.
    expect(yields).toBeGreaterThanOrEqual(5)
    window.close()
  })

  it('yields between drawings and preserves the ordinary sanitized DOM, order, IDs and namespaces', () => {
    const doc = new JSDOM().window.document
    const body =
      '<svg width="100"><defs><linearGradient id="a"><stop offset="1"/></linearGradient></defs><path fill="url(#a)" d="M0 0L100 0Z"/></svg>'
    const block =
      '<div style="color:red" data-office-shape="2"><a href="#x" target="_blank">label</a></div>'
    const html = '<div class="slide"><!--note-->' + (block + ' text ' + body).repeat(15) + '</div>'
    const expected = sanitizePptxMarkup(doc, html).firstElementChild!.outerHTML
    const steps = preparePptxSlide(doc, html)
    let step = steps.next(),
      ticks = 0
    while (!step.done) {
      ticks++
      step = steps.next()
    }
    expect(ticks).toBeGreaterThan(1)
    expect(step.value?.outerHTML).toBe(expected)
    expect(step.value?.isConnected).toBe(false)
  })
})

describe('PowerPoint surfaces and authored animation tracks', () => {
  it('resolves the two discrete Color Reveal channels independently and rejects malformed theme values', () => {
    const track = (property: string, hlink = '224488') =>
      visualAction(
        'p:anim',
        {
          attrs: { valueType: 'clr', calcmode: 'discrete' },
          'p:tavLst': {
            'p:tav': ['accent2', 'hlink'].map((val, index) => ({
              attrs: { tm: String(index * 50000) },
              'p:val': { 'p:clrVal': { 'a:schemeClr': { attrs: { val } } } }
            }))
          }
        },
        property,
        (name: string) => (name === 'accent2' ? '224466' : hlink)
      )
    expect(track('style.color')).toEqual({
      kind: 'discrete',
      property: 'color',
      values: [
        { offset: 0, value: '#224466' },
        { offset: 0.5, value: '#224488' },
        { offset: 1, value: '#224488' }
      ]
    })
    expect(track('fillcolor')).toMatchObject({ kind: 'discrete', property: 'fill' })
    expect(track('style.color', 'url(//invalid)')).toBeUndefined()
    expect(track('background')).toBeUndefined()
  })

  it('holds the Zip origin until its motion track takes over and restricts font changes to one family', () => {
    const set = (name: string, val: string) =>
      visualAction('p:set', { 'p:to': { 'p:strVal': { attrs: { val } } } }, name)
    const box = { width: 1000, height: 500, x: 250, y: 100, w: 200, h: 50 }
    const frames = (name: string, val: string) =>
      geometryFrames({ ...set(name, val), duration: 770 }, box)
    expect(frames('ppt_x', '(0.5)').map((f) => f.translate)).toEqual(['250px 0px', '250px 0px'])
    const y = frames('ppt_y', '(#ppt_y+0.4)')
    expect(y).toHaveLength(2)
    for (const f of y) expect(parseFloat(String(f.translate).split(' ')[1])).toBeCloseTo(200)
    expect(set('ppt_x', 'eval(1)')).toBeUndefined()
    expect(set('style.fontFamily', '黑体')).toEqual({
      kind: 'textStyle',
      property: 'fontFamily',
      value: '"黑体"'
    })
    expect(set('style.fontFamily', 'Aptos Display')).toHaveProperty('value', '"Aptos Display"')
    for (const bad of ['a,b', 'a";color:red', 'url(//invalid)', 'var(--font)', 'x'.repeat(130)]) {
      expect(set('style.fontFamily', bad)).toBeUndefined()
    }
  })

  it('binds the authored width, rotation and colour setters for Flip, Shimmer, Drop and Brush', () => {
    const box = { width: 1000, height: 500, x: 250, y: 100, w: 200, h: 50 }
    const track = (property: string, by: string) =>
      visualAction('p:anim', { attrs: { by, calcmode: 'lin', valueType: 'num' } }, property)
    const flip = geometryFrames({ ...track('ppt_w', '(-#ppt_w*2)'), duration: 500 }, box)
    expect(flip.map((f) => f.transform)).toEqual(['scaleX(1)', 'scaleX(-1)'])
    const shimmer = geometryFrames({ ...track('ppt_x', '(ppt_w*.10)'), duration: 500 }, box)
    expect(parseFloat(String(shimmer[1].translate))).toBeCloseTo(20)
    const to = (key: string, val: string) => ({ 'p:to': { [key]: { attrs: { val } } } })
    expect(visualAction('p:set', to('p:strVal', '-45.0'), 'style.rotation')).toMatchObject({
      from: -45,
      to: -45
    })
    const paint = { 'p:to': { 'p:clrVal': { 'a:schemeClr': { attrs: { val: 'accent2' } } } } }
    expect(visualAction('p:set', paint, 'fillcolor', () => '44aa11')).toMatchObject({
      property: 'fill',
      from: '#44aa11',
      to: '#44aa11'
    })
    expect(visualAction('p:set', paint, 'style.color', () => 'url(http://invalid)')).toBeUndefined()
    expect(track('ppt_x', 'foo(1)')).toBeUndefined()
  })

  it('retains the short bold flash and the final visible state of Blink without accepting arbitrary CSS', () => {
    const track = (property: string, values: [string, string][]) =>
      visualAction(
        'p:anim',
        {
          attrs: { valueType: 'str', calcmode: 'discrete' },
          'p:tavLst': {
            'p:tav': values.map(([tm, val]) => ({
              attrs: { tm },
              'p:val': { 'p:strVal': { attrs: { val } } }
            }))
          }
        },
        property
      )
    const flash = track('style.fontWeight', [
      ['0', 'normal'],
      ['50000', 'bold'],
      ['60000', 'normal']
    ])
    expect(flash?.values.map((v: { offset: number }) => v.offset)).toEqual([0, 0.5, 0.6, 1])
    const blink = track('style.visibility', [
      ['0', 'hidden'],
      ['50%', 'visible']
    ])
    expect(blink?.values.at(-1)).toEqual({ offset: 1, value: 'visible' })
    expect(track('style.visibility', [['0', 'inherit']])).toBeUndefined()
    expect(
      track('style.fontWeight', [
        ['50000', 'bold'],
        ['0', 'normal']
      ])
    ).toBeUndefined()
  })
  it.each([
    'airplane',
    'origami',
    'pageCurl',
    'peelOff',
    'curtains',
    'prestige',
    'blinds',
    'checker',
    'comb',
    'drape',
    'crush',
    'fracture',
    'wind',
    'glitter',
    'honeycomb',
    'shred',
    'vortex',
    'ripple',
    'warp',
    'doors',
    'window',
    'blinds3d'
  ] as const)('covers the complete outgoing slide at rest and deforms it during %s', (effect) => {
    for (const aspect of [0.5625, 1.5]) {
      const params: PptxSlideTransition = {
        effect,
        duration: 700,
        orientation: 'vertical',
        mirrorX: true,
        mirrorY: true
      }
      const scene = buildSurface(params, aspect)
      let area = 0,
        displaced = 0
      for (const face of scene.faces) {
        let twiceArea = 0
        for (let i = 0; i < face.polygon.length; i++) {
          const p = face.polygon[i],
            q = face.polygon[(i + 1) % face.polygon.length]
          twiceArea += p[0] * q[1] - q[0] * p[1]
          const start = scene.vertex(face, p, 0)
          expect(start[0]).toBeCloseTo(p[0], 6)
          expect(start[1]).toBeCloseTo(p[1], 6)
          expect(start[2]).toBeCloseTo(0, 6)
          const mid = scene.vertex(face, p, 0.55)
          expect(mid.every(Number.isFinite)).toBe(true)
          if (Math.hypot(mid[0] - p[0], mid[1] - p[1], mid[2]) > 0.001) displaced++
        }
        area += Math.abs(twiceArea) / 2
      }
      expect(area).toBeCloseTo(1, 6)
      expect(displaced).toBeGreaterThan(0)
      expect(scene.faces.length).toBeLessThanOrEqual(128)
    }
  })
  it.each([0.5625, 1.5])(
    'keeps the wind sheet joined and lifts it with its leading edge at aspect %s',
    (aspect) => {
      const mesh = buildSurface({ effect: 'wind', duration: 1000 }, aspect)
      const seen = new Map<string, number[]>()
      for (const face of mesh.faces) {
        for (const p of face.polygon) {
          const v = mesh.vertex(face, p, 0.55)
          const key = p.map((n) => n.toFixed(4)).join()
          if (seen.has(key)) v.forEach((value, i) => expect(value).toBeCloseTo(seen.get(key)![i]))
          seen.set(key, v)
        }
      }
      expect(seen.get('0.0000,1.0000')![0]).toBeGreaterThan(0.2)
      expect(seen.get('0.0000,1.0000')![1]).toBeLessThan(0.9)
    }
  )

  it('folds the paper bird before takeoff and mirrors the whole wing stroke', () => {
    const bird = buildSurface({ effect: 'origami', duration: 2400 }, 9 / 16)
    const inverse = buildSurface(
      { effect: 'origami', duration: 1300, mirrorX: true, mirrorY: true },
      9 / 16
    )
    for (const t of [0, 0.09, 0.22, 0.4, 0.65, 0.83, 1]) {
      for (const f of bird.faces) {
        const other = inverse.faces[f.order]
        for (const [index, point] of f.polygon.entries()) {
          const [u, v, z] = bird.vertex(f, point, t)
          const mirrored = inverse.vertex(other, other.polygon[index], t)
          expect(mirrored[0]).toBeCloseTo(1 - u, 6)
          expect(mirrored[1]).toBeCloseTo(1 - v, 6)
          expect(mirrored[2]).toBeCloseTo(z, 6)
        }
      }
    }
    const v = (x: number, y: number, t: number) => bird.vertex(bird.faces[0], [x, y], t)
    expect(v(1, 0.5, 0.25)[1]).toBeLessThan(v(0, 0.5, 0.25)[1])
    expect(v(0.5, 1, 0.25)[1] - v(0.5, 0, 0.25)[1]).toBeGreaterThan(0.6)
    expect(v(0, 0.5, 0.7)[0]).toBeGreaterThan(0.6)
    expect(v(0, 0.5, 1)[0]).toBeGreaterThan(1)
    expect(v(0.5, 1, 0.44)[2]).not.toBeCloseTo(v(0.5, 1, 0.57)[2], 2)
  })

  it('separates the cut corners, banks the folded plane and holds it until launch', () => {
    for (const mirrorY of [false, true]) {
      const mesh = buildSurface({ effect: 'airplane', duration: 1200, mirrorY }, 9 / 16)
      const tip = [0.5, mirrorY ? 1 : 0] as const
      const tips = (t: number) => mesh.faces.map((f) => mesh.vertex(f, tip, t))
      const wings = tips(0.2).filter(([x]) => x > 0.4 && x < 0.6)
      expect(wings.length).toBe(mesh.faces.length - 2)
      for (const point of wings) expect(point).toEqual(wings[0])
      const at = (t: number) => tips(t)[1]
      expect(at(0.74)[0]).toBeLessThan(at(0.37)[0])
      expect(Math.abs(at(0.74)[1] - tip[1])).toBeGreaterThan(0.4)
      expect(at(0.98)[0]).toBeGreaterThan(1)
      expect(mesh.alpha(mesh.faces[1], 0.87)).toBe(1)
      expect(mesh.alpha(mesh.faces[0], 0.36)).toBe(0)
    }
  })

  it.each(['horizontal', 'vertical'] as const)(
    'joins both visible faces of a %s blind along the same moving edge',
    (orientation) => {
      const params = { effect: 'blinds', orientation, duration: 750 } as const
      const from = buildSurface(params, 0.75)
      const to = buildSurface(params, 0.75, true)
      for (const face of from.faces) {
        const axis = orientation === 'vertical' ? 0 : 1
        let overlap = 0
        for (let i = 0; i <= 40; i++) {
          const t = i / 40
          const a = face.polygon[0],
            b = face.polygon[axis === 0 ? 1 : 3]
          const right = from.vertex(face, b, t)
          const left = to.vertex(to.faces[face.order], a, 1 - t)
          if (
            right[axis] <= from.vertex(face, a, t)[axis] ||
            left[axis] >= to.vertex(to.faces[face.order], b, 1 - t)[axis]
          )
            continue
          overlap++
          left.forEach((v, j) => expect(v).toBeCloseTo(right[j], 6))
        }
        expect(overlap).toBeGreaterThan(1)
      }
    }
  )

  it('turns checker tiles in a travelling wave and keeps opposite faces synchronized', () => {
    const params = { effect: 'checker', duration: 2000 } as const
    const from = buildSurface(params, 0.56)
    const to = buildSurface(params, 0.56, true)
    for (const f of from.faces) {
      const [a, b] = f.polygon
      const left = from.vertex(f, a, 0.5)
      const right = from.vertex(f, b, 0.5)
      const back = to.vertex(to.faces[f.order], b, 0.5)
      left.forEach((v, j) => expect(v).toBeCloseTo(back[j], 6))
      if (f.center[0] < 0.1) expect(left[0]).toBeGreaterThan(right[0])
      if (f.center[0] > 0.9) expect(left[0]).toBeLessThan(right[0])
    }
  })

  it('unrolls the reverse face in front of the fixed fabric before revealing the upright print', () => {
    const mesh = buildSurface({ effect: 'drape', duration: 1800 }, 9 / 16, true)
    const point = (y: number, t: number) => mesh.vertex(mesh.faces[0], [0.5, y], t)
    const back = point(0.64, 0.58)
    expect(back[1]).toBeGreaterThan(0)
    expect(back[1]).toBeLessThan(point(0.5, 0.58)[1])
    expect(back[2]).toBeGreaterThan(point(0.24, 0.58)[2])
    expect(point(0.64, 0.4)[1]).toBeGreaterThan(point(0.5, 0.4)[1])
    expect(point(0.64, 0)[2]).toBeCloseTo(0)
  })

  it('keeps the free hem tilted while the cloth settles, including the reflected entry', () => {
    for (const mirrorX of [false, true]) {
      const mesh = buildSurface({ effect: 'drape', mirrorX, duration: 1000 }, 9 / 16, true)
      const hem = (x: number, t: number) => mesh.vertex(mesh.faces[0], [mirrorX ? 1 - x : x, 1], t)
      for (const t of [0.5, 0.34, 0.23]) {
        expect(hem(1, t)[1] - hem(0, t)[1]).toBeGreaterThan(0.012)
        expect(hem(0, t)[1]).toBeLessThan(0.98)
        expect(hem(0, t)[1]).toBeGreaterThan(0.8)
      }
      expect(hem(0, 0)[1]).toBeCloseTo(1)
      expect(hem(1, 0)[1]).toBeCloseTo(1)
    }
  })

  it('leaves a trailing corner in the gust after the leading edge has left', () => {
    const mesh = buildSurface({ effect: 'wind', duration: 2000 }, 9 / 16)
    const tail = mesh.vertex(mesh.faces[0], [0, 1], 0.75)
    expect(tail[0]).toBeGreaterThan(0.8)
    expect(tail[0]).toBeLessThan(1)
    expect(tail[1]).toBeLessThan(0.6)
    expect(mesh.vertex(mesh.faces[0], [0, 0], 0.9)[0]).toBeGreaterThan(1)
  })

  it('rounds the corners of a crushed sheet and keeps it connected as it falls', () => {
    const mesh = buildSurface({ effect: 'crush', duration: 1700 }, 9 / 16)
    const seen = new Map<string, number[]>()
    for (const face of mesh.faces) {
      for (const p of face.polygon) {
        const v = mesh.vertex(face, p, 0.56)
        const key = p.map((n) => n.toFixed(4)).join()
        if (seen.has(key)) v.forEach((value, i) => expect(value).toBeCloseTo(seen.get(key)![i]))
        seen.set(key, v)
        if (p.every((x) => x === 0 || x === 1)) {
          expect(Math.hypot(v[0] - 0.5, v[1] - 0.5)).toBeLessThan(0.32)
        }
      }
    }
    const y = (t: number) => mesh.vertex(mesh.faces[0], [0.5, 0.5], t)[1]
    expect(y(0.76) - y(0.6)).toBeGreaterThan(0.1)
    expect(y(0.88) - y(0.6)).toBeLessThan(0.48)
    expect(y(1)).toBeGreaterThan(1.3)
  })

  it('separates the tips of broken glass throughout the fall', () => {
    const mesh = buildSurface({ effect: 'fracture', duration: 1600 }, 9 / 16)
    const spread = (t: number) => {
      const xs = mesh.faces.map((f) => mesh.vertex(f, f.polygon[0], t)[0])
      return Math.max(...xs) - Math.min(...xs)
    }
    expect(spread(0)).toBeCloseTo(0)
    expect(spread(0.63)).toBeGreaterThan(spread(0.35) * 1.35)
  })

  it('splits from the centre and accelerates all the shards out of view together', () => {
    const mesh = buildSurface({ effect: 'fracture', duration: 1500 }, 9 / 16)
    for (const face of mesh.faces) {
      expect(face.polygon[0]).toEqual([0.5, 0.5])
      for (const p of face.polygon) {
        const y = (t: number) => mesh.vertex(face, p, t)[1]
        expect(y(0.95)).toBeGreaterThan(1)
        expect(y(0.95) - y(0.65)).toBeGreaterThan(y(0.65) - y(0.35))
      }
    }
  })

  it('drops the incoming drape from above, then lets the lower hem settle', () => {
    const mesh = buildSurface({ effect: 'drape', duration: 1200 }, 0.5625, true)
    const ys = (t: number) =>
      mesh.faces.flatMap((f) => f.polygon.map((p) => mesh.vertex(f, p, t)[1]))
    expect(Math.max(...ys(0.8))).toBeLessThan(0)
    expect(Math.max(...ys(0.5))).toBeGreaterThan(0.8)
    expect(Math.max(...ys(0))).toBeCloseTo(1)
    expect(Math.min(...ys(0))).toBeCloseTo(0)
  })

  it('swings the curtain hems back in before the last pull', () => {
    const mesh = buildSurface({ effect: 'curtains', duration: 1200 }, 0.5625)
    const corner = mesh.faces.find(
      (f) => f.center[0] < 0.5 && f.polygon.some(([x, y]) => x === 0.5 && y === 1)
    )!
    const edge = (t: number) => mesh.vertex(corner, [0.5, 1], t)[0]
    expect(edge(0.62)).toBeGreaterThan(edge(0.4) + 0.06)
    expect(edge(0.9)).toBeLessThan(0)
  })

  it.each([false, true])('peels a corner about a diagonal crease with mirror %s', (mirrorX) => {
    const mesh = buildSurface({ effect: 'peelOff', duration: 1000, mirrorX }, 0.5625)
    const edge = mirrorX ? 0 : 1
    const lower = mesh.vertex(mesh.faces[0], [edge, 1], 0.36)
    expect(Math.abs(lower[0] - edge)).toBeGreaterThan(0.09)
    expect(lower[1]).toBeLessThan(0.92)
    expect(mesh.vertex(mesh.faces[0], [edge, 0], 0.36)).toEqual([edge, 0, 0])
  })

  it('tears a sheet at multiple heights without gaps at rest', () => {
    const scene = buildSurface({ effect: 'shred', duration: 800 }, 0.5625)
    const seams = new Set(scene.faces.flatMap((face) => face.polygon.map(([, y]) => y)))
    expect(seams.size).toBeGreaterThan(4)
    // The two halves share the same edges. The compositor can omit a
    // polygon mask only if every fragment fills its rectangular bounds.
    const widths = new Set<number>()
    let edge = 0
    for (let i = 0; i < scene.faces.length; i += 2) {
      const a = scene.faces[i].polygon
      const b = scene.faces[i + 1].polygon
      const right = a[1][0], cut = a[2][1]
      expect(right).toBeGreaterThan(edge)
      expect(a).toEqual([[edge, 0], [right, 0], [right, cut], [edge, cut]])
      expect(b).toEqual([[edge, cut], [right, cut], [right, 1], [edge, 1]])
      widths.add(Math.round((right - edge) * 1000))
      edge = right
    }
    expect(widths.size).toBeGreaterThan(4)
    expect(edge).toBe(1)
    for (const face of scene.faces) expect(scene.alpha(face, 0)).toBe(1)
    const incoming = buildSurface({ effect: 'shred', duration: 800 }, 0.5625, true)
    const enteringFromAbove = incoming.faces.filter(
      (face) => incoming.vertex(face, face.center, 0.34)[1] < face.center[1]
    )
    expect(enteringFromAbove.length).toBeGreaterThan(incoming.faces.length / 2)
    for (const face of incoming.faces) {
      const times = incoming.keyTimes!(face)
      expect(times).toEqual([...times].sort((a, b) => a - b))
      expect(times[0]).toBe(0)
      expect(times.at(-1)).toBe(1)
      expect(incoming.alpha(face, times.at(-2)!)).toBeCloseTo(0)
      expect(incoming.alpha(face, times.at(-3)!)).toBeCloseTo(1)
    }
  })

  it.each(['run', 'pause', 'cancel', 'seek', 'desktop'])(
    'keeps both sheets on the same clock while attaching strips (%s)',
    async (mode) => {
      const { window } = new JSDOM(
        '<main class="flyfish-pptx-content"><div class="slide"></div><div class="slide"></div></main>'
      )
      const [outgoing, incoming] = window.document.querySelectorAll<HTMLElement>('.slide')
      Object.defineProperties(outgoing, {
        offsetWidth: { value: 960 },
        offsetHeight: { value: 540 }
      })
      const pending = new Map<number, FrameRequestCallback>()
      let sequence = 0
      Object.assign(window, {
        CSS: { supports: () => true },
        matchMedia: () => ({ matches: mode !== 'desktop' }),
        requestAnimationFrame: (cb: FrameRequestCallback) => {
          pending.set(++sequence, cb)
          return sequence
        },
        cancelAnimationFrame: (id: number) => pending.delete(id)
      })
      const release = vi.fn()
      Object.assign(window.URL, { createObjectURL: () => 'blob:slide', revokeObjectURL: release })
      window.HTMLImageElement.prototype.decode = async () => {}
      const clock = { currentTime: 0, playState: 'running' }
      const started = new Map<Element, Keyframe[]>()
      const stop = await playSurface(
        incoming,
        outgoing,
        { effect: 'shred', pattern: 'strip', duration: 3000 },
        clock as Animation,
        () => true,
        () => {},
        (node, keys) => started.set(node, keys)
      )
      try {
        const panels = window.document.querySelectorAll<HTMLElement>(
          '[data-pptx-surface] > div > div'
        )
        expect(panels).toHaveLength(88)
        if (mode === 'desktop') {
          expect(started.size).toBe(panels.length)
          expect(pending.size).toBe(0)
          return
        }
        expect(started.size).toBeLessThan(panels.length / 2)
        expect(panels[43].hidden).toBe(false)
        expect(panels[44].hidden).toBe(true)
        const tick = () => {
          expect(pending.size).toBe(1)
          const [id, cb] = pending.entries().next().value!
          pending.delete(id)
          cb(clock.currentTime)
        }
        tick()
        expect(started.size).toBeGreaterThan(0)
        expect(started.size).toBeLessThan(44)
        if (mode === 'cancel') return
        if (mode === 'pause') clock.playState = 'paused'
        if (mode === 'seek') clock.currentTime = 2150
        tick()
        if (mode === 'run') {
          for (let i = 0; i < 16 && pending.size; i++) {
            clock.currentTime += 16
            tick()
          }
        }
        expect(started.size).toBe(panels.length)
        expect(pending.size).toBe(0)
        for (const [i, node] of Array.from(panels).entries()) {
          expect(node.hidden).toBe(false)
          const keys = started.get(node)!
          expect(keys).toHaveLength(12)
          expect(keys[0].opacity).toBe(i < 44 ? 1 : 0)
          expect(keys.at(-1)!.opacity).toBe(1 - Number(keys[0].opacity))
        }
      } finally {
        stop?.()
        expect(pending.size).toBe(0)
        expect(release).toHaveBeenCalledTimes(2)
        expect(window.document.querySelector('[data-pptx-surface]')).toBeNull()
        window.close()
      }
    }
  )

  it('opens the centre of the honeycomb first and pieces the second sheet back together', () => {
    const tr = { effect: 'honeycomb', duration: 4200 } as const
    const leaving = buildSurface(tr, 9 / 16)
    const entering = buildSurface(tr, 9 / 16, true)
    const count = (scene: ReturnType<typeof buildSurface>, p: number) =>
      scene.faces.filter((face) => scene.alpha(face, p) > 0.5).length
    expect(leaving.faces.length).toBeGreaterThan(70)
    expect(leaving.faces.some((f) => sceneCenter(f.center) && leaving.alpha(f, 0.22) === 0)).toBe(
      true
    )
    function sceneCenter([x, y]: readonly number[]) {
      return Math.hypot(x - 0.5, y - 0.5) < 0.1
    }
    expect(count(leaving, 0.5)).toBe(0)
    expect(count(entering, 0.75)).toBe(0)
    expect(count(entering, 0.5)).toBeGreaterThan(0)
    expect(count(entering, 0.5)).toBeLessThan(count(entering, 0.25))
    expect(count(entering, 0)).toBe(entering.faces.length)
  })

  it.each([9 / 16, 3 / 4, 1.5])(
    'assembles complete honeycomb tiles before sealing the edges at aspect %s',
    (aspect) => {
      const tr = { effect: 'honeycomb', duration: 1300 } as const
      const sheet = buildSurface(tr, aspect, true)
      const area = (points: readonly (readonly number[])[]) =>
        Math.abs(
          points.reduce((sum, [x, y], i) => {
            const [a, b] = points[(i + 1) % points.length]
            return sum + x * b - y * a
          }, 0)
        ) / 2
      // The flat frame must cover the original page, including the outside
      // corners. Those corners must not fly in as half-size shards.
      const flat = sheet.faces.reduce((total, f) => total + area(f.polygon) * sheet.alpha(f, 0), 0)
      expect(flat).toBeCloseTo(1, 6)
      for (const t of [0.5, 0.36, 0.24]) {
        const solid = sheet.faces.filter((face) => sheet.alpha(face, t) > 0.9)
        expect(solid.length).toBeGreaterThan(10)
        const sizes = solid.map((f) => area(f.polygon.map((p) => sheet.vertex(f, p, t))))
        expect(Math.min(...sizes)).toBeCloseTo(Math.max(...sizes), 6)
        expect(solid.every((f) => f.polygon.length === 6)).toBe(true)
      }
    }
  )

  it('preserves the honeycomb camera projection when the host flattens the slides', () => {
    const { window } = new JSDOM('<main></main>')
    const parent = window.document.querySelector('main')!
    window.requestAnimationFrame = () => 1
    window.cancelAnimationFrame = () => {}
    Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
      value: () => ({ drawImage() {} })
    })
    const planes: Keyframe[][] = []
    const stop = particleFields(
      parent,
      [new window.Image(), new window.Image()],
      { effect: 'honeycomb', duration: 2000 },
      1280,
      720,
      { currentTime: 0 } as Animation,
      (_, keys) => planes.push(keys),
      () => true
    )
    try {
      const scales = planes.map((frames) =>
        frames.map(({ transform }) => Number(/scale\(([^)]+)\)/.exec(String(transform))?.[1]))
      )
      expect(scales).toHaveLength(2)
      const [leaving, arriving] = scales
      for (const track of scales) {
        expect(track.every((s) => s > 0 && s < 6)).toBe(true)
        expect(track).toEqual([...track].sort((a, b) => a - b))
      }
      expect(leaving[0]).toBe(1)
      expect(leaving[Math.floor(leaving.length / 3)]).toBeGreaterThan(2)
      expect(arriving[Math.floor(arriving.length / 2)]).toBeCloseTo(1 / 1.625)
      expect(arriving.at(-1)).toBe(1)
    } finally {
      stop?.()
      window.close()
    }
  })

  it('advances a dissolve across about a fifth of the cells in the first quarter', () => {
    const field = new Uint8ClampedArray(4000)
    scatterMask(
      field,
      Float32Array.from({ length: 1000 }, (_, i) => i / 1000),
      false,
      0.25
    )
    const opened = field.filter((v, i) => i % 4 === 3 && v === 0).length
    expect(opened).toBeGreaterThan(190)
    expect(opened).toBeLessThan(250)
  })

  it.each(['randomBar', 'dissolve'] as const)(
    'samples a reversible, bounded %s alpha field without touching RGB',
    (effect) => {
      const buf = new Uint8ClampedArray(4 * 2560)
      const seeds = Float32Array.from({ length: 2560 }, (_, i) => (((i * 271) % 2560) + 0.5) / 2560)
      const sample = (t: number) => {
        scatterMask(buf, seeds, effect === 'randomBar', t)
        expect(buf.every((v, i) => i % 4 === 3 || v === 0)).toBe(true)
        return buf.filter((_, i) => i % 4 === 3)
      }
      expect(sample(0).every((v) => v === 255)).toBe(true)
      const mid = sample(0.5)
      expect(mid.filter((v) => v >= 128).length).toBeGreaterThan(1200)
      expect(mid.filter((v) => v >= 128).length).toBeLessThan(1360)
      if (effect === 'dissolve') expect(new Set(mid)).toEqual(new Set([0, 255]))
      else expect(new Set(mid).size).toBeGreaterThan(100)
      expect(sample(1).every((v) => v === 0)).toBe(true)
      expect(sample(0.5)).toEqual(mid)
    }
)
  it.each(['left', 'right', 'up', 'down'] as const)(
    'projects glitter onto a diagonal, keeps the stencil bounded and replays it toward %s',
    (direction) => {
      const { window } = new JSDOM('<div></div>')
      const root = window.document.querySelector('div')!
      let frame: FrameRequestCallback = () => {}
      window.requestAnimationFrame = (callback) => {
        frame = callback
        return 1
      }
      window.cancelAnimationFrame = vi.fn()
      const cells: [number, number][][] = []
      Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
        value: () => ({
          drawImage() {},
          clearRect() {},
          beginPath() {},
          moveTo(x: number, y: number) { cells.push([[x, y]]) },
          lineTo(x: number, y: number) { cells.at(-1)!.push([x, y]) },
          closePath() {},
          fill() {}
        })
      })
      const clock = { currentTime: 0 }
      const play = (pattern?: 'hexagon' | 'diamond') => {
        const planes: Keyframe[][] = []
        const stop = particleFields(
          root, [new window.Image(), new window.Image()],
          { effect: 'glitter', pattern, direction, duration: 1000 },
          1024, 576, clock as Animation, (_, frames) => planes.push(frames), () => true
        )
        expect(planes).toHaveLength(2)
        expect(planes[0][0].transform).toBe('scale(1)')
        expect(planes[1].at(-1)?.transform).toBe('scale(1)')
        expect(planes[0].at(-1)?.transform).not.toBe(planes[1][0].transform)
        return stop
      }
      const sample = (ms: number) => {
        cells.length = 0
        clock.currentTime = ms
        frame(ms)
        return cells.slice()
      }
      let stop = play('hexagon')
      const start = sample(40)
      expect(start.length).toBeGreaterThan(850)
      expect(start.length).toBeLessThan(1100)
      // Upright hexagons have a single tip above and below the two
      // vertical sides. The direction only changes the order of the flip.
      const flat = start[Math.floor(start.length / 2)]
      expect(flat[1][1]).toBeLessThan(flat[0][1])
      expect(flat[1][1]).toBeLessThan(flat[2][1])
      expect(flat[2][0]).toBeCloseTo(flat[3][0])
      const mid = sample(500)
      expect(mid.every((c) => c.length === 6 && c.flat().every(Number.isFinite))).toBe(true)
      expect(mid.some((c) => Math.abs(c[1][0] - c[5][0]) > 1)).toBe(true)
      expect(sample(1000)).toHaveLength(0)
      expect(sample(500)).toEqual(mid)
      stop!()
      expect(window.cancelAnimationFrame).toHaveBeenCalledWith(1)
      clock.currentTime = 0
      stop = play('diamond')
      const diamonds = sample(40)
      expect(diamonds.length).toBeGreaterThan(850)
      expect(diamonds.length).toBeLessThan(1100)
      const [left, top, right, bottom] = diamonds[Math.floor(diamonds.length / 2)]
      expect(bottom[1] - top[1]).toBeGreaterThan(right[0] - left[0])
      const turning = sample(500)
      expect(turning.every((c) => c.length === 4 && c.flat().every(Number.isFinite))).toBe(true)
      expect(sample(1000)).toHaveLength(0)
      expect(sample(500)).toEqual(turning)
      stop!()
      clock.currentTime = 0
      stop = play()
      expect(sample(500)).toEqual(turning)
      stop!()
      window.close()
    }
  )

  it.each([false, true])('tears wide fragments towards opposite corners on touch=%s', (touch) => {
    const { window } = new JSDOM('<div></div>')
    Object.assign(window, {
      innerWidth: touch ? 420 : 1280,
      matchMedia: () => ({ matches: touch })
    })
    window.cancelAnimationFrame = vi.fn()
    let frame: FrameRequestCallback
    window.requestAnimationFrame = (callback) => {
      frame = callback
      return 1
    }
    const root = window.document.querySelector('div')!
    const pieces: number[][] = []
    Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
      value: () => ({
        drawImage: (_image: unknown, ...coords: number[]) => {
          if (coords.length === 8) pieces.push(coords)
        },
        clearRect: () => {}
      })
    })
    const sample = (inward: boolean) => {
      const clock = { currentTime: 0 }
      const planes: Keyframe[][] = []
      const stop = particleFields(
        root,
        [new window.Image(), new window.Image()],
        { effect: 'shred', duration: 1000, pattern: 'rectangle', inward },
        1280,
        720,
        clock as Animation,
        (_, keys) => planes.push(keys),
        () => true
      )
      const seek = (t: number) => {
        pieces.length = 0
        clock.currentTime = t
        frame(t)
        return pieces.slice()
      }
      try {
        expect(seek(20)).toHaveLength(0)
        const first = seek(125)
        expect(first.length).toBeLessThanOrEqual(touch ? 2300 : 5400)
        expect(first[0][2] / first[0][3]).toBeGreaterThan(2)
        expect(first[0][2] / first[0][3]).toBeLessThan(2.6)
        expect(new Set(first.map((p) => p[0])).size).toBe(touch ? 42 : 64)
        const incoming = seek(760)
        expect(incoming.length).toBeGreaterThan(500)
        expect(seek(125)).toEqual(first)
        return planes.map((p) => p.map((key) => key.transform))
      } finally {
        stop?.()
        root.replaceChildren()
      }
    }
    const left = sample(true),
      right = sample(false)
    expect(left[0]).toEqual(right[0])
    expect(left[1]).not.toEqual(right[1])
    // At half-time the two planes must still have distinct projections.
    expect(left[0][1]).not.toEqual(left[1][0])
    expect(right[0][1]).not.toEqual(right[1][0])
    expect(left[1][0]).toContain('rotateY(40deg)')
    expect(right[1][0]).toContain('rotateY(-40deg)')
    window.close()
  })

  it('bounds fragment canvases, skips stationary frames and cancels the shared clock', () => {
    const { window } = new JSDOM('<div></div>')
    const root = window.document.querySelector('div')!
    let draws = 0,
      clears = 0,
      cancelled = 0
    let frame: FrameRequestCallback = () => {}
    window.requestAnimationFrame = (callback) => {
      frame = callback
      return 9
    }
    window.cancelAnimationFrame = (id) => {
      cancelled = id
    }
    Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
      value: () => ({
        drawImage: () => {
          draws++
        },
        clearRect: () => {
          clears++
        }
      })
    })
    const clock = { currentTime: 0 }
    const stop = particleFields(
      root,
      [new window.Image(), new window.Image()],
      { effect: 'shred', duration: 1000, pattern: 'rectangle' },
      6000,
      4000,
      clock as Animation,
      () => {},
      () => true
    )
    expect(root.querySelectorAll('canvas')).toHaveLength(2)
    for (const canvas of root.querySelectorAll('canvas'))
      expect(canvas.width * canvas.height).toBeLessThan(851000)
    expect(draws).toBe(3)
    clock.currentTime = 250
    frame(250)
    expect(draws).toBeGreaterThan(3)
    expect(clears).toBe(1)
    const painted = draws
    frame(260)
    expect(draws).toBe(painted)
    clock.currentTime = 1000
    frame(1000)
    expect(draws).toBe(painted + 1)
    stop?.()
    expect(cancelled).toBe(9)
    window.close()
  })

  it.each(['left', 'right', 'up', 'down'] as const)(
    'carries the %s vortex planes past one another at the crossover',
    (direction) => {
      const { window } = new JSDOM('<main></main>')
      const parent = window.document.querySelector('main')!
      const vertical = direction === 'up' || direction === 'down'
      const planes = new Map<HTMLCanvasElement, { area: number; moment: number }>()
      window.requestAnimationFrame = vi.fn(() => 1)
      window.cancelAnimationFrame = vi.fn()
      Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
        value(this: HTMLCanvasElement) {
          const record = { area: 0, moment: 0 }
          const { width, height } = this
          const dimension = vertical ? height : width
          planes.set(this, record)
          return {
            clearRect() {},
            drawImage(
              _source: unknown,
              _sx: number,
              _sy: number,
              _sw: number,
              _sh: number,
              x: number,
              y: number,
              w: number,
              h: number
            ) {
              if (x == null) return
              const left = Math.max(0, x)
              const top = Math.max(0, y)
              const right = Math.min(width, x + w)
              const bottom = Math.min(height, y + h)
              const area = Math.max(0, right - left) * Math.max(0, bottom - top)
              record.area += area
              record.moment += (area * (vertical ? top + bottom : left + right)) / (2 * dimension)
            }
          }
        }
      })
      const stop = particleFields(
        parent,
        [new window.Image(), new window.Image()],
        { effect: 'vortex', direction, duration: 1600 },
        1280,
        720,
        { currentTime: 800 } as Animation,
        () => {},
        () => true
      )
      try {
        const centers = [...parent.querySelectorAll('canvas')].map((canvas) => {
          const { area, moment } = planes.get(canvas)!
          expect(area).toBeGreaterThan(0)
          return moment / area
        })
        expect(centers).toHaveLength(2)
        expect(centers[0]).toBeLessThan(0.45)
        expect(centers[1]).toBeGreaterThan(0.55)
      } finally {
        stop?.()
        window.close()
      }
    }
  )

  it.each(['up', 'down', 'left', 'right'] as const)(
    'keeps the %s vortex reversible and bounds the mobile draw budget',
    (direction) => {
      const { window } = new JSDOM('<div></div>')
      const root = window.document.querySelector('div')!
      Object.defineProperty(window, 'innerWidth', { value: 390 })
      Object.defineProperty(window, 'matchMedia', { value: () => ({ matches: true }) })
      let frame: FrameRequestCallback = () => {}
      window.requestAnimationFrame = (cb) => {
        frame = cb
        return 1
      }
      window.cancelAnimationFrame = vi.fn()
      const clock = { currentTime: 0 }
      let count = 0, nearest = 0, signature = 0, lastSize = 0
      Object.defineProperty(window.HTMLCanvasElement.prototype, 'getContext', {
        value: () => ({
          clearRect() {},
          drawImage(_img: unknown, _sx: number, _sy: number, sw: number, sh: number,
                    x: number, y: number, w: number, h: number) {
            if (x == null) return
            count++
            lastSize = Math.max(w / sw, h / sh)
            nearest = Math.max(nearest, lastSize)
            signature += x * w + y * h
          }
        })
      })
      const stop = particleFields(root, [new window.Image(), new window.Image()],
        { effect: 'vortex', direction, duration: 1000 }, 1920, 1080,
        clock as Animation, () => {}, () => true)
      const sample = (t: number) => {
        count = nearest = signature = lastSize = 0
        clock.currentTime = t
        frame(t)
        return { count, nearest, signature, lastSize }
      }
      try {
        const canvases = [...root.querySelectorAll('canvas')]
        expect(canvases).toHaveLength(2)
        for (const canvas of canvases) {
          expect(canvas.width).toBe(780)
          expect(canvas.height).toBe(439)
        }
        // At the very start most of the texture is still a continuous
        // sheet. Repainting one draw call per dormant shard wastes a frame.
        const early = sample(30)
        expect(early.count).toBeGreaterThan(0)
        expect(early.count).toBeLessThan(600)
        const a = sample(240)
        expect(a.count).toBeGreaterThan(500)
        expect(a.count).toBeLessThanOrEqual(2400)
        expect(a.nearest).toBeGreaterThan(1.4)
        expect(Number.isFinite(a.signature)).toBe(true)
        const b = sample(760)
        expect(b.count).toBeLessThanOrEqual(2400)
        expect(b.signature).not.toBe(a.signature)
        // The plane nearest the lens swaps with the direction of travel.
        // Flat tiles in later scanlines must not obscure the enlarged ones.
        if (direction === 'left' || direction === 'right') {
          const front = direction === 'right' ? a : b
          expect(front.nearest).toBeGreaterThan(3)
          expect(front.lastSize).toBeGreaterThan(2)
        }
        expect(sample(240)).toEqual(a)
        expect(sample(240).count).toBe(0)
        expect(sample(30)).toEqual(early)
      } finally {
        stop?.()
        window.close()
      }
    }
  )

  it('keeps the complementary region during wheel, wedge and split exits', () => {
    const show = revealFrames('wheel', '1')
    const hide = revealFrames('wheel', '1', undefined, true)
    expect(hide[8].clipPath).not.toBe(show[8].clipPath)
    expect(hide[8].clipPath).toBe(revealFrames('wheel', '1reverse')[8].clipPath)
    expect(revealFrames('wedge', '', undefined, true)[8].clipPath).not.toBe(
      revealFrames('wedge')[8].clipPath
    )
    expect(revealFrames('barn', 'invertical', undefined, true)[0].clipPath).toBe(
      revealFrames('barn', 'outvertical')[0].clipPath
    )
  })
  it('resolves relative HSL paths in their authored direction, including full revolutions', () => {
    const arc = (angle: number, counterClockwise = false) =>
      colorFrames(
        {
          id: 'c',
          kind: 'color',
          at: 0,
          duration: 800,
          property: 'fill',
          space: 'hsl',
          by: { hsl: [angle, 0, 0] },
          counterClockwise
        },
        '#ff0000'
      )
    expect(arc(-120).at(-1)?.fill).toBe('hsl(240 100% 50%)')
    expect(arc(120, true).at(-1)?.fill).toBe('hsl(-240 100% 50%)')
    expect(arc(-360, true).at(-1)?.fill).toBe('hsl(-360 100% 50%)')
    expect(arc(0, true).at(-1)?.fill).toBe('hsl(0 100% 50%)')
  })
  it('uses the authored direction around the HSL colour wheel', () => {
    const base = { id: '2', at: 0, duration: 500, kind: 'color', property: 'fill' } as const
    const hue = colorFrames({ ...base, by: { hsl: [120, 0, 0] } }, 'rgb(255, 0, 0)')
    expect(hue[0].fill).toBe('hsl(0 100% 50%)')
    expect(hue.at(-1)?.fill).toBe('hsl(120 100% 50%)')
    const ccw = colorFrames(
      { ...base, to: '#00ff00', space: 'hsl', counterClockwise: true },
      '#ff0000'
    )
    expect(ccw.at(-1)?.fill).toBe('hsl(-240 100% 50%)')
  })
  it('preserves translucent paint on relative changes and interpolates explicit opacity along the hue arc', () => {
    const base = { id: '2', at: 0, duration: 500, kind: 'color', property: 'fill' } as const
    const change = colorFrames({ ...base, by: { rgb: [0, 0, 1] } }, 'rgba(255, 0, 0, 0.25)')
    expect(change.map((frame) => frame.fill)).toEqual(['rgba(255,0,0,0.25)', 'rgba(255,0,255,0.25)'])
    const spin = colorFrames({ ...base, by: { hsl: [120, 0, 0] } }, 'rgb(255 0 0 / 0)')
    expect(spin.at(-1)?.fill).toBe('hsl(120 100% 50% / 0)')
    const arc = colorFrames(
      { ...base, space: 'hsl', to: 'rgba(0,255,0,0.75)' },
      'rgba(255, 0, 0, 0.25)'
    )
    expect(arc[4].fill).toBe('hsl(60 100% 50% / 0.5)')
    expect(arc.at(-1)?.fill).toBe('hsl(120 100% 50% / 0.75)')
  })
  it('animates a newly enabled SVG line from the transparent target colour', () => {
    const frames = colorFrames(
      { id: '2', at: 0, duration: 2000, kind: 'color', property: 'stroke', to: '#ed7d31' },
      'none'
    )
    expect(frames).toEqual([{ stroke: 'rgba(237,125,49,0)' }, { stroke: '#ed7d31' }])
  })
  it('accepts authored geometry with either variable spelling, powers, modulus and binary functions', () => {
    const box = { width: 1000, height: 500, x: 200, y: 100, w: 120, h: 50 }
    expect(geometryValue('max(ppt_x,#ppt_y)^2+(5%3)+deg(rad(90))/90', box)).toBeCloseTo(3.04)
    expect(geometryValue('min(0.5,ppt_h)+ln(e)', box)).toBeCloseTo(1.1)
    expect(geometryValue('min(1,2,3)', box)).toBeUndefined()
    const keyframe = (tm: string, val: string) => ({
      attrs: { tm },
      'p:val': { 'p:strVal': { attrs: { val } } }
    })
    const node = {
      attrs: { valueType: 'num' },
      'p:tavLst': { 'p:tav': [keyframe('0', 'ppt_x+.1'), keyframe('100000', 'ppt_x')] }
    }
    expect(
      visualAction('p:anim', node, 'ppt_x')?.values.map((v: { value: string }) => v.value)
    ).toEqual(['#ppt_x+.1', '#ppt_x'])
  })
})
