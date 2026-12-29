import type { AnimateModel, PptxPlaybackAction, PptxPlaybackStep, PptxSlidePlayback } from './playback-types';
import { mediaSelector, pausePptxMedia } from './playback-media';
import { revealFrames } from './playback-effects';
import { objectDissolve } from './playback-dissolve';
import { geometryFrames, measureBox, type SlideBox } from './playback-geometry';
import { colorFrames } from './playback-color';
import { PlaybackText } from './playback-text';
import { graphicTargets } from './playback-graphics';
export { animateSlideTransition, matchedModel, prepareTransition } from './playback-transitions';

const targetSelector = '[data-pptx-playback-id]';
const hiddenAttribute = 'data-pptx-playback-hidden';
export const reducesMotion = (slide: HTMLElement) =>
  !!slide.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

type BoundAction = PptxPlaybackAction & { elements: Element[] };
type BoundStep = { actions: BoundAction[]; duration: number };
type InitialVisibility = { hidden: boolean; aria: string | null };
type MediaState = Pick<HTMLMediaElement, 'loop' | 'volume' | 'muted'> & { slides?: number };

// A background track belongs to this show, not to the virtualized slide
// window. Move the decoder itself so no seek or second play gesture is needed.
export class PptxShowAudio {
  private readonly tracks = new Map<HTMLMediaElement, { first: number; end: number }>();

  constructor(private readonly overlay: HTMLElement) {}

  advance(from: number, to: number, player: PptxSlidePlayer | null) {
    this.stop(to);
    if (to <= from) return;
    player?.transferAudio((media, saved, count) => {
      if (to >= from + count || this.tracks.size >= 16) return false;
      const preview = media.cloneNode(false) as HTMLAudioElement;
      preview.loop = saved.loop;
      preview.muted = saved.muted;
      preview.volume = saved.volume;
      media.before(preview);
      media.hidden = true;
      this.overlay.appendChild(media);
      this.tracks.set(media, { first: from, end: from + count });
      return true;
    });
  }

  stop(next?: number) {
    for (const [track, range] of this.tracks) {
      if (next !== undefined && next > range.first && next < range.end &&
          !track.ended && !track.paused) continue;
      if (!track.paused) track.pause();
      track.remove();
      this.tracks.delete(track);
    }
  }
}
type Channel = {
  timers: Set<number>;
  animations: Set<Animation>;
  pending?: BoundStep;
};
const channel = (): Channel => ({ timers: new Set(), animations: new Set() });
const visibilityAction = <T extends PptxPlaybackAction>(action: T): action is Extract<T, { kind: 'show' | 'hide' }> =>
  action.kind === 'show' || action.kind === 'hide';
const mediaAction = <T extends PptxPlaybackAction>(action: T): action is Extract<T, { kind: 'play' | 'pause' | 'stop' | 'togglePause' }> =>
  action.kind === 'play' || action.kind === 'pause' || action.kind === 'stop' || action.kind === 'togglePause';

function paintsShape(action: PptxPlaybackAction) {
  return (action.kind === 'color' || action.kind === 'discrete')
    ? action.property === 'fill' || action.property === 'stroke'
    : action.kind === 'paint' && action.property !== 'opacity';
}

function targets(roots: Element[], action: PptxPlaybackAction) {
  if (action.kind === 'model') return roots.filter(root => root.hasAttribute('data-pptx-model'));
  if (mediaAction(action)) return roots.flatMap(root => Array.from(root.querySelectorAll(mediaSelector)));
  if (action.part) roots = graphicTargets(roots, action.part);
  const range = action.paragraphs;
  const elements = range ? roots.flatMap(root =>
    Array.from(root.querySelectorAll(':scope > .slide-prgrph')).slice(range[0], range[1] + 1)) : roots;
  const text = action.kind === 'textStyle' || (action.kind === 'discrete' && action.property === 'fontWeight') ||
    (action.kind === 'numeric' && action.property === 'style.fontSize') ||
    ((action.kind === 'color' || action.kind === 'discrete') && action.property === 'color');
  if (!text && !paintsShape(action)) return elements;
  if (text && (action.characters || action.iterate)) return elements;
  const selector = text ? '[data-office-paragraph] span:not([data-pptx-playback-text],[data-pptx-playback-text] *)' :
    'path,rect,ellipse,polygon,polyline,circle,line';
  return elements.flatMap(el => Array.from(el.querySelectorAll(selector)).filter(node => !node.closest('defs')));
}

