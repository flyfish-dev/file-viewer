import type { ModelMorph, ModelPair, PptxSlideTransition } from './playback-types'
import { cameraEffects, cameraFrames } from './playback-camera'
import { revealFrames, transitionMask, vector } from './playback-effects'
import { PlaybackText } from './playback-text'

type Pair = { incoming: Keyframe[]; outgoing?: Keyframe[] }
type Effect = PptxSlideTransition['effect']
const fade = () => revealFrames('fade')
const randomChoices: Effect[] = [
  'fade',
  'wipe',
  'split',
  'cover',
  'push',
  'checker',
  'wheel',
  'zoom',
  'blinds'
]
const surfaceEffects = new Set<Effect>([
  'airplane',
  'origami',
  'pageCurl',
  'peelOff',
  'curtains',
  'drape',
  'crush',
  'prestige',
  'blinds',
  'checker',
  'comb',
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
  'blinds3d',
  'dissolve',
  'randomBar'
])
let surfaces: Promise<typeof import('./playback-surfaces')> | undefined
let morphPaths: Promise<typeof import('./playback-morph')> | undefined
function loadMorphPaths() {
  return (morphPaths ??= import('./playback-morph').catch((error) => {
    morphPaths = undefined
    throw error
  }))
}
function loadSurfaces() {
  return (surfaces ??= import('./playback-surfaces').catch((error) => {
    surfaces = undefined
    throw error
  }))
}
export function prepareTransition(transition?: PptxSlideTransition) {
  if (transition?.effect === 'morph' || transition?.effect === 'pan') return loadMorphPaths()
  if (transition && surfaceEffects.has(transition.effect)) return loadSurfaces()
}

function movement(transition: PptxSlideTransition) {
  const { direction = 'left', variant = '' } = transition
  const [x, y] = variant
    ? [variant.includes('l') ? 1 : -1, variant.includes('u') ? 1 : -1]
    : vector[direction]
  return {
    move: (n: number) => 'translate(' + x * n + '%, ' + y * n + '%)',
    rotate: (n: number) =>
      'perspective(1600px) rotate' + (x ? 'Y' : 'X') + '(' + (x || -y) * n + 'deg)',
    anchor: x ? (x > 0 ? 'left' : 'right') + ' center' : 'center ' + (y > 0 ? 'top' : 'bottom')
  }
}

function comb(vertical: boolean): Keyframe[] {
  const origin: string[] = [],
    target: string[] = []
  for (let i = 0; i < 10; i++) {
    const end = i % 2 ? 100 : 0
    for (const [x, y] of [
      [0, 0],
      [100, 0],
      [100, 10],
      [0, 10],
      [0, 0]
    ]) {
      const axis = i * 10 + y
      origin.push((vertical ? [axis, end] : [end, axis]).join('% ') + '%')
      target.push((vertical ? [axis, x] : [x, axis]).join('% ') + '%')
    }
    origin.push('0% 0%')
    target.push('0% 0%')
  }
  return [origin, target].map((values) => ({ clipPath: 'polygon(' + values.join(',') + ')' }))
}

