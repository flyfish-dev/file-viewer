export interface PptxPlaybackOptions {
  /** Play authored shape and media cues during the slideshow. Defaults to true. */
  animations?: boolean;
  /** Use supported transitions from the slides. Defaults to true. */
  transitions?: boolean;
  /** Follow authored timed slide advancement. Defaults to false. */
  autoAdvance?: boolean;
  /** Animation and transition speed, from 0.25 to 4. Leaves audio/video playback rates alone. */
  speed?: number;
}

export type GraphicPart =
  | { kind: 'diagram'; model: string }
  | { kind: 'chart'; grid?: boolean; series?: number; category?: number };

interface PlaybackAction {
  id: string;
  part?: GraphicPart;
  paragraphs?: [number, number];
  characters?: [number, number];
  animateBackground?: boolean;
  iterate?: { type: 'lt' | 'wd' | 'el'; delay: number; backwards: boolean };
  at: number;
  duration: number;
  repeat?: number;
  reverse?: boolean;
  accelerate?: number;
  decelerate?: number;
  hold?: boolean;
  timeFilter?: [number,number][];
}

export type PptxDirection = 'left' | 'right' | 'up' | 'down';

export type PptxFilter = 'fade' | 'wipe' | 'slide' | 'stretch' | 'blinds' | 'box' | 'barn' |
  'circle' | 'diamond' | 'plus' | 'checkerboard' | 'randombar' | 'strips' | 'dissolve' |
  'wedge' | 'wheel' | 'pixelate' | 'image' | 'flash' | 'random';
export type Axis = 'ppt_x' | 'ppt_y' | 'ppt_w' | 'ppt_h' | 'ppt_r' | 'scaleX' | 'scaleY' |
  'xskew' | 'yskew' | 'xshear' | 'yshear' | 'style.rotation' | 'style.opacity' | 'style.fontSize';
export type NumericFrame = { offset: number; value: number | string; formula?: string };
export type ModelTrack = {
  kind: 'model';
  property: `3d.${'object' | 'view'}.${'rotation' | 'translation' | 'scale'}.${'x' | 'y' | 'z'}` | '3d.clip';
  index?: number;
  values: { offset: number; value: number }[];
  discrete?: boolean;
};
export type AnimateModel = (element: Element, action: ModelTrack, clock: Animation) => Promise<void>;

export interface ModelPair {
  id: string;
  source: Element;
  target: Element;
  from: DOMRect;
  to: DOMRect;
  bounds: DOMRect;
  stage: HTMLElement;
}
export type ModelMorph = (
  pair: ModelPair,
  clock: Animation,
  duration: number,
  active: () => boolean
) => Promise<(() => void) | undefined>;

export type PptxPlaybackAction = PlaybackAction & (
  | ModelTrack
  | { kind: 'show' | 'hide'; effect?: PptxFilter; direction?: PptxDirection; variant?: string }
  | { kind: 'move'; x: number; y: number }
  | { kind: 'motion'; path: string; origin: 'parent' | 'layout' }
  | { kind: 'rotate'; from: number; to: number }
  | { kind: 'scale'; from: [number, number]; to: [number, number] }
  | { kind: 'color'; property: 'color' | 'fill' | 'stroke'; from?: string; to?: string;
      space?: 'hsl'; counterClockwise?: boolean; by?: {hsl:[number,number,number]}|{rgb:[number,number,number]} }
  | { kind: 'paint'; property: 'fillType' | 'fillOpacity' | 'strokeOpacity' | 'opacity'; value: 'solid' | number }
  | { kind: 'textStyle'; property: 'fontWeight' | 'fontStyle' | 'textDecorationLine' | 'fontFamily'; value: string }
  | { kind: 'discrete'; property: 'visibility' | 'fontWeight' | 'color' | 'fill' | 'stroke'; values: { offset: number; value: string }[] }
  | { kind: 'numeric'; property: Axis; values: NumericFrame[]; discrete?: boolean }
  | { kind: 'play' | 'pause' | 'stop' | 'togglePause'; from?: number; volume?: number; loop?: boolean;
      slides?: number; hideIcon?: boolean }
);

export interface PptxPlaybackStep {
  actions: PptxPlaybackAction[];
  duration: number;
}

export interface PptxSlideTransition {
  effect: 'fade' | 'cut' | 'push' | 'wipe' | 'cover' | 'pull' | 'blinds' | 'checker' | 'circle' |
    'comb' | 'diamond' | 'dissolve' | 'newsflash' | 'plus' | 'random' | 'randomBar' | 'split' |
    'strips' | 'wedge' | 'wheel' | 'zoom' | 'wheelReverse' | 'flash' | 'flip' | 'switch' |
    'vortex' | 'prism' | 'glitter' | 'ripple' | 'honeycomb' | 'doors' | 'window' | 'ferris' |
    'flythrough' | 'gallery' | 'conveyor' | 'pan' | 'reveal' | 'warp' | 'shred' | 'blinds3d' |
    'cube' | 'rotate' | 'orbit' | 'morph' | 'fracture' | 'curtains' | 'crush' | 'drape' |
    'origami' | 'airplane' | 'peelOff' | 'pageCurl' | 'fallOver' | 'wind' | 'prestige';
  variant?: string;
  orientation?: 'horizontal' | 'vertical';
  inward?: boolean;
  spokes?: number;
  morphBy?: 'byObject' | 'byWord' | 'byChar';
  doublePage?: boolean;
  pattern?: 'diamond' | 'hexagon' | 'strip' | 'rectangle';
  inverted?: boolean;
  content?: boolean;
  mirrorX?: boolean;
  mirrorY?: boolean;
  duration: number;
  direction?: PptxDirection;
  throughBlack?: boolean;
}

export interface PptxSlidePlayback {
  modelClips?: PptxPlaybackStep;
  sound?: { id: string; loop: boolean } | { stop: true };
  initial?: PptxPlaybackStep;
  steps?: PptxPlaybackStep[];
  triggers?: { id: string; steps: PptxPlaybackStep[] }[];
  transition?: PptxSlideTransition;
  advanceAfter?: number;
  advanceOnClick?: boolean;
}
