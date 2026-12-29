import type { PptxViewer } from './viewer';
import type { PptxShowAudio, PptxSlidePlayer } from './playback';
import { pausePptxMedia } from './playback-media';
import { loadModelPlayer, loadSlideShow } from './presentation-imports';
import type { PptxModelSession } from './playback-model';
import type { AnimateModel, ModelMorph } from './playback-types';

export interface PptxPresentationState {
  active: boolean;
  slideNumber: number;
  total: number;
}

export interface PptxPresentationLabels {
  exit?: string;
  hint?: string;
  next?: string;
  previous?: string;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const interactive = 'video, audio, [data-pptx-video-poster], [data-pptx-slide-link], button, a, input, textarea, select, [contenteditable="true"], [contenteditable=""]';

/**
 * Full-screen slideshow for a rendered PPTX deck.
 *
 * The slides stay where the viewer put them: the whole scale box is moved into an overlay and the
 * inactive slots are hidden with CSS, so the engine's scoped `.flyfish-pptx-content .slide` rules
 * keep applying and no node is cloned. A placeholder marks the original position so exiting puts
 * everything back exactly where it was.
 */
export class PptxPresentation {
  private readonly viewer: PptxViewer;
  private readonly labels: PptxPresentationLabels;
  private readonly fullscreen: boolean;
  private overlay: HTMLDivElement | null = null;
  private stage: HTMLDivElement | null = null;
  private counter: HTMLDivElement | null = null;
  private placeholder: Comment | null = null;
  private listeners: Array<{ target: EventTarget; type: string; listener: EventListener }> = [];
  private layoutFrame = 0;
  private layoutSize?: {
    slideWidth: number; slideHeight: number; viewWidth: number; viewHeight: number; fitted: boolean;
  };
  private ownsFullscreen = false;
  private current = 1;
  private activeContainer: HTMLElement | null = null;
  private player: PptxSlidePlayer | null = null;
  private nextPoster?: ReturnType<typeof PptxSlidePlayer.preparePoster>;
  private runtime?: typeof import('./playback');
  private clearTransition: (() => void) | null = null;
  private advanceTimer = 0;
  private sound: HTMLAudioElement | null = null;
  private showAudio?: PptxShowAudio;
  private waitingForModel = false;
  private models?: Promise<PptxModelSession>;

  private modelSession() {
    if (!this.models) {
      const session = loadModelPlayer();
      this.models = session;
      void session.catch(() => {
        if (this.models === session) this.models = undefined;
      });
    }
    return this.models;
  }

  private readonly animateModel: AnimateModel = async (element, action, clock) => {
    const data = this.viewer.getModelBuffer(element.getAttribute('data-pptx-model')!);
    if (!data || clock.playState === 'idle') return;
    const session = await this.modelSession();
    return session.animate(data, element, action, clock);
  };

  // Prime one embedded model while its poster is on screen. Browsing a
  // document, static posters and later interactive triggers incur no 3D cost.
  private prepareModel(container: HTMLElement, morphNext: boolean) {
    const animated = this.player?.firstModel;
    const model = animated ?? (morphNext && container.querySelector('[data-pptx-model]'));
    if (!model) return;
    const id = model.getAttribute('data-pptx-model');
    const data = id && this.viewer.getModelBuffer(id);
    if (!data || data.byteLength > 32 * 1024 * 1024) return;
    // Lazy slides mount on a later frame. Defer matching to that layout
    // without forcing a neighbouring slide to mount during navigation.
    const next = container.nextElementSibling;
    this.waitingForModel = !animated && !!next?.classList.contains('flyfish-pptx-slide-slot') && !next.firstElementChild;
    // A host can advance as soon as enter() resolves. Fit the first model
    // before Morph samples the two posters and allocates the GPU surface.
    if (morphNext && !this.layoutSize) this.layout();
    void this.modelSession().then(session => {
      if (this.active && this.activeContainer === container && container.contains(model)) {
        // Unrelated text and shape cues can share a slide with a model.
        // Only an inline model needs its own rendering context.
        if (animated) return session.prepare(data);
        return session.prepare(data, () => {
          const next = container.nextElementSibling;
          if (!this.active || this.activeContainer !== container || this.waitingForModel ||
              !next || !this.runtime?.matchedModel(model, container, next) || this.runtime.reducesMotion(container)) return;
          return { source: model, stage: this.viewer.content };
        });
      }
    }).catch(() => { /* A failed warm-up leaves the authored image in place. */ });
  }