// A slide wipe uses a broad travelling penumbra. Shape animEffect filters
// retain their sharp edge. Move fixed gradients so no bitmap or JS loop is
// needed and keep the original clipping geometry for older engines.
function feather(transition: PptxSlideTransition, hard: Keyframe[], diagonal?: number): Keyframe[] {
  if (
    typeof CSS === 'undefined' ||
    !CSS.supports?.('mask-image', 'linear-gradient(black, transparent)')
  )
    return hard
  const { effect, direction = 'left', inward, orientation } = transition
  if (effect === 'strips') {
    // The old diagonal slide wipe has a broad light front. CSS resolves
    // corner directions against the box aspect ratio, also on tall slides.
    const variant = transition.variant ?? 'lu'
    const up = variant.includes('u')
    const left = variant.includes('l')
    const axis = (up ? 'bottom' : 'top') + (left ? ' right' : ' left')
    const gradient = 'linear-gradient(to ' + axis + ',transparent 33.33%,#000 66.67%)'
    return [0, 100].map((p) => ({
      maskImage: gradient,
      maskRepeat: 'no-repeat',
      maskSize: '300% 300%',
      maskPosition: (left ? p : 100 - p) + '% ' + (up ? p : 100 - p) + '%',
      easing: 'cubic-bezier(.31,.05,.69,.95)'
    }))
  }
  if (effect === 'plus') {
    if (inward || !CSS.supports('mask-composite', 'add')) return hard
    const bar = (axis: string) =>
      'linear-gradient(to ' + axis + ',transparent,#000 19% 81%,transparent)'
    return [0, 164].map((size) => ({
      maskImage: bar('right') + ',' + bar('bottom'),
      maskRepeat: 'no-repeat',
      maskPosition: 'center',
      maskSize: size + '% 100%,100% ' + size + '%',
      maskComposite: 'add',
      easing: 'cubic-bezier(.3,.16,.73,.58)'
    }))
  }
  if (effect === 'circle' && diagonal) {
    if (inward) return hard
    // Size the mask in the untransformed slot, not as a percentage of
    // each axis. A rectangular mask tile cuts off a small circular iris.
    const edge = diagonal * 0.115
    return [0, diagonal / 2 + edge].map((radius) => ({
      maskImage:
        'radial-gradient(circle closest-side, #000 calc(100% - ' + edge + 'px), transparent 100%)',
      maskRepeat: 'no-repeat',
      maskPosition: 'center',
      maskSize: radius * 2 + 'px ' + radius * 2 + 'px',
      clipPath: 'circle(' + radius + 'px)'
    }))
  }
  const split = effect === 'split'
  if (split && !CSS.supports('mask-composite', 'intersect')) return hard
  const x = split ? orientation === 'vertical' : direction === 'left' || direction === 'right'
  const start = split ? (inward ? 50 : 25) : 100 / 3
  const span = split ? 25 : 100 / 3
  const gradient = (axis: string) =>
    'linear-gradient(to ' +
    axis +
    ',transparent ' +
    start +
    '%,rgba(0,0,0,.16) ' +
    (start + span * 0.25) +
    '%,rgba(0,0,0,.84) ' +
    (start + span * 0.75) +
    '%,#000 ' +
    (start + span) +
    '%)'
  const forward = gradient(x ? 'right' : 'bottom'),
    back = gradient(x ? 'left' : 'top')
  const size = split ? '200%' : '300%'
  const position = (t: number) => (x ? t + '% 0%' : '0% ' + t + '%')
  const reverse = direction === 'right' || direction === 'down'
  return [0, 50, 100].map((t) => ({
    maskImage: split ? forward + ', ' + back : reverse ? back : forward,
    maskPosition: split ? position(t) + ', ' + position(100 - t) : position(reverse ? 100 - t : t),
    maskComposite: split && !inward ? 'intersect' : 'add',
    maskRepeat: 'no-repeat',
    maskSize: x ? size + ' 100%' : '100% ' + size,
    clipPath: hard[t === 0 ? 0 : hard.length - 1].clipPath
  }))
}

/** Live slide planes provide the base transition and remain available while
 * an optional textured surface or Morph contour is being prepared. */