// Integrate the smoothstep velocity over a ramp. Its mean speed is half
// the cruising speed. The deceleration interval mirrors this distance.
function rampDistance(time: number, duration: number) {
  const u = time / duration;
  return time * u * u * (1 - u / 2);
}

// One motion profile is shared by all glyphs in an iterated text effect.
const ramps = new Map<string, string>();
function pacing({ accelerate: a = 0, decelerate: d = 0, timeFilter }: PptxPlaybackAction) {
  if (!a && !d && !timeFilter) return 'linear';
  const linear = typeof CSS !== 'undefined' && CSS.supports('animation-timing-function', 'linear(0,1)');
  if (linear && timeFilter) return 'linear(' + timeFilter.map(([x,y]) => y + ' ' + (100*x) + '%').join(',') + ')';
  if (a + d > 1 || (!a && !d)) return 'linear';
  if (!linear) {
    if (a === 1) return 'cubic-bezier(.333333,0,.666667,.333333)';
    if (d === 1) return 'cubic-bezier(.333333,.666667,.666667,1)';
    return 'cubic-bezier(' + a * .5 + ',0,' + (1 - d * .5) + ',1)';
  }
  const key = a + '/' + d;
  const cached = ramps.get(key);
  if (cached) return cached;
  const speed = 1 / (1 - (a + d) / 2);
  const values = Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    const fraction = t < a ? speed * rampDistance(t, a) :
      t > 1 - d ? 1 - speed * rampDistance(1 - t, d) : speed * (t - a / 2);
    return +fraction.toFixed(6);
  });
  const result = 'linear(' + values.join(',') + ')';
  if (ramps.size < 32) ramps.set(key, result);
  return result;
}

function animationTiming(action: PptxPlaybackAction): KeyframeAnimationOptions {
  const { duration, repeat = 1, reverse = false } = action;
  return {
    duration,
    easing: pacing(action),
    direction: reverse ? 'alternate' : 'normal',
    iterations: repeat === -1 ? Infinity : repeat * (reverse ? 2 : 1),
    fill: action.hold ? 'forwards' : 'none',
  };
}