  private readonly morphModel: ModelMorph = async (pair, clock, duration, active) => {
    const data = this.viewer.getModelBuffer(pair.id);
    if (!data || !active()) return;
    const session = await this.modelSession();
    if (active()) return session.morph(data, pair, clock, duration, active);
  };

  private stopSound() {
    if (!this.sound) return;
    this.sound.pause();
    this.sound.removeAttribute('src');
    this.sound.load();
    this.sound = null;
  }

  constructor(viewer: PptxViewer, labels: PptxPresentationLabels = {}, fullscreen = true) {
    this.viewer = viewer;
    this.labels = labels;
    this.fullscreen = fullscreen;
  }

  get active() {
    return Boolean(this.overlay);
  }

  get slideNumber() {
    return this.current;
  }

  /** Read the bound click sequence, not the unfiltered timing XML. */
  get stepIndex() { return this.player?.stepIndex ?? 0; }
  get stepCount() { return this.player?.stepCount ?? 0; }

  get state(): PptxPresentationState {
    return { active: this.active, slideNumber: this.current, total: this.viewer.slideCount };
  }

  /** Reuse the slideshow timeline without taking document focus or owning the viewport. */
  async embed(slideNumber: number, interactiveContent: boolean) {
    if (this.active || !this.viewer.slideCount) return;
    const stage = this.viewer.target.ownerDocument.createElement('div');
    stage.className = 'flyfish-pptx-embedded';
    this.stage = this.overlay = stage;
    this.viewer.scaleBox.replaceWith(stage);
    stage.appendChild(this.viewer.scaleBox);
    this.viewer.content.classList.add('is-presenting');
    if (interactiveContent) {
      this.on(stage, 'click', event => {
        const target = event.target as Element;
        if (!event.defaultPrevented && !target.closest?.(interactive)) this.player?.trigger(target);
      });
      if (this.viewer.hasSlidePlayback) {
        const runtime = await loadSlideShow();
        if (this.overlay !== stage) return;
        this.runtime = runtime;
      }
    }
    this.goTo(slideNumber);
    if (this.overlay === stage) this.layout();
  }

  async enter(slideNumber = this.current) {
    if (this.active || this.viewer.slideCount === 0) {
      return;
    }

    const documentRef = this.viewer.target.ownerDocument || document;
    const overlay = documentRef.createElement('div');
    overlay.className = 'flyfish-pptx-presentation';
    overlay.tabIndex = -1;
    overlay.setAttribute('role', 'region');
    overlay.setAttribute('aria-label', this.labels.hint || 'Slideshow');

    const stage = documentRef.createElement('div');
    stage.className = 'flyfish-pptx-presentation-stage';

    const counter = documentRef.createElement('div');
    counter.className = 'flyfish-pptx-presentation-counter';

    const hint = documentRef.createElement('div');
    hint.className = 'flyfish-pptx-presentation-hint';
    hint.textContent = this.labels.hint || '';
    hint.hidden = !this.labels.hint;

    const exit = documentRef.createElement('button');
    exit.type = 'button';
    exit.className = 'flyfish-pptx-presentation-exit';
    exit.textContent = '✕';
    exit.setAttribute('aria-label', this.labels.exit || 'Exit slideshow');
    exit.addEventListener('click', event => {
      event.stopPropagation();
      this.exit();
    });

    overlay.append(stage, counter, hint, exit);
    this.overlay = overlay;
    this.stage = stage;
    this.counter = counter;

    // Keep the overlay inside whichever root holds the slide styles, or the engine's scoped CSS
    // would not reach the slides once they move.
    const styleRoot = this.viewer.presentationRoot;
    styleRoot.appendChild(overlay);

    // Park a comment where the scale box lived so exit() can restore the exact position.
    this.placeholder = documentRef.createComment('flyfish-pptx-presentation');
    this.viewer.saveScrollPosition();
    pausePptxMedia(this.viewer.content);
    this.viewer.scaleBox.replaceWith(this.placeholder);
    stage.appendChild(this.viewer.scaleBox);
    this.viewer.content.classList.add('is-presenting');

    this.attach(documentRef, overlay);
    // Ask for fullscreen in the user gesture. Loading the animation runtime
    // first would lose transient activation on browsers with a slow network.
    const loading = this.viewer.hasSlidePlayback && !this.runtime
      ? loadSlideShow().catch(() => undefined)
      : undefined;

    if (this.fullscreen) {
      try {
        await overlay.requestFullscreen?.();
      } catch {
        // A denied request still leaves a usable viewport-sized overlay.
      }
    }

    // A request from a retired show may finish after its replacement has
    // entered fullscreen. Only the owning overlay can update its state.
    const entered = this.isFullscreenElement(overlay);
    if (this.overlay !== overlay) {
      if (entered) void documentRef.exitFullscreen?.().catch(() => undefined);
      return;
    }
    this.ownsFullscreen = entered;

    if (loading) {
      const runtime = await loading;
      if (this.overlay !== overlay) return;
      this.runtime = runtime;
    }
    this.goTo(slideNumber);
    overlay.focus({ preventScroll: true });
    this.scheduleLayout();
    this.notify();
  }

