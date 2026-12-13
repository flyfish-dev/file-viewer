import type { Axis, PptxPlaybackAction } from './playback-types';

export interface SlideBox {
  width: number;
  height: number;
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize?: number;
  rotation?: number;
}

// The slide and the object share a scaled ancestor. Work in slide coordinates,
// without sampling the current transform halfway through another animation.
export function measureBox(slide: HTMLElement, element: Element): SlideBox {
  const shape = element as HTMLElement;
  const width = slide.offsetWidth || 1, height = slide.offsetHeight || 1;
  const w = parseFloat(shape.style.width) || shape.offsetWidth || 1;
  const h = parseFloat(shape.style.height) || shape.offsetHeight || 1;
  let x = (parseFloat(shape.style.left) || shape.offsetLeft || 0) + w / 2;
  let y = (parseFloat(shape.style.top) || shape.offsetTop || 0) + h / 2;
  // Iterated text is positioned relative to a paragraph, but #ppt_x/y are
  // slide fractions. Walk layout offsets, unaffected by live transforms.
  if (shape.parentElement?.hasAttribute('data-pptx-playback-text')) {
    for (let parent = shape.offsetParent as HTMLElement | null; parent && parent !== slide &&
        slide.contains(parent); parent = parent.offsetParent as HTMLElement | null) {
      x += parent.offsetLeft;
      y += parent.offsetTop;
    }
  }
  const rotation = /rotate\(([-.\d]+)deg\)/.exec(shape.style.transform)?.[1];
  return { width, height, x, y, w, h, rotation: Number(rotation) || 0 };
}

const unary: Record<string,(v:number)=>number> = {
  abs:Math.abs, acos:Math.acos, asin:Math.asin, atan:Math.atan, ceil:Math.ceil,
  cos:Math.cos, cosh:Math.cosh, deg:v=>v*180/Math.PI, exp:Math.exp, floor:Math.floor,
  ln:Math.log, rad:v=>v*Math.PI/180, rand:v=>v*Math.random(), sin:Math.sin,
  sinh:Math.sinh, sqrt:Math.sqrt, tan:Math.tan, tanh:Math.tanh,
};