export function transitionFrames(transition: PptxSlideTransition, width = 960, height = 540): Pair {
  const {
    direction,
    throughBlack,
    inward,
    orientation = 'horizontal',
    variant,
    spokes = 4
  } = transition
  const { move, rotate, anchor } = movement(transition)
  const effect =
    transition.effect === 'random'
      ? randomChoices[Math.floor(Math.random() * randomChoices.length)]
      : transition.effect
  const reveal = (incoming: Keyframe[]) => ({ incoming })
  const uncover = (outgoing: Keyframe[]) => ({
    outgoing: outgoing.map((frame) => ({ ...frame, zIndex: 2 })),
    incoming: [{ opacity: 1 }, { opacity: 1 }]
  })
  if (effect === 'reveal') {
    // The content vanishes before its replacement appears. Only the
    // background crossfades for the entire duration, unless black is requested.
    const ease = 'cubic-bezier(.36,0,.64,1)'
    return {
      outgoing: [{ opacity: 1, easing: ease }, { opacity: 0, offset: 0.5 }, { opacity: 0 }],
      incoming: [{ opacity: 0 }, { opacity: 0, offset: 0.5, easing: ease }, { opacity: 1 }]
    }
  }
  if (throughBlack) {
    if (effect === 'cut')
      return {
        outgoing: [{ opacity: 0 }, { opacity: 0 }],
        incoming: [{ opacity: 0, easing: 'steps(1, end)' }, { opacity: 1 }]
      }
    // Keep the authored motion on either side of the blackout.
    const fly = effect === 'flythrough'
    return {
      outgoing: [
        { opacity: 1, transform: move(0) },
        {
          opacity: 0,
          offset: 0.5,
          transform: fly ? (inward ? 'scale(.3)' : 'scale(2.2)') : move(0)
        },
        { opacity: 0 }
      ],
      incoming: [
        { opacity: 0 },
        {
          opacity: 0,
          offset: 0.5,
          transform: fly ? (inward ? 'scale(2.2)' : 'scale(.3)') : move(0)
        },
        { opacity: 1, transform: move(0) }
      ]
    }
  }
  switch (effect) {
    case 'cut':
      return reveal([{ opacity: 1 }, { opacity: 1 }])
    case 'fade':
    case 'morph':
      return reveal(fade())
    case 'wipe':
      return reveal(feather(transition, revealFrames('wipe', '', direction)))
    case 'wheel':
      return reveal(revealFrames('wheel', String(spokes)))
    case 'wheelReverse':
      // PowerPoint shows four sectors for the default reverse wheel and
      // one sweep for other counts. Keep the authored count in the parser.
      return reveal(revealFrames('wheel', spokes === 4 ? '4reverse' : '1reverse'))
    case 'blinds':
    case 'randomBar':
    case 'checker':
      return reveal(
        revealFrames(
          effect === 'checker' ? 'checkerboard' : effect === 'randomBar' ? 'randombar' : 'blinds',
          orientation
        )
      )
    case 'circle':
      return reveal(
        feather(
          transition,
          revealFrames('circle', inward ? 'in' : 'out'),
          Math.hypot(width, height)
        )
      )
    case 'plus':
      return reveal(feather(transition, revealFrames(effect, inward ? 'in' : 'out')))
    case 'diamond':
    case 'dissolve':
    case 'wedge':
      return reveal(revealFrames(effect, inward ? 'in' : 'out'))
    case 'strips':
      return reveal(feather(transition, revealFrames('strips', variant ?? 'lu')))
    case 'split':
      return reveal(
        feather(transition, revealFrames('barn', (inward ? 'in' : 'out') + orientation))
      )
    case 'comb':
      return reveal(comb(orientation === 'vertical'))
    case 'cover':
      return reveal([
        {
          transform: move(100),
          easing: variant ? 'cubic-bezier(.25,.14,.26,1)' : 'cubic-bezier(.6,0,.4,1)'
        },
        { transform: move(0) }
      ])
    case 'pull':
      return uncover([
        { transform: move(0), easing: 'cubic-bezier(.57,0,.56,1)' },
        { transform: move(-100) }
      ])
    case 'push':
    case 'pan':
      return {
        outgoing: [{ transform: move(0) }, { transform: move(-100) }],
        incoming: [{ transform: move(100) }, { transform: move(0) }]
      }
    case 'zoom': {
      const box = revealFrames('box', inward ? 'in' : 'out')
      return reveal(inward ? [box[0], { ...box[1], offset: 0.5 }, box[1]] : box)
    }
    case 'newsflash':
      return reveal([
        { opacity: 0, transform: 'scale(0) rotate(360deg)' },
        { opacity: 0.28, transform: 'scale(.1) rotate(355deg)', offset: 0.1 },
        { opacity: 0.59, transform: 'scale(.25) rotate(298deg)', offset: 0.25 },
        { opacity: 0.88, transform: 'scale(.5) rotate(195deg)', offset: 0.5 },
        { opacity: 0.98, transform: 'scale(.75) rotate(90deg)', offset: 0.75 },
        { opacity: 1, transform: 'scale(1) rotate(0deg)' }
      ])
    case 'flash':
      return {
        outgoing: [
          { filter: 'contrast(1) brightness(1)' },
          { filter: 'contrast(0) brightness(2)', offset: 0.27 },
          { filter: 'contrast(0) brightness(2)' }
        ],
        incoming: [
          { opacity: 0 },
          { opacity: 0, offset: 0.29 },
          { opacity: 1, filter: 'contrast(0) brightness(2)', offset: 0.32 },
          { opacity: 1, filter: 'contrast(.5) brightness(2.8)', offset: 0.5 },
          { opacity: 1, filter: 'contrast(1) brightness(1)' }
        ]
      }
    case 'prism':
    case 'cube':
    case 'rotate':
    case 'orbit':
    case 'flip':
    case 'prestige':
    case 'gallery':
    case 'conveyor':
    case 'ferris':
    case 'switch':
    case 'fallOver':
      return cameraFrames(transition, width, height)
    case 'pageCurl': {
      if (transition.doublePage)
        return reveal(
          revealFrames('barn', 'outvertical').map((frame, i) => ({
            ...frame,
            filter: i ? 'brightness(1)' : 'brightness(.55)'
          }))
        )
      return uncover([
        { transformOrigin: anchor, transform: rotate(0), filter: 'brightness(1)' },
        {
          transformOrigin: anchor,
          transform: rotate(40) + ' skewY(-6deg)',
          filter: 'brightness(.8)',
          offset: 0.55
        },
        { transformOrigin: anchor, transform: rotate(90), filter: 'brightness(.4)' }
      ])
    }
    case 'peelOff':
    case 'origami':
      return uncover([
        { transformOrigin: anchor, transform: rotate(0), filter: 'brightness(1)' },
        { transformOrigin: anchor, transform: rotate(90), filter: 'brightness(.5)' }
      ])
    case 'flythrough':
    case 'warp': {
      // The two planes travel in the same direction. Keep the larger
      // plane opaque behind the smaller one so no empty border appears.
      const recede = effect === 'warp' ? !inward : !!inward
      const plane = (entering: boolean) =>
        Array.from({ length: 13 }, (_, i) => {
          const t = i / 12
          const progress = t * t * (3 - 2 * t)
          const d = entering ? 1 - progress : progress
          const large = entering === recede
          return {
            transform: 'scale(' + (1 + (large ? 1.3 : -0.66) * d) + ')',
            opacity: effect === 'flythrough' ? 1 - d : large ? 1 : 1 - d,
            zIndex: large ? 1 : 2
          }
        })
      return { incoming: plane(true), outgoing: plane(false) }
    }
    case 'window':
    case 'doors':
      return reveal(revealFrames('barn', effect === 'window' ? 'invertical' : 'outvertical'))
    case 'blinds3d':
      return reveal(revealFrames('blinds', orientation))
    case 'shred':
    case 'wind':
    case 'glitter':
    case 'honeycomb':
    case 'fracture':
    case 'ripple':
    case 'drape':
    case 'curtains':
      return reveal(transitionMask(effect, direction === 'right'))
    case 'crush':
      return uncover([{ scale: '1 1' }, { scale: '1.05 .01', opacity: 0 }])
    case 'airplane':
      return uncover([
        { transform: move(0) },
        { transform: move(10) + ' rotate(18deg) scale(.45, .18)', offset: 0.6 },
        { transform: move(-110) + ' rotate(-20deg) scale(.15, .08)' }
      ])
    case 'vortex':
      return uncover([{ transform: 'none' }, { transform: 'rotate(-480deg) scale(0)' }])
    default:
      return reveal(fade())
  }
}