  exit() {
    const overlay = this.overlay;
    if (!overlay) {
      return;
    }

    const documentRef = this.viewer.target.ownerDocument || document;
    // Capture before the overlay leaves the DOM: a detached node's getRootNode()
    // is the document, so the fullscreen check would fail after removal.
    const shouldExitFullscreen = this.ownsFullscreen && this.isFullscreenElement(overlay);
    this.detach();
    this.clearAdvanceTimer();
    this.clearTransition?.();
    this.stopSound();
    this.showAudio?.stop();
    this.showAudio = undefined;
    void this.models?.then(session => session.dispose(), () => {});
    this.models = undefined;
    this.waitingForModel = false;
    this.nextPoster = undefined;
    this.player?.destroy();
    this.player = null;
    pausePptxMedia(this.activeContainer);
    this.activeContainer?.classList.remove('is-active-slide');
    this.activeContainer = null;

    if (this.layoutFrame) {
      (documentRef.defaultView || window).cancelAnimationFrame(this.layoutFrame);
      this.layoutFrame = 0;
    }

    this.viewer.content.classList.remove('is-presenting');
    this.layoutSize = undefined;
    this.viewer.content.classList.remove('has-fitted-slots');
    this.viewer.content.style.removeProperty('--pptx-slide-scale');
    this.viewer.content.style.removeProperty('--pptx-stage-height');

    if (this.placeholder?.parentNode) {
      this.placeholder.replaceWith(this.viewer.scaleBox);
    } else {
      this.viewer.target.appendChild(this.viewer.scaleBox);
    }
    this.placeholder = null;

    overlay.remove();
    this.overlay = null;
    this.stage = null;
    this.counter = null;

    if (shouldExitFullscreen) {
      void documentRef.exitFullscreen?.().catch(() => undefined);
    }
    this.ownsFullscreen = false;

    this.viewer.restoreScrollPosition();
    this.notify();
  }

  async toggle(slideNumber?: number) {
    if (this.active) {
      this.exit();
      return;
    }
    await this.enter(slideNumber);
  }

