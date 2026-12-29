import type { PptxPresentationLabels, PptxPresentationState } from './presentation';
import type { PptxChartCollection } from './chart-types';
import type { PptxPlaybackOptions, PptxSlidePlayback } from './playback-types';

export type PptxFitMode = 'contain' | 'none';

export interface PptxZipLimits {
  maxFileBytes?: number;
}

export interface PptxListOptions {
  windowed?: boolean;
  initialSlides?: number;
  batchSize?: number;
  overscanViewport?: number;
}

export interface PptxWorkerFactoryOptions {
  workerFactory?: () => Worker;
  workerUrl?: string | URL;
  workerType?: WorkerType;
}

export interface NativePptxEngineOptions {
  slidesScale?: string;
  slideMode?: boolean;
  slideType?: string;
  revealjsPath?: string;
  keyBoardShortCut?: boolean;
  mediaProcess?: boolean;
  jsZipV2?: boolean;
  themeProcess?: boolean | 'colorsAndImageOnly';
  incSlide?: {
    width: number;
    height: number;
  };
  slideModeConfig?: Record<string, unknown>;
  revealjsConfig?: Record<string, unknown>;
}

export interface PptxSlideSize {
  width?: number;
  height?: number;
  [key: string]: unknown;
}

export interface PptxSlideSummary {
  /** One-based position in presentation order. */
  slideNumber: number;
  title: string;
  summary: string;
}

export interface PptxDocumentOptions extends PptxWorkerFactoryOptions {
  zipLimits?: PptxZipLimits;
  signal?: AbortSignal;
}

export type PptxDiagnosticErrorCode =
  | 'PPTX_FILE_EMPTY'
  | 'PPTX_FILE_TOO_LARGE'
  | 'PPTX_INVALID_ZIP'
  | 'PPTX_MISSING_CONTENT_TYPES'
  | 'PPTX_MISSING_PRESENTATION'
  | 'PPTX_NO_SLIDES'
  | 'PPTX_MISSING_SLIDE'
  | 'PPTX_SLIDE_RENDER_FAILED'
  | 'PPTX_NO_RENDERABLE_SLIDES'
  | 'PPTX_WORKER_FAILED'
  | 'PPTX_PARSE_FAILED'
  | (string & {});

export interface PptxDiagnosticError {
  name: 'PptxDiagnosticError';
  code: PptxDiagnosticErrorCode;
  stage?: string;
  message: string;
  detail?: string;
  hint?: string;
}

/** The next/previous commands follow the selected pages and their playable click steps. */
export interface PptxStepState {
  /** One-based original slide number, including in a filtered deck. */
  readonly slideNumber: number;
  /** Consumed manual steps on this slide. Timed entrances and object triggers are separate. */
  readonly stepIndex: number;
  readonly stepCount: number;
  readonly canPrevStep: boolean;
  readonly canNextStep: boolean;
}

export interface PptxViewerOptions extends PptxDocumentOptions {
  /** The host owns the controls, keyboard and gestures in single mode. */
  mode?: 'list' | 'single';
  /** One-based source slide numbers, shown in presentation order. */
  slides?: readonly number[];
  initialSlide?: number;
  mediaProcess?: boolean;
  interactive?: boolean;
  externalLinkPolicy?: 'allow' | 'block';
  onSlideChange?: (slideNumber: number) => void;
  /** Called for the initial playable position and subsequent step or page changes. */
  onStepChange?: (state: PptxStepState) => void;
  /** Return false to handle navigation entirely in the host. */
  onInternalSlideLink?: (slideNumber: number) => boolean | void;
  styleRoot?: ShadowRoot;
  fitMode?: PptxFitMode;
  zoomPercent?: number;
  engineOptions?: Partial<NativePptxEngineOptions>;
  lazySlides?: boolean;
  /** Defer browser loading of embedded media until playback is requested. */
  lazyMedia?: boolean;
  playback?: PptxPlaybackOptions;
  listOptions?: PptxListOptions;
  onProgress?: (progress: number, message: unknown) => void;
  onThumbnail?: (base64Jpeg: string) => void;
  onSlideSize?: (size: PptxSlideSize) => void;
  onSlideRendered?: (slideIndex: number, element: Element | null) => void;
  onSlideError?: (slideIndex: number, error: unknown) => void;
  onRenderComplete?: () => void;
  onWarning?: (warning: unknown) => void;
  onError?: (error: unknown) => void;
  presentationLabels?: PptxPresentationLabels;
  presentationFullscreen?: boolean;
  onPresentationChange?: (state: PptxPresentationState) => void;
}

export interface PptxWorkerMessage {
  type: string;
  requestId?: number;
  data?: unknown;
  slide_num?: number;
  file_name?: string;
  /** Authored name or title for host-owned slide navigation. */
  pageTitle?: string;
  charts?: PptxChartCollection;
  playback?: PptxSlidePlayback;
}