function hasMatchingNames(incoming: HTMLElement, outgoing: HTMLElement) {
  const names = new Set(
    Array.from(outgoing.querySelectorAll('[data-pptx-morph]'), (el) =>
      el.getAttribute('data-pptx-morph')
    )
  )
  return (
    names.size > 0 &&
    Array.from(incoming.querySelectorAll('[data-pptx-morph]')).some((el) =>
      names.has(el.getAttribute('data-pptx-morph'))
    )
  )
}

function groupOf(el: Element) {
  const parent = el.parentElement
  const group = parent?.classList.contains('group-content') ? parent.parentElement : parent
  return group?.classList.contains('group') ? group : undefined
}

// A theme can paint the same background as full-bleed artwork on one slide
// and as master content on another. Let the slide dissolve carry those
// layers, or the underlying theme will flash through halfway into Morph.
function backgroundArt(el: Element, paper: DOMRect) {
  if (el.closest('.slide-background')) return true
  if (
    !el.parentElement?.classList.contains('slide') ||
    !el.hasAttribute('data-pptx-match') ||
    el.hasAttribute('data-pptx-morph') ||
    el.hasAttribute('data-pptx-model') ||
    el.textContent?.trim() ||
    (!el.matches('svg,.group') && !el.hasAttribute('data-office-shape'))
  )
    return false
  const style = (el as HTMLElement | SVGElement).style
  if (!style.width || !style.height || !paper.width || !paper.height) return false
  const rect = el.getBoundingClientRect()
  // The shape and the paper are rounded independently by the browser.
  return (
    rect.left <= paper.left + 1 &&
    rect.top <= paper.top + 1 &&
    rect.right >= paper.right - 1 &&
    rect.bottom >= paper.bottom - 1
  )
}