  goTo(slideNumber: number) {
    const total = this.viewer.slideCount;
    if (total === 0) {
      return;
    }

    const from = this.current;
    this.current = clamp(Math.round(slideNumber) || 1, 1, total);
    this.clearAdvanceTimer();
    this.clearTransition?.();
    this.waitingForModel = false;
    const previous = this.activeContainer;
    const lastPlayer = this.player;
    lastPlayer?.finish();
    this.player = null;
    if (lastPlayer && this.runtime && this.overlay) this.showAudio ??= new this.runtime.PptxShowAudio(this.overlay);
    this.showAudio?.advance(from, this.current, lastPlayer);
    pausePptxMedia(previous);
    const mounted = this.viewer.ensureSlideRendered(this.current);
    // The viewer preloads neighbours on the next frame. Only the selected
    // slide should block an input event, especially during fast navigation.

    const container = mounted?.parentElement ?? this.findSlideContainer();
    this.activeContainer = container;
    container?.classList.add('is-active-slide');
    const slide = this.findSlideElement(container);
    const playback = this.viewer.getSlidePlayback(this.current);
    const nextTransition = this.current < total ? this.viewer.getSlidePlayback(this.current + 1)?.transition : undefined;
    const motion = this.runtime && container && !this.runtime.reducesMotion(container);
    const morphNext = nextTransition?.effect === 'morph' && !nextTransition.throughBlack && nextTransition.duration > 0;
    if (motion && nextTransition) void this.runtime?.prepareTransition(nextTransition)?.catch(() => {});

    let transitionDuration = 0;
    let fade: Animation | undefined;
    const transition = playback?.transition;
    if (this.active && playback?.sound) {
      this.stopSound();
      if ('id' in playback.sound) {
        const url = this.viewer.getMediaUrl(playback.sound.id);
        if (url) {
          this.sound = this.viewer.target.ownerDocument.createElement('audio');
          this.sound.src = url;
          this.sound.loop = playback.sound.loop;
          void this.sound.play().catch(() => {});
        }
      }
    }
    const outgoing = previous !== container ? previous : null;
    // Keep the media layer attached between the two states. Dropping both
    // classes during a layout read tears down and recreates native controls.
    if (this.active && container && typeof container.animate === 'function' &&
        transition && transition.duration > 0 && this.runtime && motion) {
      outgoing?.classList.replace('is-active-slide', 'is-transition-outgoing');
      transitionDuration = transition.duration;
      const aria = outgoing?.getAttribute('aria-hidden');
      outgoing?.setAttribute('aria-hidden', 'true');
      const stop = this.runtime.animateSlideTransition(container, outgoing, transition, () => {
        this.clearTransition?.();
        // A non-adjacent jump can leave an outgoing slide outside the window.
        this.viewer.refreshLayout();
        if (outgoing && morphNext && !this.player?.firstModel && this.activeContainer === container) this.prepareModel(container, true);
      }, this.morphModel);
      if (transition.effect === 'fade' && !transition.throughBlack) fade = stop.clock;
      this.clearTransition = () => {
        stop();
        outgoing?.classList.remove('is-transition-outgoing');
        if (aria == null) outgoing?.removeAttribute('aria-hidden');
        else outgoing?.setAttribute('aria-hidden', aria);
        if (outgoing) lastPlayer?.destroy();
        this.clearTransition = null;
      };
      if (!outgoing) lastPlayer?.destroy();
    } else {
      outgoing?.classList.remove('is-active-slide');
      lastPlayer?.destroy();
    }
    if (this.active && slide && this.runtime && (playback?.initial || playback?.steps || playback?.triggers || playback?.modelClips)) {
      this.player = new this.runtime.PptxSlidePlayer(slide, playback, this.animateModel);
    }
    const initialDuration = this.player?.start(transitionDuration, this.nextPoster, fade) ?? 0;
    this.nextPoster = undefined;
    if (this.active && motion && container) {
      // A first-slide entrance has no previous model competing for the
      // surface. For a moving pair wait until the outgoing slide retires.
      if (!this.clearTransition || !outgoing || this.player?.firstModel) this.prepareModel(container, morphNext);
    }
    this.scheduleAutoAdvance(transitionDuration + initialDuration);

    if (this.counter) {
      this.counter.textContent = `${this.current} / ${total}`;
    }

    if (this.active) {
      this.scheduleLayout();
      this.notify();
    }
  }

  next() {
    const duration = this.player?.next();
    if (duration !== undefined) {
      this.scheduleAutoAdvance(duration);
      this.viewer.emitStepChange();
      return;
    }
    if (this.current < this.viewer.slideCount) {
      this.goTo(this.current + 1);
    }
  }

  previous() {
    if (this.player?.previous()) {
      this.clearAdvanceTimer();
      this.viewer.emitStepChange();
      return;
    }
    if (this.current > 1) {
      this.goTo(this.current - 1);
    }
  }

