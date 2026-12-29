import { renderPptxPostProcessing } from './chart';
import type { PptxPostProcessingHandle } from './chart';
import { resolvePptxEngineOptions } from './options';
import { PptxDocument, checkDocumentSize, renderDocumentSlides } from './document';
export { PptxDocument };
import { PptxPresentation } from './presentation';
import { pausePptxMedia } from './playback-media';
import type { PptxSlidePlayback } from './playback-types';
import type { PptxPresentationState } from './presentation';
import { hasInlinePicturePayload, preparePptxSlide, sanitizePptxCss, sanitizePptxMarkup } from './sanitize';
import { ensurePptxViewerStyles, pptxViewerCss } from './styles';
import type { PptxDiagnosticError, PptxSlideSize, PptxStepState, PptxViewerOptions, PptxWorkerMessage } from './types';
import { createPptxWorker } from './worker';
import { selectSlideWindow, type SlideWindowOptions } from './slide-window';

const clamp = (value: number, min: number, max: number) => {
  return Math.min(max, Math.max(min, value));
};

const toPercent = (value: number | undefined) => {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : 100;
  return clamp(numeric, 25, 300);
};

const stringifyErrorDetail = (error: unknown) => {
  if (error === undefined || error === null) {
    return '';
  }
  if (typeof error === 'string') {
    return error;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  try {
    const serialized = JSON.stringify(error);
    return serialized && serialized !== '{}' ? serialized : String(error);
  } catch {
    return String(error);
  }
};

const createPptxDiagnosticError = (
  code: PptxDiagnosticError['code'],
  stage: string,
  message: string,
  detailOrError?: unknown,
  hint?: string
): PptxDiagnosticError => ({
  name: 'PptxDiagnosticError',
  code,
  stage,
  message,
  detail: stringifyErrorDetail(detailOrError),
  hint,
});

const appendHtml = (container: HTMLElement, html: string) => {
  const fragment = sanitizePptxMarkup(container.ownerDocument, html);
  const nodes = Array.from(fragment.children);
  container.append(fragment);
  return nodes[0] || null;
};

const escapeHtml = (value: unknown) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const buildSlideErrorHtml = (slideNumber: number, error: unknown) => {
  const diagnostic = error && typeof error === 'object'
    ? error as Partial<PptxDiagnosticError>
    : null;
  const message = diagnostic?.message || stringifyErrorDetail(error) || 'This slide could not be rendered.';
  return `<section class="slide flyfish-pptx-slide-error" data-slide-index="${slideNumber}"><div class="flyfish-pptx-slide-error-card" role="status"><strong>Slide ${slideNumber}</strong><span>${escapeHtml(message)}</span></div></section>`;
};

const DEFAULT_INITIAL_SLIDES = 3;
const DEFAULT_BATCH_SIZE = 4;
const DEFAULT_OVERSCAN_VIEWPORTS = 1.5;
const DEFAULT_SLIDE_HEIGHT = 540;
const DEFAULT_SLIDE_GAP = 50;

type SlideViewport = {
  top: number;
  bottom: number;
  height: number;
};

type WindowedSlideRecord = {
  slideNumber: number;
  html: string;
  slot: HTMLDivElement;
  element: Element | null;
  estimatedHeight: number;
  notified: boolean;
  postProcessed: boolean;
  postProcessPromise: Promise<void> | null;
  postProcessVersion: number;
  chartHandle: PptxPostProcessingHandle | null;
};

type PptxMediaRecord = {
  buffer: ArrayBuffer | null;
  mimeType: string;
  objectUrl: string | null;
  revokeObjectUrl: (() => void) | null;
};

const toPositiveInteger = (
  value: number | undefined,
  fallback: number,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
) => {
  const numeric = typeof value === 'number' && Number.isFinite(value)
    ? Math.floor(value)
    : fallback;
  return clamp(numeric, min, max);
};

const toPositiveNumber = (
  value: number | undefined,
  fallback: number,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
) => {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return clamp(numeric, min, max);
};

let nextViewerInstance = 0;
let tintMaster: typeof import('./drawing-duotone').previewDuotone | undefined;

export class PptxViewer {
  private readonly instance = ++nextViewerInstance;
  static async open(
    buffer: ArrayBuffer | PptxDocument,
    target: HTMLElement,
    options: PptxViewerOptions = {}
  ) {
    const viewer = new PptxViewer(buffer, target, options);
    try {
      await viewer.open();
      if (options.mode === 'single') await viewer.ready;
    } catch (error) {
      viewer.destroy();
      throw error;
    }
    return viewer;
  }

  readonly target: HTMLElement;
  readonly content: HTMLDivElement;
  readonly scaleBox: HTMLDivElement;
  private readonly buffer: ArrayBuffer | PptxDocument;
  private readonly sourceNumbers: number[] = [];
  private currentNumber = 0;
  private lastStepState?: PptxStepState;
  private releaseRequest?: () => void;
  private resolveReady!: () => void;
  private rejectReady!: (error: unknown) => void;
  readonly ready = new Promise<void>((resolve, reject) => {
    this.resolveReady = resolve;
    this.rejectReady = reject;
  });
  private readonly options: PptxViewerOptions;
  private worker: Worker | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private resizeFrame = 0;
  private fitScale = 1;
  private userZoomPercent = 100;
  private currentZoomPercent = 100;
  private thumbnailElement: HTMLImageElement | null = null;
  private previewThumbnailDataUrl: string | null = null;
  private slideSize: PptxSlideSize | null = null;
  private slideRecords: WindowedSlideRecord[] = [];
  private readonly mountedSlides = new Set<WindowedSlideRecord>();
  private preparing?: {
    record: WindowedSlideRecord;
    steps: ReturnType<typeof preparePptxSlide>;
    cancel?: () => void;
    ready?: Element | null;
    resume?: () => void;
  };
  // Total slides received from the worker. The windowed path mirrors this in
  // slideRecords, but the default (non-windowed) path appends slides straight
  // into the content node without creating records, so the deck size has to be
  // counted independently of the virtualization bookkeeping.
  private totalSlides = 0;
  private savedScroll: { top: number; left: number } | null = null;
  private pendingScrollRestore: { top: number; left: number } | null = null;
  private slideWindowTarget: HTMLElement | Window | null = null;
  private slideWindowListeners: Array<{ target: EventTarget; type: string; listener: EventListener }> = [];
  private slideWindowFrame = 0;
  private charts: unknown = null;
  private readonly chartHandles = new Set<PptxPostProcessingHandle>();
  private readonly mediaRecords = new Map<string, PptxMediaRecord>();
  private readonly slidePlayback = new Map<number, PptxSlidePlayback>();
  private disposed = false;
  private completed = false;
  private presentation: PptxPresentation | null = null;
  private readonly handleSlideWindowChange = () => this.scheduleSlideWindowUpdate();

  private constructor(buffer: ArrayBuffer | PptxDocument, target: HTMLElement, options: PptxViewerOptions) {
    // Callback-only consumers do not have to observe the optional promise.
    void this.ready.catch(() => {});
    this.buffer = buffer;
    this.target = target;
    this.options = options;
    this.userZoomPercent = toPercent(options.zoomPercent);
    this.currentZoomPercent = this.userZoomPercent;

    const documentRef = target.ownerDocument || document;
    this.scaleBox = documentRef.createElement('div');
    this.scaleBox.className = 'flyfish-pptx-scale-box';
    this.content = documentRef.createElement('div');
    this.content.className = 'flyfish-pptx-content';
    this.content.dataset.flyfishPptxInstance = String(this.instance);
    this.content.dataset.renderState = 'loading';
    this.scaleBox.append(this.content);
  }

  get zoomPercent() {
    return Math.round(this.currentZoomPercent);
  }

  get thumbnailDataUrl() {
    return this.previewThumbnailDataUrl;
  }

  get slideCount() {
    return this.totalSlides;
  }

  /** One-based source page, also when a subset was requested. */
  get slideNumber() {
    return this.currentNumber || this.sourceNumbers[0] || 1;
  }

  get stepState(): PptxStepState {
    const show = !this.disposed && this.presentation?.active ? this.presentation : null;
    const position = show ? show.slideNumber - 1 : this.sourceNumbers.indexOf(this.slideNumber);
    const available = !this.disposed && position >= 0 && position < this.sourceNumbers.length;
    const stepIndex = show?.stepIndex ?? 0, stepCount = show?.stepCount ?? 0;
    return {
      slideNumber: this.sourceNumbers[position] ?? this.slideNumber, stepIndex, stepCount,
      canPrevStep: available && (stepIndex > 0 || position > 0),
      canNextStep: available && (stepIndex < stepCount || position + 1 < this.sourceNumbers.length),
    };
  }

  get canPrevStep() { return this.stepState.canPrevStep; }
  get canNextStep() { return this.stepState.canNextStep; }

  /** @internal A click step can change without changing the current page. */
  emitStepChange() {
    const notify = this.options.onStepChange;
    if (!notify || this.disposed || !this.completed) return;
    const state = this.stepState, previous = this.lastStepState;
    if (previous && previous.slideNumber === state.slideNumber && previous.stepIndex === state.stepIndex &&
        previous.stepCount === state.stepCount && previous.canPrevStep === state.canPrevStep &&
        previous.canNextStep === state.canNextStep) return;
    // Keep our comparison snapshot independent of host code and reentrant navigation.
    this.lastStepState = { ...state };
    notify(state);
  }

  private notifySlide(position: number) {
    const number = this.sourceNumbers[position - 1];
    if (!this.disposed && number && number !== this.currentNumber) {
      this.currentNumber = number;
      this.options.onSlideChange?.(number);
    }
    this.emitStepChange();
  }

  goToSlide(number: number): boolean {
    if (this.disposed || !Number.isSafeInteger(number)) return false;
    const position = this.sourceNumbers.indexOf(number) + 1;
    if (!position) return false;
    if (this.presentation?.active) {
      // Idempotent for two hosts mirroring one another's position.
      if (this.presentation.slideNumber !== position) this.presentation.goTo(position);
    } else {
      const element = this.ensureSlideRendered(position) ??
        this.content.querySelectorAll<HTMLElement>(':scope > .slide')[position - 1];
      if (!element) return false;
      const host = this.target;
      if (host.scrollHeight > host.clientHeight && /auto|scroll|overlay/.test(
        host.ownerDocument.defaultView?.getComputedStyle(host).overflowY ?? ''
      )) {
        host.scrollTop += element.getBoundingClientRect().top - host.getBoundingClientRect().top - host.clientTop;
      } else {
        element.scrollIntoView?.({ block: 'start', inline: 'nearest' });
      }
      this.notifySlide(position);
    }
    return true;
  }

  nextStep() {
    if (this.presentation?.active) this.presentation.next();
    else this.goToSlide(this.sourceNumbers[this.sourceNumbers.indexOf(this.slideNumber) + 1]);
  }

  prevStep() {
    if (this.presentation?.active) this.presentation.previous();
    else this.goToSlide(this.sourceNumbers[this.sourceNumbers.indexOf(this.slideNumber) - 1]);
  }

  private readonly handleLink = (event: Event) => {
    const target = event.target as Element | null;
    const link = target?.closest<HTMLElement>('a,[data-pptx-slide-link]');
    if (!link || !this.content.contains(link) || event.defaultPrevented) return;
    const page = Number(link.dataset.pptxSlideLink);
    if (!Number.isSafeInteger(page) || page < 1) return;
    if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    if (this.options.onInternalSlideLink?.(page) !== false) this.goToSlide(page);
  };

  private configureLinks(element: Element | null) {
    if (!element) return;
    if (this.options.externalLinkPolicy === 'block' || this.options.interactive === false) {
      element.querySelectorAll('a[href]').forEach(link => link.removeAttribute('href'));
    }
    // A shape and the label inside it may share one action. Tab to it once.
    element.querySelectorAll<HTMLElement>('[data-pptx-slide-link] [data-pptx-slide-link]').forEach(link => {
      if (link.parentElement?.closest<HTMLElement>('[data-pptx-slide-link]')?.dataset.pptxSlideLink === link.dataset.pptxSlideLink) {
        link.removeAttribute('tabindex');
        link.removeAttribute('role');
      }
    });
  }

  get slideDimensions() {
    const width = Number(this.slideSize?.width);
    const height = Number(this.slideSize?.height);
    return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
      ? { width, height }
      : null;
  }

  get presenting() {
    return Boolean(this.presentation?.active);
  }

  get presentationSlideNumber() {
    return this.presentation?.slideNumber ?? 1;
  }

  getSlidePlayback(slideNumber: number) {
    return this.slidePlayback.get(slideNumber);
  }

  get hasSlidePlayback() {
    if (this.options.playback?.animations === false && this.options.playback.transitions === false) return false;
    return this.slidePlayback.size > 0 || !this.completed;
  }

  private get styleRoot(): Document | ShadowRoot {
    if (this.options.styleRoot) {
      return this.options.styleRoot;
    }
    const documentRef = this.target.ownerDocument || document;
    const root = this.target.getRootNode();
    const ShadowRootCtor = documentRef.defaultView?.ShadowRoot;
    return ShadowRootCtor && root instanceof ShadowRootCtor
      ? root as ShadowRoot
      : documentRef;
  }

  /**
   * Where the slideshow overlay is mounted. It has to share a root with the injected slide styles,
   * or the engine's scoped CSS stops applying once the slides move into the overlay.
   */
  get presentationRoot(): ShadowRoot | HTMLElement {
    const documentRef = this.target.ownerDocument || document;
    const styleRoot = this.styleRoot;
    if (styleRoot !== documentRef) {
      return styleRoot as ShadowRoot;
    }
    return documentRef.body || documentRef.documentElement;
  }

  private slideIndex(number: number) {
    return this.slideRecords[number - 1]?.slideNumber === number
      ? number - 1
      : this.slideRecords.findIndex(record => record.slideNumber === number);
  }

  /** Synchronously mount the target of a direct slideshow jump. */
  ensureSlideRendered(slideNumber: number) {
    const record = this.slideRecords[this.slideIndex(slideNumber)];
    if (!record) return null;
    this.renderSlideRecord(record);
    return record.element;
  }

  refreshLayout() {
    this.scheduleResize();
    this.scheduleSlideWindowUpdate();
  }

  /**
   * Remember where the deck was scrolled before the slideshow moves the scale
   * box into the overlay. Moving it collapses the scroller and clamps scrollTop
   * to zero, so the position has to be captured up front and restored on exit.
   */
  saveScrollPosition() {
    const view = this.target.ownerDocument.defaultView || window;
    const HTMLElementCtor = view.HTMLElement;
    const scroller = this.slideWindowTarget || this.findSlideWindowTarget();
    if (scroller instanceof HTMLElementCtor) {
      this.savedScroll = { top: scroller.scrollTop, left: scroller.scrollLeft };
    } else {
      this.savedScroll = { top: view.scrollY, left: view.scrollX };
    }
  }

  restoreScrollPosition() {
    if (this.savedScroll) {
      this.pendingScrollRestore = this.savedScroll;
      this.savedScroll = null;
    }
    this.scheduleResize();
  }

  emitPresentationChange(state: PptxPresentationState) {
    this.scheduleSlideWindowUpdate();
    if (state.active) this.notifySlide(state.slideNumber);
    else this.emitStepChange();
    this.options.onPresentationChange?.(state);
  }

  async enterPresentation(slideNumber?: number) {
    if (this.disposed || this.totalSlides === 0 || this.options.interactive === false) {
      return;
    }
    if (this.options.mode === 'single') {
      if (slideNumber !== undefined) this.goToSlide(slideNumber);
      return;
    }
    this.presentation ||= new PptxPresentation(
      this,
      this.options.presentationLabels,
      this.options.presentationFullscreen
    );
    await this.presentation.enter(slideNumber);
  }

  exitPresentation() {
    if (this.options.mode !== 'single') this.presentation?.exit();
  }

  async togglePresentation(slideNumber?: number) {
    if (this.presenting) {
      this.exitPresentation();
      return;
    }
    await this.enterPresentation(slideNumber);
  }

  async open() {
    if (this.options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!(this.buffer instanceof PptxDocument)) checkDocumentSize(this.buffer, this.options);
    ensurePptxViewerStyles(this.target.ownerDocument || document, this.styleRoot);
    this.options.signal?.addEventListener('abort', this.abort, { once: true });
    if (this.options.interactive === false) {
      this.content.setAttribute('inert', '');
      this.content.classList.add('flyfish-pptx-static');
    } else {
      this.content.addEventListener('click', this.handleLink);
      this.content.addEventListener('keydown', this.handleLink);
    }
    if (this.options.mode === 'single') this.scaleBox.style.visibility = 'hidden';
    this.target.replaceChildren(this.scaleBox);
    this.attachResizeObserver();
    this.attachSlideWindowListeners();
    this.startWorker();
  }

  async setZoom(percent: number) {
    if (this.disposed) {
      return;
    }
    const desiredEffectivePercent = toPercent(percent);
    this.userZoomPercent = clamp(desiredEffectivePercent / Math.max(this.fitScale, 0.01), 25, 600);
    // The zoom provider reads the applied percentage as soon as this resolves.
    this.resize();
  }

  private readonly abort = () => this.destroy();

  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    this.options.signal?.removeEventListener('abort', this.abort);
    this.content.removeEventListener('click', this.handleLink);
    this.content.removeEventListener('keydown', this.handleLink);
    this.rejectReady(new DOMException('Viewer closed', 'AbortError'));
    this.releaseRequest?.();
    this.releaseRequest = undefined;
    this.cancelPreparedSlide();
    this.presentation?.destroy();
    this.presentation = null;
    this.previewThumbnailDataUrl = null;
    this.releaseCharts();
    pausePptxMedia(this.content);
    this.releaseMedia();
    this.slidePlayback.clear();
    this.worker?.terminate();
    this.worker = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.resizeFrame) {
      this.target.ownerDocument.defaultView?.cancelAnimationFrame(this.resizeFrame);
    }
    if (this.slideWindowFrame) {
      this.target.ownerDocument.defaultView?.cancelAnimationFrame(this.slideWindowFrame);
    }
    this.detachSlideWindowListeners();
    this.mountedSlides.clear();
    this.slideRecords = [];
    this.scaleBox.remove();
  }

  private startWorker() {
    this.cancelPreparedSlide();
    this.worker?.terminate();
    this.releaseCharts();
    this.releaseMedia();
    this.slidePlayback.clear();
    this.completed = false;
    this.charts = null;
    this.previewThumbnailDataUrl = null;
    this.slideSize = null;
    this.slideRecords = [];
    this.mountedSlides.clear();
    this.totalSlides = 0;
    this.content.replaceChildren();
    this.content.dataset.renderState = 'loading';
    try {
      if (this.buffer instanceof PptxDocument) {
        this.releaseRequest = renderDocumentSlides(this.buffer, this.renderOptions(), message => this.processMessage(message));
        return;
      }
      this.worker = createPptxWorker(this.options);
    } catch (error) {
      throw createPptxDiagnosticError(
        'PPTX_WORKER_FAILED',
        'start-worker',
        'PPTX Worker 启动失败。',
        error,
        '请检查 presentation.workerUrl、Worker 文件是否 200 返回、MIME/CSP/跨域策略是否允许加载。'
      );
    }
    this.worker.addEventListener('message', event => this.processMessage(event.data));
    this.worker.addEventListener('error', event => this.fail(createPptxDiagnosticError(
      'PPTX_WORKER_FAILED',
      'worker-runtime',
      'PPTX Worker 运行失败。',
      event.error || event.message,
      '请检查 Worker 脚本是否完整、浏览器控制台是否有 CSP/MIME/跨域或语法错误。'
    )));
    try {
      this.worker.postMessage({
        type: 'processPPTX',
        data: this.buffer,
        IE11: false,
        options: this.renderOptions(),
      });
    } catch (error) {
      throw createPptxDiagnosticError(
        'PPTX_WORKER_FAILED',
        'post-worker-message',
        'PPTX 数据发送到 Worker 失败。',
        error,
        '请确认浏览器支持 Worker 消息传递，并避免传入已被释放或不可克隆的数据。'
      );
    }
  }

  private renderOptions() {
    const engine = resolvePptxEngineOptions(this.options.engineOptions);
    return {
      ...engine,
      instance: this.instance,
      playback: this.options.playback,
      lazyMedia: this.options.lazyMedia,
      mediaProcess: this.options.interactive !== false && (this.options.mediaProcess ?? engine.mediaProcess),
      slides: this.options.slides,
      interactive: this.options.interactive,
      externalLinkPolicy: this.options.externalLinkPolicy,
    };
  }

  private processMessage(message: PptxWorkerMessage) {
    if (this.disposed || this.completed) {
      return;
    }

    switch (message.type) {
      case 'slide':
      case 'slide-error': {
        const slideNumber = Number(message.slide_num || 0);
        const failed = message.type === 'slide-error';
        const html = failed ? buildSlideErrorHtml(slideNumber, message.data) : String(message.data || '');
        this.clearThumbnail();
        this.totalSlides++;
        this.sourceNumbers.push(slideNumber || this.totalSlides);
        if (!failed && message.playback && this.options.interactive !== false) {
          this.slidePlayback.set(this.totalSlides, message.playback);
        }
        if (this.shouldWindowSlides()) {
          this.appendWindowedSlide(html, this.totalSlides, message.pageTitle);
        } else {
          const element = appendHtml(this.content, html);
          if (message.pageTitle) element?.setAttribute('data-page-title', message.pageTitle);
          this.configureLinks(element);
          if (!failed) this.hydrateMedia(element);
          this.scheduleResize();
          this.options.onSlideRendered?.(slideNumber, element);
        }
        if (failed) {
          this.options.onSlideError?.(slideNumber, message.data);
          this.options.onWarning?.(message.data);
        }
        break;
      }
      case 'media':
        this.storeMedia(message.data);
        break;
      case 'pptx-thumb':
        this.showThumbnail(String(message.data || ''));
        this.options.onThumbnail?.(String(message.data || ''));
        break;
      case 'slideSize':
        this.slideSize = (message.data || {}) as PptxSlideSize;
        this.syncWindowedPlaceholderHeights();
        this.options.onSlideSize?.((message.data || {}) as any);
        break;
      case 'globalCSS':
        this.appendGlobalCss(String(message.data || ''));
        break;
      case 'progress-update':
        this.options.onProgress?.(Number(message.data || 0), message);
        break;
      case 'ExecutionTime':
      case 'Done':
        void this.complete(message.charts).catch(error => this.fail(createPptxDiagnosticError(
          'PPTX_PARSE_FAILED',
          'post-process',
          'PPTX 渲染后处理失败。',
          error
        )));
        break;
      case 'WARN':
        this.options.onWarning?.(message.data);
        break;
      case 'ERROR':
        this.fail(message.data);
        break;
      default:
        break;
    }
  }

  private appendGlobalCss(css: string) {
    const sanitized = sanitizePptxCss(this.target.ownerDocument, css, this.instance);
    if (!sanitized) {
      return;
    }

    const style = this.target.ownerDocument.createElement('style');
    style.textContent = sanitized;
    this.content.append(style);
  }

  private showThumbnail(base64Jpeg: string) {
    if (!base64Jpeg) {
      return;
    }
    this.previewThumbnailDataUrl = `data:image/jpeg;base64,${base64Jpeg}`;
    if (this.content.children.length > 0) {
      return;
    }

    const image = this.target.ownerDocument.createElement('img');
    image.className = 'flyfish-pptx-thumbnail';
    image.alt = 'PPTX preview thumbnail';
    image.src = this.previewThumbnailDataUrl;
    this.thumbnailElement = image;
    this.scaleBox.insertBefore(image, this.content);
  }

  private clearThumbnail() {
    this.thumbnailElement?.remove();
    this.thumbnailElement = null;
  }

  private shouldWindowSlides() {
    return Boolean(this.options.mode === 'single' || this.options.lazySlides || this.options.listOptions?.windowed);
  }

  private getSlideWindowOptions(): SlideWindowOptions {
    const listOptions = this.options.listOptions || {};
    return {
      initialSlides: toPositiveInteger(listOptions.initialSlides, DEFAULT_INITIAL_SLIDES, 1, 20),
      batchSize: toPositiveInteger(listOptions.batchSize, DEFAULT_BATCH_SIZE, 1, 20),
      overscanViewport: toPositiveNumber(
        listOptions.overscanViewport,
        DEFAULT_OVERSCAN_VIEWPORTS,
        0.25,
        6,
      ),
    };
  }

  private getEstimatedSlideHeight() {
    const sizeHeight = Number(this.slideSize?.height);
    const measuredHeight = this.slideRecords[0]?.estimatedHeight;
    return Math.ceil(
      (Number.isFinite(sizeHeight) && sizeHeight > 0
        ? sizeHeight + DEFAULT_SLIDE_GAP
        : measuredHeight || DEFAULT_SLIDE_HEIGHT + DEFAULT_SLIDE_GAP)
    );
  }

  private appendWindowedSlide(html: string, slideNumber: number, pageTitle?: string) {
    const record = this.createWindowedSlideRecord(html, slideNumber || this.slideRecords.length + 1);
    // Keep the title on the stable shell even when the slide body is unmounted.
    if (pageTitle) record.slot.dataset.pageTitle = pageTitle;
    this.slideRecords.push(record);
    this.content.append(record.slot);

    if (this.options.mode === 'single'
      ? this.sourceNumbers[slideNumber - 1] === (this.options.initialSlide ?? this.sourceNumbers[0])
      : this.slideRecords.length <= this.getSlideWindowOptions().initialSlides) {
      this.renderSlideRecord(record);
    }

    this.scheduleResize();
    this.scheduleSlideWindowUpdate();
  }

  private createWindowedSlideRecord(html: string, slideNumber: number): WindowedSlideRecord {
    const slot = this.target.ownerDocument.createElement('div');
    const estimatedHeight = this.getEstimatedSlideHeight();
    slot.className = 'flyfish-pptx-slide-slot';
    slot.dataset.slideNumber = String(slideNumber);
    slot.style.minHeight = `${estimatedHeight}px`;

    return {
      slideNumber,
      html,
      slot,
      element: null,
      estimatedHeight,
      notified: false,
      postProcessed: false,
      postProcessPromise: null,
      postProcessVersion: 0,
      chartHandle: null,
    };
  }

  private getDesignerCanvases(record: WindowedSlideRecord) {
    return Array.from(record.slot.children).filter(element => (
      element.classList.contains('fv-print-mask-canvas')
    ));
  }

  private renderSlideRecord(record: WindowedSlideRecord) {
    if (this.mountedSlides.has(record) || this.disposed) {
      return;
    }
    let prepared: Element | null | undefined;

    if (this.preparing?.record === record) {
      const job = this.preparing;
      job.cancel?.();
      this.preparing = undefined;
      prepared = job.ready;
      if (prepared === undefined) {
        let next = job.steps.next();
        while (!next.done) next = job.steps.next();
        prepared = next.value;
      }
    }
    const designerCanvases = this.getDesignerCanvases(record);
    const view = record.slot.ownerDocument.defaultView;
    const tinted = view && view.innerWidth <= 640 && view.matchMedia?.('(pointer: coarse)').matches
      && view.CSS?.supports?.('-webkit-touch-callout', 'none')
      && view.CSS.supports('selector(:has(*))') && view.CSS.supports('mix-blend-mode', 'plus-lighter')
      && record.html.includes('svg_image_duotone_');
    // Fetch the optional compositor only for a matching master. Reuse it
    // synchronously on later mounts, before WebKit paints the SVG filter.
    const pending = tinted && !tintMaster ? import('./drawing-duotone') : undefined;
    record.slot.replaceChildren();
    if (prepared) record.slot.append(prepared);
    record.element = prepared ?? appendHtml(record.slot, record.html);
    const element = record.element;
    this.configureLinks(element);
    if (pending) {
      pending.then(({ previewDuotone }) => {
        tintMaster = previewDuotone;
        if (!this.disposed && element && record.element === element) previewDuotone(element);
      }).catch(() => { /* Fall back to the original SVG. */ });
    } else if (tinted && element) {
      tintMaster?.(element);
    }
    this.hydrateMedia(record.element);
    record.slot.append(...designerCanvases);
    this.mountedSlides.add(record);
    record.postProcessed = false;
    record.postProcessVersion += 1;
    this.updateMeasuredSlideHeight(record);

    if (!record.notified) {
      record.notified = true;
      this.options.onSlideRendered?.(this.sourceNumbers[record.slideNumber - 1], record.element);
    }

    if (this.completed) {
      void this.postProcessSlideRecord(record).finally(() => this.scheduleResize());
    }

    this.scheduleResize();
  }

  private unmountSlideRecord(record: WindowedSlideRecord) {
    if (!this.mountedSlides.has(record) || record.slot.classList.contains('is-transition-outgoing') ||
        this.getDesignerCanvases(record).length > 0) {
      return;
    }

    this.updateMeasuredSlideHeight(record);
    this.releaseChartHandle(record.chartHandle);
    record.chartHandle = null;
    record.postProcessVersion += 1;
    pausePptxMedia(record.slot);
    record.slot.replaceChildren();
    record.element = null;
    this.mountedSlides.delete(record);
    record.postProcessed = false;
    record.postProcessPromise = null;
  }

  private updateMeasuredSlideHeight(record: WindowedSlideRecord) {
    // Hidden presentation slots have no preview height. Avoid forcing layout
    // between each DOM write while mounting or recycling neighbouring slides.
    if (this.presenting) return;
    const HTMLElementCtor = this.target.ownerDocument.defaultView?.HTMLElement || HTMLElement;
    if (!(record.element instanceof HTMLElementCtor)) {
      return;
    }

    const view = this.target.ownerDocument.defaultView || window;
    const computed = view.getComputedStyle(record.element);
    const marginTop = parseFloat(computed.marginTop) || 0;
    const marginBottom = parseFloat(computed.marginBottom) || 0;
    const measuredHeight = Math.ceil(record.element.offsetHeight + marginTop + marginBottom);
    const nextHeight = Math.max(measuredHeight, record.estimatedHeight, 1);
    record.estimatedHeight = nextHeight;
    record.slot.style.minHeight = `${nextHeight}px`;
  }

  private syncWindowedPlaceholderHeights() {
    if (!this.shouldWindowSlides() || !this.slideRecords.length) {
      return;
    }

    const estimatedHeight = this.getEstimatedSlideHeight();
    for (const record of this.slideRecords) {
      if (!this.mountedSlides.has(record) && record.estimatedHeight < estimatedHeight) {
        record.estimatedHeight = estimatedHeight;
        record.slot.style.minHeight = `${estimatedHeight}px`;
      }
    }
    this.scheduleResize();
  }

  private scheduleSlideWindowUpdate() {
    if (!this.shouldWindowSlides() || this.disposed) {
      return;
    }

    const view = this.target.ownerDocument.defaultView || window;
    if (this.slideWindowFrame) {
      view.cancelAnimationFrame(this.slideWindowFrame);
    }
    this.slideWindowFrame = view.requestAnimationFrame(() => this.updateSlideWindow());
  }

  private cancelPreparedSlide() {
    this.preparing?.cancel?.();
    this.preparing?.steps.return(null);
    this.preparing = undefined;
  }

  private hasOutgoingSlide() {
    for (const { slot } of this.mountedSlides) {
      if (slot.classList.contains('is-transition-outgoing')) return true;
    }
    return false;
  }

  private prepareNeighbor(record: WindowedSlideRecord, fading: boolean) {
    if (this.mountedSlides.has(record)) return;
    if (this.preparing?.record === record) {
      if (!fading && this.preparing.resume) {
        const resume = this.preparing.resume;
        this.preparing.resume = undefined;
        resume();
      }
      return;
    }
    // A small adjacent slide is cheap to mount immediately and is available
    // synchronously to slideshow controls and existing host integrations.
    if (record.html.length <= 16384) {
      this.renderSlideRecord(record);
      return;
    }
    this.cancelPreparedSlide();
    const view = this.target.ownerDocument.defaultView || window;
    const job: NonNullable<typeof this.preparing> = {
      record, steps: preparePptxSlide(this.target.ownerDocument, record.html),
    };
    this.preparing = job;
    const run = () => {
      if (this.preparing !== job) return;
      if (!this.presenting || this.disposed || Math.abs(this.presentationSlideNumber - record.slideNumber) > 1) {
        this.cancelPreparedSlide();
        return;
      }
      if (job.ready === undefined) {
        const start = view.performance.now();
        let next = job.steps.next();
        while (!next.done && view.performance.now() - start < 4) next = job.steps.next();
        if (!next.done) {
          schedule();
          return;
        }
        job.ready = next.value;
      }
      if (this.hasOutgoingSlide()) job.resume = schedule;
      else this.renderSlideRecord(record);
    };
    const schedule = () => {
      const frame = view.requestAnimationFrame(() => {
        const timer = view.setTimeout(run, 0);
        job.cancel = () => view.clearTimeout(timer);
      });
      job.cancel = () => view.cancelAnimationFrame(frame);
    };
    schedule();
  }

  private updateSlideWindow() {
    if (this.options.mode === 'single' && !this.presentation?.active) return;
    this.slideWindowFrame = 0;
    if (!this.shouldWindowSlides() || !this.slideRecords.length || this.disposed) {
      return;
    }

    // In presentation mode the invisible slots all measure at the origin.
    // Measuring that scroll window would continually remount the first batch.
    const active = this.presenting ? this.slideIndex(this.presentationSlideNumber) : -1;
    // Keep a single detached preparation. On a backstep the next slide is
    // already mounted (it's the outgoing one). Spend the same budget on
    // the previous neighbour instead of parsing it on the last video frame.
    let neighbor: WindowedSlideRecord | undefined;
    if (active >= 0) {
      const next = this.slideRecords[active + 1];
      const previous = this.slideRecords[active - 1];
      if (next && !this.mountedSlides.has(next)) neighbor = next;
      else if (previous && !this.mountedSlides.has(previous)) neighbor = previous;
    }
    if (this.preparing && this.preparing.record !== neighbor) {
      this.cancelPreparedSlide();
    }
    const indexes = active < 0
      ? selectSlideWindow(this.slideRecords.length, this.getSlideWindowOptions(), this.getSlideViewport(),
          index => this.slideRecords[index]!.slot.getBoundingClientRect())
      : new Set([active - 1, active, active + 1]);

    // A native opacity fade leaves time to prepare a large detached slide.
    // Do not mount it, hydrate media or run charts before the fade finishes.
    const transitioning = active >= 0 && this.hasOutgoingSlide();
    const fading = transitioning && this.getSlidePlayback(this.presentationSlideNumber)?.transition?.effect === 'fade';
    const keep = new Set<WindowedSlideRecord>();
    for (const index of indexes) {
      const record = this.slideRecords[index];
      if (!record) continue;
      keep.add(record);
      if (transitioning && index !== active && !(fading && record === neighbor && hasInlinePicturePayload(record.html))) continue;
      if (record === neighbor) this.prepareNeighbor(record, fading);
      else this.renderSlideRecord(record);
    }

    const previousSize = this.mountedSlides.size;
    for (const record of this.mountedSlides) {
      if (!keep.has(record)) this.unmountSlideRecord(record);
    }
    if (this.mountedSlides.size !== previousSize) this.scheduleResize();
  }

  private getSlideViewport(): SlideViewport {
    const view = this.target.ownerDocument.defaultView || window;
    const HTMLElementCtor = view.HTMLElement;

    if (this.slideWindowTarget instanceof HTMLElementCtor) {
      const rect = this.slideWindowTarget.getBoundingClientRect();
      const height = Math.max(1, rect.height || this.slideWindowTarget.clientHeight || view.innerHeight || 1);
      return {
        top: rect.top,
        bottom: rect.top + height,
        height,
      };
    }

    const height = Math.max(
      1,
      view.innerHeight || this.target.ownerDocument.documentElement.clientHeight || DEFAULT_SLIDE_HEIGHT,
    );
    return {
      top: 0,
      bottom: height,
      height,
    };
  }

  private attachSlideWindowListeners() {
    if (!this.shouldWindowSlides() || this.options.mode === 'single') {
      return;
    }

    this.detachSlideWindowListeners();
    const view = this.target.ownerDocument.defaultView || window;
    this.slideWindowTarget = this.findSlideWindowTarget();
    this.addSlideWindowListener(view, 'scroll');
    this.addSlideWindowListener(view, 'resize');

    if (this.slideWindowTarget && this.slideWindowTarget !== view) {
      this.addSlideWindowListener(this.slideWindowTarget, 'scroll');
    }
  }

  private addSlideWindowListener(target: EventTarget, type: string) {
    target.addEventListener(type, this.handleSlideWindowChange, { passive: true });
    this.slideWindowListeners.push({ target, type, listener: this.handleSlideWindowChange });
  }

  private detachSlideWindowListeners() {
    for (const { target, type, listener } of this.slideWindowListeners) {
      target.removeEventListener(type, listener);
    }
    this.slideWindowListeners = [];
    this.slideWindowTarget = null;
  }

  private findSlideWindowTarget(): HTMLElement | Window {
    const view = this.target.ownerDocument.defaultView || window;
    let element = this.target.parentElement;

    while (element && element !== this.target.ownerDocument.body && element !== this.target.ownerDocument.documentElement) {
      const style = view.getComputedStyle(element);
      if (/(auto|scroll|overlay)/.test(`${style.overflowY} ${style.overflow}`)) {
        return element;
      }
      element = element.parentElement;
    }

    return view;
  }

  private async postProcessRenderedContent(charts: unknown) {
    if (!this.shouldWindowSlides()) {
      const handle = await renderPptxPostProcessing(charts, this.content);
      this.trackChartHandle(handle);
      return;
    }

    await Promise.all(Array.from(this.mountedSlides, record => this.postProcessSlideRecord(record)));
  }

  private async postProcessSlideRecord(record: WindowedSlideRecord) {
    if (!this.mountedSlides.has(record) || record.postProcessed || this.disposed) {
      return;
    }
    if (!record.postProcessPromise) {
      const version = record.postProcessVersion;
      const postProcessPromise = (async () => {
        const handle = await renderPptxPostProcessing(this.charts, record.slot);
        if (this.disposed || !this.mountedSlides.has(record) || record.postProcessVersion !== version) {
          handle?.destroy();
          return;
        }
        this.releaseChartHandle(record.chartHandle);
        record.chartHandle = handle;
        this.trackChartHandle(handle);
        record.postProcessed = true;
        this.updateMeasuredSlideHeight(record);
      })().finally(() => {
        if (record.postProcessPromise === postProcessPromise) {
          record.postProcessPromise = null;
        }
      });
      record.postProcessPromise = postProcessPromise;
    }
    await record.postProcessPromise;
  }

  /** Materializes every lazy slide only for the duration of an export snapshot. */
  async cloneForExport() {
    if (!this.shouldWindowSlides()) {
      return this.snapshot();
    }

    const previouslyRendered = new Set(this.mountedSlides);
    try {
      this.slideRecords.forEach(record => this.renderSlideRecord(record));
      await Promise.all(this.slideRecords.map(record => this.postProcessSlideRecord(record)));
      return this.snapshot();
    } finally {
      this.slideRecords.forEach(record => {
        if (!previouslyRendered.has(record)) {
          this.unmountSlideRecord(record);
        }
      });
      this.scheduleSlideWindowUpdate();
      this.scheduleResize();
    }
  }

  private snapshot() {
    const clone = this.target.cloneNode(false) as HTMLElement;
    clone.classList.add('flyfish-pptx-export');
    const scaleBox = this.scaleBox.cloneNode(true) as HTMLElement;
    scaleBox.style.removeProperty('width');
    scaleBox.style.removeProperty('height');
    const content = scaleBox.firstElementChild as HTMLElement;
    content.style.removeProperty('transform');
    content.classList.remove('is-presenting');
    // A cloned canvas has no pixels. The authored SVG and model poster are
    // already in this snapshot, so discard only the live rendering layers.
    content.querySelectorAll('canvas[data-pptx-backdrop], canvas[data-pptx-model-scene], div[data-pptx-duotone]').forEach(element => element.remove());
    // Snapshots have no active layout observer to reveal a chart prepared
    // during this export. Never serialize a transient screen-only paint gate.
    content.querySelectorAll('[data-pptx-chart-arranging]').forEach(chart => chart.removeAttribute('data-pptx-chart-arranging'));
    content.querySelectorAll('[data-pptx-static-hidden]').forEach(element => element.remove());
    content.querySelectorAll('[data-pptx-playback-text]').forEach(element => element.replaceWith(element.textContent ?? ''));
    content.querySelectorAll('[data-pptx-playback-hidden], .is-transition-outgoing').forEach(element => {
      element.removeAttribute('data-pptx-playback-hidden');
      element.removeAttribute('aria-hidden');
      element.classList.remove('is-transition-outgoing');
    });
    // The viewer can install its stylesheet in a ShadowRoot outside the slide
    // tree. The standalone snapshot needs the renderer-owned rules explicitly.
    const style = clone.ownerDocument.createElement('style');
    style.textContent = pptxViewerCss;
    clone.append(style, scaleBox);
    return clone;
  }

  private async complete(charts: unknown) {
    if (this.disposed || this.completed) {
      return;
    }

    this.completed = true;
    this.charts = charts;
    this.content.dataset.renderState = 'ready';
    this.worker?.terminate();
    this.worker = null;
    this.releaseRequest = undefined;
    if (this.options.mode === 'single') {
      const position = this.options.initialSlide === undefined ? 1 : this.sourceNumbers.indexOf(this.options.initialSlide) + 1;
      if (!position) throw new RangeError('initialSlide is outside the slide selection.');
      this.presentation = new PptxPresentation(this, {}, false);
      await this.presentation.embed(position, this.options.interactive !== false);
      if (this.disposed) return;
      this.scaleBox.style.visibility = '';
    } else if (this.options.initialSlide !== undefined) {
      this.goToSlide(this.options.initialSlide);
    }
    this.scheduleSlideWindowUpdate();
    this.scheduleResize();
    await this.postProcessRenderedContent(charts);
    if (this.disposed) {
      return;
    }
    this.scheduleResize();
    this.resolveReady();
    this.emitStepChange();
    this.options.onRenderComplete?.();
  }

  private fail(error: unknown) {
    if (this.disposed) {
      return;
    }

    this.completed = true;
    this.rejectReady(error);
    this.releaseRequest?.();
    this.releaseRequest = undefined;
    this.worker?.terminate();
    this.worker = null;
    this.releaseCharts();
    pausePptxMedia(this.content);
    this.releaseMedia();
    this.content.dataset.renderState = 'error';
    this.options.onError?.(error);
  }

  private trackChartHandle(handle: PptxPostProcessingHandle | null | undefined) {
    if (!handle) {
      return;
    }
    if (this.disposed) {
      handle.destroy();
      return;
    }
    this.chartHandles.add(handle);
  }

  private releaseChartHandle(handle: PptxPostProcessingHandle | null | undefined) {
    if (!handle) {
      return;
    }
    this.chartHandles.delete(handle);
    handle.destroy();
  }

  private releaseCharts() {
    for (const handle of this.chartHandles) {
      handle.destroy();
    }
    this.chartHandles.clear();
    for (const record of this.mountedSlides) {
      record.chartHandle = null;
    }
  }

  private storeMedia(data: unknown) {
    if (!data || typeof data !== 'object') {
      return;
    }

    const media = data as {
      id?: unknown;
      mimeType?: unknown;
      buffer?: unknown;
    };
    if (
      typeof media.id !== 'string' ||
      !media.id ||
      typeof media.mimeType !== 'string' ||
      !(media.buffer instanceof ArrayBuffer)
    ) {
      return;
    }

    if (this.mediaRecords.has(media.id)) return;
    this.mediaRecords.set(media.id, {
      buffer: media.buffer,
      mimeType: media.mimeType,
      objectUrl: null,
      revokeObjectUrl: null,
    });
    this.hydrateMedia(this.content);
  }

  private hydrateMedia(root: Element | null) {
    if (!root) {
      return;
    }

    const elements = Array.from(
      root.querySelectorAll<HTMLMediaElement>('[data-pptx-media-id]')
    );
    if (root.matches('[data-pptx-media-id]')) {
      elements.unshift(root as HTMLMediaElement);
    }

    for (const element of elements) {
      const mediaId = element.dataset.pptxMediaId;
      const url = mediaId && this.getMediaUrl(mediaId);
      if (url && element.src !== url) element.src = url;
    }
  }

  getModelBuffer(id: string) {
    const record = this.mediaRecords.get(id);
    return record?.mimeType === 'model/gltf-binary' ? record.buffer : null;
  }

  getMediaUrl(id: string) {
    const record = this.mediaRecords.get(id);
    if (!record || !/^(?:audio|video)\//.test(record.mimeType)) return;
    if (!record.objectUrl && record.buffer) {
      const view = this.target.ownerDocument.defaultView;
      const BlobCtor = view?.Blob || globalThis.Blob;
      const UrlApi = view?.URL || globalThis.URL;
      if (typeof BlobCtor !== 'function' || typeof UrlApi?.createObjectURL !== 'function') return;
      const objectUrl = UrlApi.createObjectURL(new BlobCtor([record.buffer], { type: record.mimeType }));
      record.objectUrl = objectUrl;
      record.buffer = null;
      record.revokeObjectUrl = () => UrlApi.revokeObjectURL(objectUrl);
    }

    return record.objectUrl;
  }

  private releaseMedia() {
    for (const record of this.mediaRecords.values()) {
      record.revokeObjectUrl?.();
    }
    this.mediaRecords.clear();
  }

  private attachResizeObserver() {
    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    this.resizeObserver = new ResizeObserver(() => {
      this.scheduleResize();
      this.scheduleSlideWindowUpdate();
    });
    this.resizeObserver.observe(this.target);
    if (this.target.parentElement) {
      this.resizeObserver.observe(this.target.parentElement);
    }
  }

  private scheduleResize() {
    const view = this.target.ownerDocument.defaultView || window;
    if (this.resizeFrame) {
      view.cancelAnimationFrame(this.resizeFrame);
    }
    this.resizeFrame = view.requestAnimationFrame(() => this.resize());
  }

  private resize() {
    // While presenting, the slideshow owns the transform of the same nodes.
    if (this.presentation?.active) {
      this.presentation.layout();
      return;
    }

    const sizeWidth = Number(this.slideSize?.width);
    let slideWidth = Number.isFinite(sizeWidth) && sizeWidth > 0 ? sizeWidth : 0;
    const HTMLElementCtor = this.target.ownerDocument.defaultView?.HTMLElement || HTMLElement;
    const measure = (element: Element | null) => {
      if (element instanceof HTMLElementCtor && this.isSlideElement(element)) {
        slideWidth = Math.max(slideWidth, element.offsetWidth);
      }
    };
    if (this.shouldWindowSlides()) {
      for (const record of this.mountedSlides) measure(record.element);
    } else {
      for (let i = 0; i < this.content.children.length; i++) measure(this.content.children.item(i));
    }
    if (!slideWidth) {
      return;
    }

    const viewportWidth = this.target.clientWidth || this.target.parentElement?.clientWidth || slideWidth;
    this.fitScale = this.options.fitMode === 'none'
      ? 1
      : Math.min(1, viewportWidth / slideWidth);
    const effectiveScale = clamp(this.fitScale * (this.userZoomPercent / 100), 0.25, 3);
    this.currentZoomPercent = effectiveScale * 100;

    this.content.style.width = `${slideWidth}px`;
    this.content.style.transform = `scale(${effectiveScale})`;
    this.scaleBox.style.width = `${Math.ceil(slideWidth * effectiveScale)}px`;
    this.scaleBox.style.height = `${Math.ceil(this.content.scrollHeight * effectiveScale)}px`;
    this.scaleBox.style.minHeight = '';

    // The scale box height is recomputed above; only now can the saved scroll
    // position be applied without the scroller clamping it back to zero.
    if (this.pendingScrollRestore) {
      const { top, left } = this.pendingScrollRestore;
      this.pendingScrollRestore = null;
      const view = this.target.ownerDocument.defaultView || window;
      const HTMLElementCtor = view.HTMLElement;
      const scroller = this.slideWindowTarget || this.findSlideWindowTarget();
      if (scroller instanceof HTMLElementCtor) {
        scroller.scrollTop = top;
        scroller.scrollLeft = left;
      } else {
        view.scrollTo(left, top);
      }
    }
  }

  private isSlideElement(element: HTMLElement) {
    return element.classList.contains('slide') || element.tagName === 'SECTION';
  }
}