function morphPairs(container: Element, scopes: Map<string, number>) {
  const unique = new Map<string, HTMLElement | null>()
  const scope = new Map<Element, number>()
  for (const el of container.querySelectorAll<HTMLElement>(
    '[data-pptx-morph],[data-pptx-match],[data-pptx-model],[data-office-shape]'
  )) {
    if (unique.size >= 512) break
    if (el.matches('table') || el.querySelector('.chart, [data-chart-id]')) continue
    const name = el.dataset.pptxMorph ?? el.dataset.pptxModel ?? el.dataset.pptxMatch
    const label = el.textContent?.trim()
    if (!name && (!label || label.length > 512)) continue
    const group = groupOf(el)
    const key = JSON.stringify([
      group && scope.get(group),
      el.tagName,
      !!el.dataset.pptxMorph,
      name || el.dataset.officeShape + ':' + label
    ])
    unique.set(key, unique.has(key) ? null : el)
    // Copies of a group commonly reuse every child name. Resolve names
    // inside their parent without growing keys with the nesting depth.
    if (el.classList.contains('group')) {
      if (!scopes.has(key)) scopes.set(key, scopes.size)
      scope.set(el, scopes.get(key)!)
    }
  }
  return unique
}

function indexMorph(outgoing: Element, incoming: Element) {
  const scopes = new Map<string, number>()
  return { sources: morphPairs(outgoing, scopes), targets: morphPairs(incoming, scopes) }
}

// Matched shapes, groups and models share a travel curve. A poster without
// the same model on both slides only dissolves.
function hasMovingPair(index: ReturnType<typeof indexMorph>, source?: Element) {
  for (const [key, item] of index.sources) {
    if (!item || (source && item !== source)) continue
    const target = index.targets.get(key)
    if (target && item.dataset.pptxModel === target.dataset.pptxModel) return true
  }
  return false
}

export function matchedModel(source: Element, outgoing: HTMLElement, incoming: Element) {
  return (
    !!source.getAttribute('data-pptx-model') &&
    hasMovingPair(indexMorph(outgoing, incoming), source)
  )
}

function textPairs(container: HTMLElement, text: PlaybackText, mode: 'byWord' | 'byChar') {
  const result = new Map<string, Element[]>()
  const occurrence = new Map<string, number>()
  for (const shape of container.querySelectorAll(
    '[data-office-shape]:not([data-pptx-playback-id]),[data-pptx-morph]:not([data-pptx-playback-id])'
  )) {
    if (shape.querySelector('[data-pptx-playback-text]')) continue
    const groups = text.groups(
      [shape],
      {
        kind: 'show',
        id: '',
        at: 0,
        duration: 0,
        iterate: { type: mode === 'byWord' ? 'wd' : 'lt', delay: 0, backwards: false }
      },
      mode === 'byWord'
    )
    for (const group of groups) {
      const label = group.map((el) => el.textContent).join('')
      if (!label || group[0] === shape) continue
      // !! names constrain a word/character match to the authored pair.
      // The independent SVG background keeps its own object transform.
      const id = JSON.stringify([shape.getAttribute('data-pptx-morph'), label])
      const n = occurrence.get(id) ?? 0
      occurrence.set(id, n + 1)
      result.set(id + ':' + n, group)
    }
  }
  return result
}

// A word may change emphasis at different offsets on the two slides.
// Split only the temporary spans at the union of those offsets, before
// measuring any boxes. PlaybackText restores the original Text nodes.
function alignWord(source: Element[], target: Element[]) {
  for (let i = 0; i < source.length; i++) {
    const a = source[i].textContent!.length
    const b = target[i].textContent!.length
    if (a === b) continue
    const runs = a > b ? source : target
    const head = runs[i]
    const rest = head.cloneNode(false) as Element
    const value = head.textContent!
    const cut = Math.min(a, b)
    head.textContent = value.slice(0, cut)
    rest.textContent = value.slice(cut)
    head.after(rest)
    runs.splice(i + 1, 0, rest)
  }
}