  /** Scale the active slide to fit the overlay, letterboxing whichever axis has slack. */
  layout() {
    const overlay = this.overlay;
    if (!overlay) {
      return;
    }

    const slide = this.findSlideElement(this.activeContainer);
    const size = this.viewer.slideDimensions;
    const slideWidth = slide?.offsetWidth || size?.width || 0;
    const slideHeight = slide?.offsetHeight || size?.height || 0;
    if (!slideWidth || !slideHeight) {
      return;
    }

    const viewWidth = overlay.clientWidth;
    const viewHeight = overlay.clientHeight;
    // Once the transition settles the viewer has usually mounted the
    // immediate neighbour. Keep the large data URL off the next key press.
    if (this.runtime && !this.nextPoster && !this.clearTransition && this.current < this.viewer.slideCount) {
      const next = this.viewer.getSlidePlayback(this.current + 1);
      const slot = this.activeContainer?.nextElementSibling;
      if (slot && next?.initial && next.transition?.duration && !this.runtime.reducesMotion(overlay)) {
        this.nextPoster = this.runtime.PptxSlidePlayer.preparePoster(slot, next.initial);
      }
    }
    const fitted = Boolean(this.activeContainer?.classList.contains('flyfish-pptx-slide-slot'));
    // Navigation and media readiness can both request layout in the same
    // frame. Avoid invalidating inherited scale and native video controls
    // across the whole deck when only the active slide changed.
    if (this.waitingForModel && this.activeContainer?.nextElementSibling?.firstElementChild) {
      this.waitingForModel = false;
      this.prepareModel(this.activeContainer, true);
    }
    const old = this.layoutSize;
    if (old && old.slideWidth === slideWidth && old.slideHeight === slideHeight &&
        old.viewWidth === viewWidth && old.viewHeight === viewHeight && old.fitted === fitted) return;
    this.layoutSize = { slideWidth, slideHeight, viewWidth, viewHeight, fitted };
    const scale = Math.min(viewWidth / slideWidth, viewHeight / slideHeight);
    const offsetX = Math.max(0, (viewWidth - slideWidth * scale) / 2);
    const offsetY = Math.max(0, (viewHeight - slideHeight * scale) / 2);

    const content = this.viewer.content;
    content.classList.toggle('has-fitted-slots', fitted);
    if (fitted) {
      // Composite each animated slot at its displayed size. Scaling the
      // ancestor of a full-resolution opacity layer is costly on mobile GPUs.
      content.style.setProperty('--pptx-slide-scale', String(scale));
      content.style.setProperty('--pptx-stage-height', (slideHeight * scale) + 'px');
    }
    content.style.width = (fitted ? slideWidth * scale : slideWidth) + 'px';
    content.style.transform = 'translate(' + offsetX + 'px, ' + offsetY + 'px)' + (fitted ? '' : ' scale(' + scale + ')');

    const scaleBox = this.viewer.scaleBox;
    scaleBox.style.width = '100%';
    scaleBox.style.height = '100%';
    scaleBox.style.minHeight = '';
  }

  destroy() {
    this.exit();
  }

  private clearAdvanceTimer() {
    if (this.advanceTimer) {
      this.viewer.target.ownerDocument.defaultView?.clearTimeout(this.advanceTimer);
      this.advanceTimer = 0;
    }
  }

  private scheduleAutoAdvance(after: number) {
    this.clearAdvanceTimer();
    const time = this.viewer.getSlidePlayback(this.current)?.advanceAfter;
    if (this.active && time !== undefined && !this.player?.hasNext && this.current < this.viewer.slideCount) {
      this.advanceTimer = this.viewer.target.ownerDocument.defaultView?.setTimeout(() => this.next(), time + after) ?? 0;
    }
  }

  private findSlideContainer() {
    const content = this.viewer.content;
    const direct = content.children.item(this.current - 1);
    if (direct?.classList.contains('slide')) return direct as HTMLElement;
    return content.querySelector<HTMLElement>(`:scope > .flyfish-pptx-slide-slot[data-slide-number="${this.current}"]`) ??
      content.querySelectorAll<HTMLElement>(':scope > .slide').item(this.current - 1);
  }

  private findSlideElement(container: HTMLElement | null) {
    return (container?.classList.contains('flyfish-pptx-slide-slot')
      ? container.firstElementChild as HTMLElement | null
      : container
    );
  }