export function geometryValue(input: string | number, box: SlideBox, progress?: number): number | undefined {
  if (typeof input === 'number') return Number.isFinite(input) ? input : undefined;
  if (input.length > 128) return;
  const source = input.replace(/\s/g, '').replace(/#?\bppt_[xywhr]\b/g, v=>'#'+v.replace('#',''));
  const variables: Record<string, number> = {
    '#ppt_x': box.x / box.width, '#ppt_y': box.y / box.height,
    '#ppt_w': box.w / box.width, '#ppt_h': box.h / box.height,
    '#ppt_r': box.rotation ?? 0,
  };
  let index = 0;
  function primary(): number {
    const token = source[index];
    if (token === '$' && progress !== undefined) { index++; return progress; }
    const fn = /^([a-z]+)\(/.exec(source.slice(index))?.[1];
    if (fn) {
      index += fn.length + 1;
      const argument = expression();
      if (fn==='min' || fn==='max') {
        if(source[index++]!==',') return NaN;
        const second=expression();
        return source[index++]===')' ? Math[fn](argument,second) : NaN;
      }
      if (source[index++] !== ')') return NaN;
      return Object.prototype.hasOwnProperty.call(unary,fn) ? unary[fn](argument) : NaN;
    }
    if (source.startsWith('pi', index)) { index+=2; return Math.PI; }
    if (token==='e') { index++; return Math.E; }
    if (token === '+' || token === '-') {
      index++;
      return (token === '-' ? -1 : 1) * primary();
    }
    if (token === '(') {
      index++;
      const value = expression();
      return source[index++] === ')' ? value : NaN;
    }
    const match = /^(?:#ppt_[xywhr]|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i.exec(source.slice(index));
    if (!match) return NaN;
    index += match[0].length;
    return variables[match[0]] ?? Number(match[0]);
  }
  function power():number {
    const v=primary();
    if(source[index]!=='^')return v;
    index++;
    return v ** power();
  }
  function product(): number {
    let value = power();
    while (source[index] === '*' || source[index] === '/' || source[index] === '%') {
      const op = source[index++], right = power();
      value = op === '*' ? value * right : op === '/' ? value / right : value % right;
    }
    return value;
  }
  function expression(): number {
    let value = product();
    while (source[index] === '+' || source[index] === '-') {
      const op = source[index++], right = product();
      value += op === '+' ? right : -right;
    }
    return value;
  }
  const result = expression();
  if (index === source.length && Number.isFinite(result) && Math.abs(result) <= 36000) return result;
}

function numericFrame(axis: Axis, value: number, box: SlideBox): Keyframe {
  const bounded = (n: number) => Math.min(100, Math.max(-100, n));
  switch (axis) {
    case 'ppt_x': return { translate: bounded(value - box.x / box.width) * box.width + 'px 0px', composite: 'add' };
    case 'ppt_y': return { translate: '0px ' + bounded(value - box.y / box.height) * box.height + 'px', composite: 'add' };
    case 'ppt_w': return { transform: 'scaleX(' + bounded(value * box.width / box.w) + ')', composite: 'add' };
    case 'ppt_h': return { transform: 'scaleY(' + bounded(value * box.height / box.h) + ')', composite: 'add' };
    case 'ppt_r': case 'style.rotation': return { rotate: value + 'deg' };
    case 'xskew': case 'yskew': return { transform: 'skew' + (axis === 'xskew' ? 'X' : 'Y') + '(' + value + 'deg)', composite: 'add' };
    case 'xshear': case 'yshear': return { transform: 'skew' + (axis === 'xshear' ? 'X' : 'Y') + '(' + Math.atan(value) + 'rad)', composite: 'add' };
    case 'scaleX': case 'scaleY': return { transform: axis + '(' + bounded(value) + ')', composite: 'add' };
    case 'style.opacity': return { opacity: Math.max(0, Math.min(1, value)) };
    case 'style.fontSize': return { fontSize: Math.max(0, Math.min(4096, (box.fontSize ?? 16) * value)) + 'px' };
  }
}

type Point = [number, number];
const tokenPattern = /[MLCQHVZE]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

// Normalize motion primitives to distance-paced translations. Author data never
// becomes a CSS path or executable expression. Bound both syntax and expansion.
export function motionFrames(path: string, box: SlideBox, layoutRelative: boolean): Keyframe[] {
  if (!(box.width > 0 && box.height > 0) || !path || path.length > 16384 ||
      path.replace(tokenPattern, '').replace(/[\s,]/g, '')) return [];
  const tokens = path.match(tokenPattern) ?? [];
  let i = 0, command = '', distance = 0;
  let current: Point = [0, 0], first = current;
  const points: { x: number; y: number; length: number }[] = [];
  function add(p: Point, jump = false) {
    // Path timing uses fractions of the slide. A square path spends a
    // quarter of its duration on each side even on a widescreen slide.
    if (!jump) distance += Math.hypot((p[0] - current[0]) / box.width, (p[1] - current[1]) / box.height);
    points.push({ x: p[0], y: p[1], length: distance });
    current = p;
  }
  while (i < tokens.length) {
    if (points.length > 768) return [];
    if (/^[a-z]$/i.test(tokens[i])) command = tokens[i++];
    const op = command.toUpperCase(), relative = command !== op;
    if (op === 'E') { if (i !== tokens.length) return []; break; }
    if (op === 'Z') { add(first); command = ''; continue; }
    if (!command || (!points.length && op !== 'M')) return [];
    const coordinate = (axis: 0 | 1) => {
      const value = Number(tokens[i++]);
      if (!Number.isFinite(value) || Math.abs(value) > 100) return NaN;
      const dimension = axis ? box.height : box.width;
      const origin = layoutRelative ? 0 : axis ? box.y : box.x;
      return value * dimension + (relative ? current[axis] : -origin);
    };
    const pair = (): Point => [coordinate(0), coordinate(1)];
    if (op === 'M') {
      first = pair();
      add(first, true);
      command = relative ? 'l' : 'L';
    } else if (op === 'L') add(pair());
    else if (op === 'H') add([coordinate(0), current[1]]);
    else if (op === 'V') add([current[0], coordinate(1)]);
    else if (op === 'C' || op === 'Q') {
      const start = current, a = pair(), b = pair(), c = op === 'C' ? pair() : b;
      // Linear interpolation error is bounded by max |B''| / (8 n²).
      // Spend the frame budget on curvature, not the length of a straight
      // line. Keep the midpoint for curves that double back on themselves.
      const bend = (p: Point, q: Point, r: Point) =>
        Math.hypot(p[0] - 2 * q[0] + r[0], p[1] - 2 * q[1] + r[1]);
      const curvature = op === 'Q' ? bend(start, a, b) / 3 : Math.max(bend(start, a, b), bend(a, b, c));
      if (!Number.isFinite(curvature)) return [];
      const segments = curvature < 1e-8 ? 1 : Math.min(48, 2 * Math.ceil(Math.sqrt(curvature) / 2));
      for (let j = 1; j <= segments; j++) {
        const t = j / segments, s = 1 - t;
        const sample = (axis: number) => op === 'Q'
          ? s * s * start[axis] + 2 * s * t * a[axis] + t * t * b[axis]
          : s ** 3 * start[axis] + 3 * s * s * t * a[axis] + 3 * s * t * t * b[axis] + t ** 3 * c[axis];
        add([sample(0), sample(1)]);
      }
    } else return [];
    if (!Number.isFinite(current[0]) || !Number.isFinite(current[1])) return [];
  }
  if (!distance || points.length > 768) return [];
  return points.map(({ x, y, length }) => ({
    translate: x.toFixed(3) + 'px ' + y.toFixed(3) + 'px', offset: length / distance,
  }));
}

export function geometryFrames(action: PptxPlaybackAction, box: SlideBox): Keyframe[] {
  switch (action.kind) {
    case 'motion': return motionFrames(action.path, box, action.origin === 'layout');
    case 'move': return [{ translate: action.x * box.width + 'px ' + action.y * box.height + 'px' }, { translate: '0px 0px' }];
    case 'scale': return [action.from, action.to].map(pair => ({ scale: pair.join(' ') }));
    case 'rotate': return [action.from, action.to].map(degrees => ({ rotate: degrees + 'deg' }));
    case 'numeric': {
      const frames: Keyframe[] = [];
      for (const [i, frame] of action.values.entries()) {
        const value = geometryValue(frame.value, box);
        if (value === undefined) return [];
        const next = action.values[i + 1];
        if (frame.formula && next) {
          const end = geometryValue(next.value, box);
          if (end === undefined || frames.length > 256) return [];
          const count = Math.min(48, Math.max(8, Math.ceil(action.duration * (next.offset - frame.offset) / 25)));
          for (let j = 0; j <= count; j++) {
            const p = j / count;
            const sample = geometryValue(frame.formula, box, value + (end - value) * p);
            if (sample === undefined) return [];
            frames.push({ ...numericFrame(action.property, sample, box), offset: frame.offset + (next.offset - frame.offset) * p });
          }
          continue;
        }
        if (action.values[i - 1]?.formula) continue;
        frames.push({ ...numericFrame(action.property, value, box), offset: frame.offset,
          ...(action.discrete ? { easing: 'steps(1, end)' } : {}) });
      }
      return frames;
    }
    default: return [];
  }
}