function morph(
  incoming: HTMLElement,
  outgoing: HTMLElement,
  { sources, targets }: ReturnType<typeof indexMorph>,
  mode: PptxSlideTransition['morphBy'],
  animate: (el: Element, frames: Keyframe[]) => Animation,
  clock: Animation,
  duration: number,
  fadeUnpaired: boolean,
  morphModel?: ModelMorph
) {
  const groups = new Map<Element, { from: Element; x: number; y: number }>()
  const sourceText = new PlaybackText(),
    targetText = new PlaybackText()
  const matchText = mode === 'byWord' || mode === 'byChar'
  const oldText = matchText ? textPairs(outgoing, sourceText, mode) : undefined
  const newText = matchText ? textPairs(incoming, targetText, mode) : undefined
  if (mode === 'byWord' && oldText && newText) {
    for (const [id, target] of newText) {
      const source = oldText.get(id)
      if (source && (source.length > 1 || target.length > 1)) alignWord(source, target)
    }
  }
  const paper = incoming.querySelector<HTMLElement>(':scope > .slide') ?? incoming
  const bounds = paper.getBoundingClientRect()
  const scale = bounds.width / paper.offsetWidth || 1
  const pairs: [Element, Element, Keyframe, Keyframe][] = []
  const models: ModelPair[] = []
  const pair = (source: Element, target: Element) => {
    if (pairs.length >= 512) return
    const a = source.getBoundingClientRect(),
      b = target.getBoundingClientRect()
    if (!a.width || !a.height || !b.width || !b.height) return
    const id = source.getAttribute('data-pptx-model')
    if (
      id &&
      id === target.getAttribute('data-pptx-model') &&
      incoming.parentElement &&
      bounds.width &&
      bounds.height
    ) {
      models.push({ id, source, target, from: a, to: b, bounds, stage: incoming.parentElement })
    }
    const rotation = (el: Element) => {
      const transform = incoming.ownerDocument.defaultView!.getComputedStyle(el).transform
      const match = /^matrix\(([^)]+)\)$/.exec(transform)
      if (!match) return 0
      const [x, y] = match[1].split(',').map(Number)
      return (Math.atan2(y, x) * 180) / Math.PI
    }
    const turn = ((rotation(source) - rotation(target) + 540) % 360) - 180
    const localSize = (el: Element, key: 'width' | 'height', fallback: number) => {
      const v = (el as HTMLElement | SVGElement).style?.[key]
      return v?.endsWith('px') && parseFloat(v) > 0 ? parseFloat(v) : fallback
    }
    const aw = localSize(source, 'width', a.width / scale),
      ah = localSize(source, 'height', a.height / scale)
    const bw = localSize(target, 'width', b.width / scale),
      bh = localSize(target, 'height', b.height / scale)
    const parent = groupOf(target)
    const group = parent && groups.get(parent)
    let dx = (a.left - b.left + (a.width - b.width) / 2) / scale
    let dy = (a.top - b.top + (a.height - b.height) / 2) / scale
    let sx = aw / bw,
      sy = ah / bh,
      rx = 1,
      ry = 1
    if (target.classList.contains('group')) groups.set(target, { from: source, x: sx, y: sy })
    if (group && group.from === groupOf(source)) {
      // The group already carries its slide translation, rotation and scale.
      // Move its children only by the residual in each local coordinate space.
      const oldBox = (source as HTMLElement).style,
        newBox = (target as HTMLElement).style
      rx = group.x
      ry = group.y
      dx =
        ((parseFloat(oldBox.left) || 0) + aw / 2) / rx - ((parseFloat(newBox.left) || 0) + bw / 2)
      dy = ((parseFloat(oldBox.top) || 0) + ah / 2) / ry - ((parseFloat(newBox.top) || 0) + bh / 2)
      sx /= rx
      sy /= ry
    }
    pairs.push([
      source,
      target,
      { translate: dx + 'px ' + dy + 'px', scale: sx + ' ' + sy, rotate: turn + 'deg' },
      {
        translate: -dx * rx + 'px ' + -dy * ry + 'px',
        scale: 1 / sx + ' ' + 1 / sy,
        rotate: -turn + 'deg'
      }
    ])
  }
  for (const [key, target] of targets) {
    const source = sources.get(key)
    if (!source || !target) continue
    if (matchText && target.querySelector('[data-pptx-playback-text]')) continue
    pair(source, target)
  }
  for (const [key, target] of newText ?? []) {
    const source = oldText?.get(key)
    if (source) target.forEach((el, i) => pair(source[i], el))
  }
  // Morph gives departing objects the first third of the eased motion and
  // arriving ones the last. The slide itself is already dissolving, so
  // compensate for its opacity. Implicit endpoints keep authored opacity.
  if (fadeUnpaired) {
    const leave = [
      { opacity: 0, offset: 1 / 3 },
      { opacity: 0, offset: 1 }
    ]
    const enter = [
      { opacity: 0, offset: 0 },
      { opacity: 0, offset: 2 / 3, easing: 'cubic-bezier(.33,.5,.67,.78)' }
    ]
    const matchedGroups = new Set<Element>()
    for (const [target, { from }] of groups) {
      matchedGroups.add(from)
      matchedGroups.add(target)
    }
    const fades: [Element, Keyframe[]][] = []
    const unmatched = (
      objects: ReadonlyMap<string, Element | Element[] | null>,
      other: ReadonlyMap<string, unknown>,
      frames: Keyframe[]
    ) => {
      for (const [id, item] of objects) {
        if (!item || other.has(id)) continue
        for (const el of Array.isArray(item) ? item : [item]) {
          if (fades.length >= 2 * (512 - pairs.length)) return
          const parent = groupOf(el)
          if (parent && !matchedGroups.has(parent)) continue
          if (matchText && el.querySelector('[data-pptx-playback-text]')) continue
          if (!backgroundArt(el, bounds)) fades.push([el, frames])
        }
      }
    }
    unmatched(sources, targets, leave)
    unmatched(targets, sources, enter)
    if (oldText && newText) {
      unmatched(oldText, newText, leave)
      unmatched(newText, oldText, enter)
    }
    for (const [element, frames] of fades) animate(element, frames)
  }
  const neutral = { translate: '0px 0px', scale: '1 1', rotate: '0deg' }
  for (const [source, target, from, to] of pairs) {
    animate(target, [from, neutral])
    animate(source, [neutral, to])
  }
  let alive = true,
    restorePaths: (() => void) | undefined
  const restoreModels: (() => void)[] = []
  if (morphModel)
    for (const model of models) {
      void morphModel(model, clock, duration, () => alive)
        .then((cleanup) => {
          if (cleanup) {
            if (alive) restoreModels.push(cleanup)
            else cleanup()
          }
        })
        .catch(() => {
          /* Keep the authored poster when WebGL is unavailable. */
        })
    }
  const vectors = pairs
    .filter(([s, t]) => s.localName === 'svg' && t.localName === 'svg')
    .map(([s, t]) => [s, t] as const)
  if (vectors.length)
    void loadMorphPaths()
      .then((module) => {
        if (alive) restorePaths = module.animateContours(vectors, clock, duration)
      })
      .catch(() => {})
  return () => {
    alive = false
    restorePaths?.()
    for (const restore of restoreModels) restore()
    sourceText.destroy()
    targetText.destroy()
  }
}