  /**
   * Chromium reports the fullscreen element of a shadow root on the shadow root
   * itself while document.fullscreenElement stays on the host, so both have to
   * be checked before deciding who owns fullscreen.
   */
  private isFullscreenElement(overlay: HTMLElement) {
    const documentRef = this.viewer.target.ownerDocument || document;
    if (documentRef.fullscreenElement === overlay) {
      return true;
    }
    const root = overlay.getRootNode();
    if (root !== documentRef && 'fullscreenElement' in root) {
      return (root as ShadowRoot).fullscreenElement === overlay;
    }
    return false;
  }

  private scheduleLayout() {
    const view = this.viewer.target.ownerDocument.defaultView || window;
    if (this.layoutFrame) {
      view.cancelAnimationFrame(this.layoutFrame);
    }
    this.layoutFrame = view.requestAnimationFrame(() => {
      this.layoutFrame = 0;
      this.layout();
    });
  }

  private notify() {
    this.viewer.emitPresentationChange(this.state);
  }

  private on(target: EventTarget, type: string, listener: EventListener) {
    target.addEventListener(type, listener);
    this.listeners.push({ target, type, listener });
  }

  private attach(documentRef: Document, overlay: HTMLElement) {
    const view = documentRef.defaultView || window;

    this.on(documentRef, 'keydown', (event: Event) => this.handleKey(event as KeyboardEvent));
    this.on(overlay, 'click', (event: Event) => this.handleClick(event as MouseEvent));
    this.on(overlay, 'contextmenu', (event: Event) => {
      if ((event.target as Element | null)?.closest?.(interactive)) return;
      event.preventDefault();
      this.previous();
    });
    this.on(view, 'resize', () => this.scheduleLayout());
    this.on(documentRef, 'fullscreenchange', () => {
      // Leaving fullscreen with the browser's own Esc must close the slideshow too, otherwise the
      // overlay would stay up as a plain fixed layer.
      if (this.ownsFullscreen && !this.isFullscreenElement(overlay)) {
        this.ownsFullscreen = false;
        this.exit();
      }
    });
  }

  private detach() {
    for (const { target, type, listener } of this.listeners) {
      target.removeEventListener(type, listener);
    }
    this.listeners = [];
  }

  private handleClick(event: MouseEvent) {
    const overlay = this.overlay;
    if (!overlay || (event.target as Element | null)?.closest?.(interactive)) {
      return;
    }
    if (this.player?.trigger(event.target as Element)) return;
    // PowerPoint advances on click; the left edge is the only place that goes back.
    const bounds = overlay.getBoundingClientRect();
    const ratio = (event.clientX - bounds.left) / (bounds.width || 1);
    if (ratio < 0.2) {
      this.previous();
      return;
    }
    const playback = this.viewer.getSlidePlayback(this.current);
    // A slide that disables click advancing needs a usable path on touch
    // screens when its recorded page timer is disabled or absent.
    if (!this.player?.hasNext && playback?.advanceOnClick === false && playback.advanceAfter !== undefined) return;
    this.next();
  }

  private handleKey(event: KeyboardEvent) {
    if (!this.active || event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) {
      return;
    }

    const target = (event.composedPath()[0] || event.target) as Element | null;
    if (event.key !== 'Escape' && target?.closest?.(interactive)) {
      return;
    }

    // With two slideshows open, a key pressed inside the other overlay belongs
    // to that overlay; only the focused one advances.
    if (target && typeof target.closest === 'function') {
      const otherOverlay = target.closest('.flyfish-pptx-presentation');
      if (otherOverlay && otherOverlay !== this.overlay) {
        return;
      }
    }

    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
      case 'PageDown':
      case ' ':
      case 'Enter':
        event.preventDefault();
        this.next();
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
      case 'PageUp':
      case 'Backspace':
        event.preventDefault();
        this.previous();
        break;
      case 'Home':
        event.preventDefault();
        this.goTo(1);
        break;
      case 'End':
        event.preventDefault();
        this.goTo(this.viewer.slideCount);
        break;
      case 'Escape':
        event.preventDefault();
        this.exit();
        break;
      default:
        break;
    }
  }
}