function visualFrames(slide: HTMLElement, element: Element, action: BoundAction, boxes: WeakMap<Element, SlideBox>) {
  if (action.kind === 'discrete') {
    return action.values.map(({offset, value}) => ({ offset, [action.property]: value, easing: 'steps(1, end)' }));
  }
  if (action.kind === 'textStyle') return [{ [action.property]: action.value }, { [action.property]: action.value }];
  if (action.kind === 'color') {
    return colorFrames(action, slide.ownerDocument.defaultView!.getComputedStyle(element).getPropertyValue(action.property));
  }
  if (action.kind === 'paint') {
    if (action.property === 'strokeOpacity' && action.value === 1 &&
        parseFloat(slide.ownerDocument.defaultView!.getComputedStyle(element).strokeWidth) === 0) {
      const visible = { strokeOpacity: 1, strokeWidth: '1px' };
      return [visible, visible];
    }
    if (action.property !== 'fillType') return [{ [action.property]: action.value }, { [action.property]: action.value }];
    const view=slide.ownerDocument.defaultView!;
    const fill=view.getComputedStyle(element).fill;
    const id=/url\(["']?[^)]*#([\w.:-]+)["']?\)/.exec(fill)?.[1];
    const gradient=id && element.closest('svg')?.getElementById(id);
    const stop=gradient && gradient.querySelector('stop');
    if(!stop)return [];
    const color=view.getComputedStyle(stop).stopColor;
    return [{fill:color},{fill:color}];
  }
  // A slide has fixed authored coordinates. Resizing scales the stage, not
  // the coordinate space, so the same shape only needs measuring once.
  let box = boxes.get(element);
  if (!box) {
    box = measureBox(slide, element);
    boxes.set(element, box);
  }
  if (action.kind === 'numeric' && action.property === 'style.fontSize' && box.fontSize === undefined) {
    box.fontSize = parseFloat(slide.ownerDocument.defaultView!.getComputedStyle(element).fontSize) || 16;
  }
  return geometryFrames(action, box);
}

// Keep an independent clock for each click trigger. A new step only resolves
// unfinished work on its own clock. Leaving the slide tears all clocks down.
export class PptxSlidePlayer {
  private readonly view: Window;
  private readonly initial: BoundStep | undefined;
  private readonly steps: BoundStep[];
  private readonly main = channel();
  private readonly clips?: { step: BoundStep; clock: Channel };
  private readonly text = new PlaybackText();
  private readonly boxes = new WeakMap<Element, SlideBox>();
  private readonly triggers = new Map<string, { clock: Channel; steps: BoundStep[]; index: number }>();
  private readonly visibility = new Map<Element, InitialVisibility>();
  private readonly mediaState = new Map<HTMLMediaElement, MediaState>();
  private readonly posters = new Map<HTMLMediaElement, (play?: boolean) => (() => void) | undefined>();
  private readonly visibilityAnimations = new Map<Element, Animation>();
  private readonly held = new Map<Element, Map<string, Animation>>();
  private readonly pendingCharts = new Map<Element, { actions: BoundAction[]; ready: () => void }>();
  private readonly deferred = new Set<BoundAction>();
  private remainingBindings = 8192;
  private index = 0;

  constructor(private readonly slide: HTMLElement, playback: PptxSlidePlayback,
      private readonly animateModel?: AnimateModel) {
    this.view = slide.ownerDocument.defaultView || window;
    const shapes = new Map<string, Element[]>();
    slide.querySelectorAll(targetSelector).forEach(element => {
      const id = element.getAttribute('data-pptx-playback-id')!;
      const siblings = shapes.get(id) ?? [];
      siblings.push(element);
      shapes.set(id, siblings);
    });
    // Targets can reappear in a later click sequence. Plan once, only when
    // a word cue occurs, so a later character range never targets a whole word.
    let letters: Set<string> | undefined;
    const needsLetters = (id: string) => {
      if (!letters) {
        const ids = new Set<string>();
        const scan = (step?: PptxPlaybackStep) => {
          for (const action of step?.actions ?? []) {
            if (action.characters || action.iterate?.type === 'lt') ids.add(action.id);
          }
        };
        scan(playback.initial);
        scan(playback.modelClips);
        playback.steps?.forEach(scan);
        playback.triggers?.forEach(trigger => trigger.steps.forEach(scan));
        letters = ids;
      }
      return letters.has(id);
    };
    const bind = (step: PptxPlaybackStep): BoundStep => {
      const actions: BoundAction[] = [];
      let duration = step.duration;
      for (const action of step.actions) {
        if (!this.remainingBindings) break;
        const roots = shapes.get(action.id) ?? [];
        const elements = targets(roots, action);
        if (mediaAction(action) && action.hideIcon) {
          for (const root of roots) {
            if (root.querySelector('audio[data-pptx-media-id]') && !this.visibility.has(root)) {
              this.visibility.set(root, { hidden: true, aria: root.getAttribute('aria-hidden') });
            }
          }
        }
        if (!elements.length && action.part?.kind === 'chart' && roots.length === 1 &&
            /^chart\d+$/.test(roots[0].id) && !roots[0].querySelector('svg') &&
            !roots[0].hasAttribute('data-file-viewer-missing-capability')) {
          const waiting = { ...action, elements };
          this.bindAfterRender(roots[0], waiting);
          actions.push(waiting);
          continue;
        }
        if (!elements.length) continue;
        // A brush can carry both letter-level text and whole-shape paint
        // tracks. Iterating SVG paths as words would drop the fill entirely.
        const groups = !paintsShape(action) && (action.iterate || action.characters)
          ? this.text.groups(elements, action, action.iterate?.type === 'wd' && !needsLetters(action.id)) : [elements];
        // When animBg is set the outline consumes the first interval,
        // followed by the first word or letter in the same click group.
        if (action.animateBackground && action.iterate && !paintsShape(action) &&
            action.kind !== 'textStyle' && action.kind !== 'color' && action.kind !== 'discrete' &&
            !(action.kind === 'numeric' && action.property === 'style.fontSize')) {
          const shapes = elements.filter(el => el.localName === 'svg');
          if (shapes.length && groups[0] !== elements) groups.unshift(shapes);
        }
        const delay = action.iterate?.delay ?? 0;
        for (const [index, group] of groups.entries()) {
          if (!group.length || group.length > this.remainingBindings || action.at + delay * index > 600000) break;
          this.remainingBindings -= group.length;
          actions.push({ ...action, at: action.at + delay * index, elements: group });
          duration = Math.max(duration, step.duration + delay * index);
          this.rememberVisibility(action, group);
        }
      }
      return { actions: actions.sort((a, b) => a.at - b.at), duration };
    };
    this.initial = playback.initial && bind(playback.initial);
    if (playback.modelClips) this.clips = {step:bind(playback.modelClips),clock:channel()};
    this.steps = (playback.steps ?? []).map(bind).filter(step => step.actions.length > 0);
    for (const { id, steps } of playback.triggers ?? []) {
      if (!shapes.has(id)) continue;
      const sequence = steps.map(bind).filter(step => step.actions.length);
      if (sequence.length) this.triggers.set(id, { steps: sequence, clock: channel(), index: 0 });
    }
    this.resetVisibility();
  }

  get stepIndex() { return this.index; }
  get stepCount() { return this.steps.length; }
  get hasNext() { return this.index < this.steps.length; }

  get firstModel() {
    const find = (step?: BoundStep) => step?.actions.find(a => a.kind === 'model')?.elements[0];
    return find(this.initial) ?? find(this.clips?.step) ?? find(this.steps[0]);
  }

  private static poster(video: HTMLVideoElement, source: string) {
    const poster = video.ownerDocument.createElement('img');
    poster.alt = '';
    poster.dataset.pptxVideoPoster = '';
    poster.src = source;
    return poster;
  }

  // Only prepare one embedded still. Never seek, play or load the decoder
  // on an unselected slide, or follow an external poster link.
  static preparePoster(slot: Element, step: PptxPlaybackStep) {
    const cue = step.actions.find(action => action.kind === 'play' && action.at === 0);
    if (!cue) return;
    for (const video of slot.querySelectorAll<HTMLVideoElement>('video[data-pptx-media-id][poster]')) {
      if (video.closest(targetSelector)?.getAttribute('data-pptx-playback-id') !== cue.id ||
          !video.paused || video.currentTime || !video.src.startsWith('blob:')) continue;
      const source = video.getAttribute('poster')?.trim();
      if (source && /^data:image\//i.test(source))
        return { video, source, poster: this.poster(video, source) };
    }
  }

  start(delay: number, prepared?: ReturnType<typeof PptxSlidePlayer.preparePoster>, fade?: Animation) {
    // The first media cue is due *after* the incoming transition. Keep the
    // poster in the composited slide until then. An active native video layer
    // underneath the incoming opacity animation is expensive on iOS.
    if (delay && this.initial) {
      for (const action of this.initial.actions) {
        if (action.kind !== 'play' || action.at !== 0) continue;
        for (const element of action.elements) {
          const video = element as HTMLVideoElement;
          if (video.localName !== 'video' || !video.paused || video.currentTime || this.posters.has(video)) continue;
          // Embedded posters can span megabytes. Use the already-sanitized
          // attribute once, without resolving it twice as a document URL.
          const source = video.getAttribute('poster')?.trim();
          if (!source || !/^data:image\//i.test(source)) continue;
          const poster = prepared?.video === video && prepared.source === source
            ? prepared.poster : PptxSlidePlayer.poster(video, source);
          poster.style.cssText = video.style.cssText;
          video.before(poster);
          const preload = video.preload;
          // The user has selected this slide and requested a timed play.
          // Overlap preparation of its local decoder with the transition.
          // Never start another load for a playing, seeking or manual clip.
          const src = video.src;
          let warm = false;
          const prepare = () => {
            if (video.src !== src || video.preload !== preload || !video.paused || video.currentTime ||
                video.seeking || video.readyState || video.autoplay || video.error ||
                video.networkState === video.NETWORK_LOADING) return;
            warm = true;
            video.preload = 'auto';
            video.load();
          };
          let timer: number | undefined;
          let pendingPaint: number | undefined;
          const uncover = () => {
            if (this.posters.get(video) !== restore) return;
            this.posters.delete(video);
            if (timer !== undefined) this.view.clearTimeout(timer);
            if (pendingPaint !== undefined) this.view.cancelAnimationFrame(pendingPaint);
            poster.remove();
            if (warm && video.preload === 'auto') video.preload = preload;
          };
          const restore = (play = false) => {
            video.removeEventListener('suspend', prepare);
            // The cue can arrive before the first frame. Expose the controls
            // now, but keep the selected blob loading until play settles.
            // Cancellation still owns the same idempotent cleanup.
            if (play && warm && video.readyState < video.HAVE_CURRENT_DATA) {
              poster.remove();
              return uncover;
            }
            // On touch WebKit the cue timer can beat the last opacity frame.
            // Start playback on cue but avoid compositing the native layer
            // through a fade. A stalled clock must not hide the controls.
            if (play && fade?.playState === 'running' && video.playsInline && video.readyState >= 2 &&
                this.view.matchMedia?.('(pointer: coarse)').matches &&
                video.ownerDocument.defaultView?.CSS?.supports?.('-webkit-touch-callout', 'none')) {
              if (timer === undefined) {
                timer = this.view.setTimeout(uncover, 50);
                void fade.finished.then(() => {
                  if (this.posters.get(video) !== restore) return;
                  if (video.paused || !this.view.requestAnimationFrame) return uncover();
                  // Let WebKit commit the last opacity frame before it attaches
                  // native controls. Playback is already running. The original
                  // 50 ms timer still bounds the handoff if frames stall.
                  pendingPaint = this.view.requestAnimationFrame(() => {
                    pendingPaint = this.view.requestAnimationFrame(uncover);
                  });
                }, uncover);
              }
            } else uncover();
          };
          this.posters.set(video, restore);
          if (delay >= 180 && src.startsWith('blob:') && !video.seeking && !video.readyState && !video.autoplay) {
            // A preload=none probe may still be selecting the resource on
            // navigation. Wait for it to go idle, never interrupt a load.
            if (video.networkState !== video.NETWORK_LOADING) prepare();
            else if (preload === 'none') video.addEventListener('suspend', prepare, { once: true });
          }
        }
      }
    }
    if (this.steps.some(step => step.actions.some(a => visibilityAction(a) && a.effect === 'dissolve')) &&
        !reducesMotion(this.slide)) objectDissolve(this.slide.ownerDocument, true);
    if (this.clips && !reducesMotion(this.slide)) this.run(this.clips.step,this.clips.clock,delay);
    return this.initial ? this.run(this.initial, this.main, delay) : 0;
  }

  trigger(element: Element | null) {
    for (let el = element; el && el !== this.slide; el = el.parentElement) {
      const id = el.getAttribute?.('data-pptx-playback-id');
      const trigger = id && this.triggers.get(id);
      if (!trigger) continue;
      this.settle(trigger.clock);
      this.run(trigger.steps[trigger.index], trigger.clock);
      trigger.index = (trigger.index + 1) % trigger.steps.length;
      return true;
    }
    return false;
  }

  next() {
    this.settle(this.main);
    const step = this.steps[this.index];
    if (!step) return undefined;
    this.index += 1;
    return this.run(step, this.main);
  }

  previous() {
    if (this.index === 0) return false;
    this.index -= 1;
    this.clear();
    pausePptxMedia(this.slide);
    this.resetVisibility();
    this.restore(this.initial);
    for (let i = 0; i < this.index; i++) this.restore(this.steps[i]);
    return true;
  }

  finish() {
    if (this.clips) {
      const { clock }=this.clips;
      for (const timer of clock.timers) this.view.clearTimeout(timer);
      clock.timers.clear();
      for (const motion of clock.animations) motion.pause();
    }
    this.settle(this.main);
    for (const trigger of this.triggers.values()) this.settle(trigger.clock);
  }

  destroy() {
    if (this.clips) this.cancel(this.clips.clock);
    this.clear();
    for (const [frame, pending] of this.pendingCharts) frame.removeEventListener('pptxchartready', pending.ready);
    this.pendingCharts.clear();
    for (const [media, saved] of this.mediaState) {
      if (!media.paused) media.pause();
      media.loop = saved.loop;
      media.muted = saved.muted;
      if (media.volume !== saved.volume) media.volume = saved.volume;
    }
    this.mediaState.clear();
    this.text.destroy();
    for (const [element, state] of this.visibility) {
      element.removeAttribute(hiddenAttribute);
      if (state.aria === null) element.removeAttribute('aria-hidden');
      else element.setAttribute('aria-hidden', state.aria);
    }
  }

  private rememberVisibility(action: PptxPlaybackAction, group: Element[], initialize = false) {
    if (!visibilityAction(action)) return;
    for (const element of group) {
      if (this.visibility.has(element)) continue;
      const hidden = action.kind === 'show';
      this.visibility.set(element, { hidden, aria: element.getAttribute('aria-hidden') });
      if (initialize) this.setVisible(element, !hidden);
    }
  }

  // A direct jump into a windowed slide may precede the lazy chart import.
  // Bind once after drawing, then restore only cues the user already advanced.
  private bindAfterRender(frame: Element, action: BoundAction) {
    const pending = this.pendingCharts.get(frame);
    if (pending) {
      pending.actions.push(action);
      return;
    }
    const actions = [action];
    const ready = () => {
      this.pendingCharts.delete(frame);
      for (const item of actions) {
        const nodes = targets([frame], item);
        if (!nodes.length || nodes.length > this.remainingBindings) continue;
        this.remainingBindings -= nodes.length;
        item.elements = nodes;
        this.rememberVisibility(item, nodes, true);
      }
      for (const item of this.deferred) {
        if (!item.elements.length) continue;
        this.deferred.delete(item);
        this.apply(item, this.main, true);
      }
    };
    frame.addEventListener('pptxchartready', ready, { once: true });
    this.pendingCharts.set(frame, { actions, ready });
  }

  private resetVisibility() {
    for (const [element, { hidden }] of this.visibility) this.setVisible(element, !hidden);
  }

  private setVisible(element: Element, visible: boolean) {
    element.toggleAttribute(hiddenAttribute, !visible);
    if (visible) element.removeAttribute('aria-hidden');
    else element.setAttribute('aria-hidden', 'true');
  }

  // A held WAAPI effect leaves inline styles, export clones and base rotation
  // intact. Replace only its own channel; X/Y/scale/rotation can run together.
  private hold(element: Element, action: BoundAction, animation: Animation) {
    const key = 'property' in action ? action.property : action.kind;
    const channels = this.held.get(element) ?? new Map<string, Animation>();
    channels.get(key)?.cancel();
    channels.set(key, animation);
    this.held.set(element, channels);
  }

  private restore(step?: BoundStep) {
    for (const action of step?.actions ?? []) {
      if (!action.elements.length) this.deferred.add(action);
      if (visibilityAction(action)) {
        action.elements.forEach(element => this.setVisible(element, action.kind === 'show'));
      } else if (action.hold && !mediaAction(action)) {
        this.apply(action, this.main, true);
      }
    }
  }

  private run(step: BoundStep, clock: Channel, delay = 0) {
    clock.pending = step;
    const batches = new Map<number, BoundAction[]>();
    for (const action of step.actions) {
      const at = action.at + delay;
      const batch = batches.get(at) ?? [];
      batch.push(action);
      batches.set(at, batch);
    }
    for (const [at, batch] of batches) {
      const start = () => {
        const instant = reducesMotion(this.slide);
        for (const action of batch) this.apply(action, clock, instant);
      };
      if (!at) start();
      else {
        const timer = this.view.setTimeout(() => {
          clock.timers.delete(timer);
          start();
        }, at);
        clock.timers.add(timer);
      }
    }
    return step.duration;
  }

  private apply(action: BoundAction, clock: Channel, instant: boolean) {
    if (!action.elements.length) this.deferred.add(action);
    for (const element of action.elements) {
      if (mediaAction(action)) {
        this.applyMedia(element as HTMLMediaElement, action);
        continue;
      }
      const canAnimate = typeof element.animate === 'function' && (action.duration > 0 || action.hold || action.kind === 'paint' || action.kind === 'textStyle');
      let frames: Keyframe[];
      if (visibilityAction(action)) {
        const running = this.visibilityAnimations.get(element);
        if (running) {
          running.onfinish = null;
          running.cancel();
          this.visibilityAnimations.delete(element);
        }
        const show = action.kind === 'show';
        if (!action.effect || instant || !canAnimate) {
          this.setVisible(element, show);
          continue;
        }
        if (!show && element.hasAttribute(hiddenAttribute)) continue;
        this.setVisible(element, true);
        // animEffect uses the starting edge of the wipe. The slide
        // transition's dir, in contrast, denotes the direction of travel.
        const direction = show && action.effect === 'wipe' && action.direction ?
          ({ left: 'right', right: 'left', up: 'down', down: 'up' } as const)[action.direction] : action.direction;
        const mask = action.effect === 'dissolve' ? objectDissolve(element.ownerDocument) : undefined;
        const reveal = mask ?? revealFrames(action.effect, action.variant, direction, !show);
        frames = show ? reveal : reveal.slice().reverse();
      } else {
        if (!canAnimate || (instant && !action.hold)) continue;
        // A 3D channel shares normal pause, seek, repeat and trigger timing.
        // Its clock has no CSS properties: the model renderer samples it.
        if (action.kind === 'model' && !this.animateModel) continue;
        frames = action.kind === 'model' ? [{}, {}] : visualFrames(this.slide, element, action, this.boxes);
        if (!frames.length) continue;
      }
      let timing = animationTiming(action);
      if (instant) {
        const final = action.reverse ? frames[0] : frames[frames.length - 1];
        const still = { ...final, offset: undefined };
        frames = [still, still];
        timing = { duration: 0, fill: 'forwards' };
        if (action.kind === 'model' && action.reverse) timing.direction = 'reverse';
      }
      const animation = element.animate(frames, timing);
      if (action.kind === 'model') {
        void this.animateModel?.(element, action, animation).catch(() => { /* Keep the authored poster. */ });
      }
      if (instant) {
        this.hold(element, action, animation);
        continue;
      }
      clock.animations.add(animation);
      if (visibilityAction(action)) this.visibilityAnimations.set(element, animation);
      animation.onfinish = () => {
        clock.animations.delete(animation);
        if (visibilityAction(action)) {
          if (this.visibilityAnimations.get(element) !== animation) return;
          this.visibilityAnimations.delete(element);
          this.setVisible(element, action.kind === 'show');
        } else if (action.hold) this.hold(element, action, animation);
      };
    }
  }

  transferAudio(take: (media: HTMLMediaElement, saved: MediaState, count: number) => boolean) {
    for (const [media, saved] of this.mediaState) {
      if (saved.slides && media.localName === 'audio' && !media.paused && !media.ended &&
          take(media, saved, saved.slides)) this.mediaState.delete(media);
    }
  }

  private applyMedia(media: HTMLMediaElement, action: BoundAction) {
    const release = this.posters.get(media)?.(action.kind === 'play');
    if (action.kind === 'play' || (action.kind === 'togglePause' && media.paused)) {
      if (!this.mediaState.has(media)) {
        this.mediaState.set(media, { loop: media.loop, volume: media.volume, muted: media.muted, slides: action.slides });
        if (action.loop !== undefined) media.loop = action.loop;
        if (action.volume === 0) media.muted = true;
        else if (action.volume !== undefined) media.volume = action.volume;
      }
      if (action.from !== undefined && media.currentTime !== action.from) {
        try { media.currentTime = action.from; } catch { /* Some decoders need metadata first. */ }
      }
      const playing = media.play();
      if (!playing) release?.();
      else void playing.then(release, release ?? (() => undefined));
    } else {
      if (!media.paused) media.pause();
      if (action.kind === 'stop') media.currentTime = 0;
    }
  }

  private settle(clock: Channel) {
    if (!clock.timers.size && !clock.animations.size) {
      clock.pending = undefined;
      return;
    }
    const step = clock.pending;
    this.cancel(clock);
    this.restore(step);
  }

  private cancel(clock: Channel) {
    if (clock === this.main) {
      for (const restore of this.posters.values()) restore();
      this.posters.clear();
    }
    clock.pending = undefined;
    for (const timer of clock.timers) this.view.clearTimeout(timer);
    for (const animation of clock.animations) {
      animation.onfinish = null;
      animation.cancel();
    }
    clock.timers.clear();
    clock.animations.clear();
  }

  private clear() {
    this.deferred.clear();
    this.cancel(this.main);
    for (const trigger of this.triggers.values()) {
      this.cancel(trigger.clock);
      trigger.index = 0;
    }
    for (const channels of this.held.values()) for (const animation of channels.values()) animation.cancel();
    this.held.clear();
    this.visibilityAnimations.clear();
  }
}