// Keep the original backgrounds in the same shadow root. Moving just the
// background preserves gradients, local SVG references and the live players.
function separateBackgrounds(
  incoming: HTMLElement,
  outgoing: HTMLElement,
  animate: (element: Element, frames: Keyframe[]) => Animation
) {
  const parent = incoming.parentElement
  if (!parent) return
  const doc = parent.ownerDocument
  const layer = doc.createElement('div')
  layer.dataset.pptxTransitionBackground = ''
  layer.setAttribute('aria-hidden', 'true')
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:0'
  const restore: (() => void)[] = []
  for (const slot of [outgoing, incoming]) {
    const slide = slot.matches('.slide') ? slot : slot.querySelector<HTMLElement>(':scope > .slide')
    if (!slide) continue
    const plate = doc.createElement('div')
    plate.style.cssText =
      'position:absolute;top:0;left:0;overflow:hidden;transform-origin:top left;'
    plate.style.width = slide.offsetWidth + 'px'
    plate.style.height = slide.offsetHeight + 'px'
    plate.style.background = doc.defaultView!.getComputedStyle(slide).background
    if (parent.classList.contains('has-fitted-slots'))
      plate.style.transform = 'scale(var(--pptx-slide-scale))'
    const background = slide.querySelector<HTMLElement>(':scope > .slide-background')
    if (background) {
      const anchor = doc.createComment('slide background')
      background.replaceWith(anchor)
      plate.append(background)
      restore.push(() => anchor.replaceWith(background))
    }
    slide.setAttribute('data-pptx-floating-content', '')
    restore.push(() => slide.removeAttribute('data-pptx-floating-content'))
    layer.append(plate)
  }
  parent.prepend(layer)
  if (layer.children.length === 2)
    animate(layer.lastElementChild!, [{ opacity: 0 }, { opacity: 1 }])
  return () => {
    for (const undo of restore) undo()
    layer.remove()
  }
}

export function animateSlideTransition(
  incoming: HTMLElement,
  outgoing: HTMLElement | null,
  transition: PptxSlideTransition,
  finish: () => void,
  morphModel?: ModelMorph
) {
  const linkedPan =
    transition.effect === 'pan' &&
    outgoing &&
    !transition.throughBlack &&
    hasMatchingNames(incoming, outgoing)
  const frames: Pair = linkedPan
    ? { incoming: fade() }
    : cameraEffects.has(transition.effect) || transition.effect === 'circle'
      ? transitionFrames(transition, incoming.offsetWidth || 960, incoming.offsetHeight || 540)
      : transitionFrames(transition)
  const animations: Animation[] = []
  const matching = transition.effect === 'morph' || linkedPan
  const objects = matching && outgoing ? indexMorph(outgoing, incoming) : undefined
  const easing = matching
    ? linkedPan ||
      transition.morphBy === 'byWord' ||
      transition.morphBy === 'byChar' ||
      (objects && hasMovingPair(objects))
      ? 'cubic-bezier(.27,.06,.34,1)'
      : 'cubic-bezier(.33,0,.57,1)'
    : transition.effect === 'gallery' ||
        transition.effect === 'fallOver' ||
        transition.effect === 'prestige' ||
        transition.effect === 'flip' ||
        (transition.effect === 'prism' && transition.inverted && !transition.content)
      ? 'linear'
      : transition.effect === 'wedge'
        ? 'cubic-bezier(.36,.24,.58,.83)'
        : transition.effect === 'push'
          ? 'cubic-bezier(.36,0,.59,1)'
          : cameraEffects.has(transition.effect)
            ? 'cubic-bezier(.36,0,.64,1)'
            : 'linear'
  const animate = (element: Element, keyframes: Keyframe[]) => {
    const animation = element.animate(keyframes, {
      duration: transition.duration,
      easing,
      fill: 'both'
    })
    animations.push(animation)
    return animation
  }
  const content =
    transition.effect === 'reveal'
      ? !transition.throughBlack
      : transition.content ||
        transition.effect === 'conveyor' ||
        transition.effect === 'ferris' ||
        transition.effect === 'window' ||
        transition.effect === 'rotate' ||
        transition.effect === 'orbit' ||
        (transition.effect === 'flythrough' && !transition.throughBlack)
  const restoreBackgrounds =
    content && outgoing
      ? separateBackgrounds(incoming, outgoing, (el, keys) => {
          if (transition.effect === 'reveal' || transition.effect === 'window')
            keys[0].easing = 'cubic-bezier(.36,0,.64,1)'
          return animate(el, keys)
        })
      : undefined
  if (transition.effect === 'gallery') {
    incoming.setAttribute('data-pptx-gallery', '')
    outgoing?.setAttribute('data-pptx-gallery', '')
  }
  const lower = outgoing && frames.outgoing ? animate(outgoing, frames.outgoing) : undefined
  const leading = animate(incoming, frames.incoming)
  const restore =
    outgoing && objects
      ? morph(
          incoming,
          outgoing,
          objects,
          transition.morphBy,
          animate,
          leading,
          transition.duration,
          transition.effect === 'morph' && !transition.throughBlack,
          morphModel
        )
      : undefined
  leading.onfinish = finish
  let alive = true,
    removeSurface: (() => void) | undefined
  const loaded =
    outgoing && !transition.throughBlack && surfaceEffects.has(transition.effect) && loadSurfaces()
  if (outgoing && loaded) {
    const active = () => alive && leading.playState !== 'finished' && leading.playState !== 'idle'
    void loaded
      .then((module) =>
        module.playSurface(
          incoming,
          outgoing,
          transition,
          leading,
          active,
          (base) => {
            ;(leading.effect as KeyframeEffect).setKeyframes(base)
            lower?.cancel()
          },
          (element, keys) => {
            const follower = animate(element, keys)
            if (leading.playState === 'paused') follower.pause()
            if (leading.playState !== 'paused' && leading.startTime != null)
              follower.startTime = leading.startTime
            else follower.currentTime = leading.currentTime
          }
        )
      )
      .then((cleanup) => {
        if (alive) removeSurface = cleanup
        else cleanup?.()
      })
      .catch(() => {
        /* The two live slides continue if the browser cannot capture a texture. */
      })
  }
  const stop = () => {
    alive = false
    removeSurface?.()
    for (const animation of animations) {
      animation.onfinish = null
      animation.cancel()
    }
    restore?.()
    restoreBackgrounds?.()
    if (transition.effect === 'gallery') {
      incoming.removeAttribute('data-pptx-gallery')
      outgoing?.removeAttribute('data-pptx-gallery')
    }
  }
  return Object.assign(stop, { clock: leading })
}
