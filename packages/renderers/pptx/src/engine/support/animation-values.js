const array = value => value == null ? [] : Array.isArray(value) ? value : [value];
const filters = new Set(['fade', 'wipe', 'slide', 'stretch', 'blinds', 'barn', 'box', 'circle', 'diamond',
  'plus', 'checkerboard', 'randombar', 'strips', 'dissolve', 'wedge', 'wheel', 'pixelate', 'image', 'flash', 'random']);
const properties = new Set(['ppt_x', 'ppt_y', 'ppt_w', 'ppt_h', 'ppt_r', 'xskew', 'yskew',
  'xshear', 'yshear', 'scaleX', 'scaleY', 'style.rotation', 'style.opacity', 'style.fontSize']);

function setter(node, name, lookup) {
  const to = node['p:to'];
  const value = (to?.['p:strVal'] ?? to?.['p:boolVal'] ?? to?.['p:fltVal'])?.attrs?.val;
  if (name === 'ppt_x' || name === 'ppt_y' || name === 'ppt_w' || name === 'ppt_h') {
    // A finite setter (e.g. Zip) holds a geometry expression before motion starts.
    const scalar = frameValue(value);
    if (scalar === undefined || scalar === '#' + name) return;
    return { kind: 'numeric', property: name, values: [{ offset: 0, value: scalar }, { offset: 1, value: scalar }] };
  }
  if (name === 'style.rotation') {
    const angle = readNumber(value, 36000);
    if (angle !== undefined) return { kind: 'rotate', from: angle, to: angle };
  }
  if (to?.['p:clrVal']) {
    const property = colorProperty(name);
    const rgb = color(to['p:clrVal'], lookup);
    if (property && rgb) return { kind: 'color', property, from: rgb, to: rgb };
  }
  if (name === 'style.opacity') {
    const alpha = readNumber(value, 1);
    if (alpha !== undefined && alpha >= 0) return { kind: 'paint', property: 'opacity', value: alpha };
  }
  if (name === 'fill.type' && value === 'solid') return { kind: 'paint', property: 'fillType', value };
  if (['fill.on','stroke.on'].includes(name) && ['0','1','true','false'].includes(value)) {
    return { kind: 'paint', property: name === 'fill.on' ? 'fillOpacity' : 'strokeOpacity', value: +(value === 'true' || value === '1') };
  }
  if (name === 'style.fontWeight' && ['bold', 'normal'].includes(value)) {
    return { kind: 'textStyle', property: 'fontWeight', value };
  }
  if (name === 'style.fontStyle' && ['italic', 'normal'].includes(value)) {
    return { kind: 'textStyle', property: 'fontStyle', value };
  }
  // One quoted family only. Do not let a file supply a CSS variable, a list
  // of families or keywords that reset the parent style.
  if (name === 'style.fontFamily' && typeof value === 'string' && value.length <= 128 &&
      /^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._-]*$/u.test(value)) {
    return { kind: 'textStyle', property: 'fontFamily', value: '"' + value.trimEnd() + '"' };
  }
  if (name === 'style.textDecorationUnderline' || name === 'style.textDecorationLineThrough') {
    const decoration = name === 'style.textDecorationUnderline' ? 'underline' : 'line-through';
    if (['1', 'true', decoration].includes(value)) return { kind: 'textStyle', property: 'textDecorationLine', value: decoration };
    if (['0', 'false', 'none'].includes(value)) return { kind: 'textStyle', property: 'textDecorationLine', value: 'none' };
  }
}

export function filterAction(attrs) {
  if (!attrs.transition && attrs.filter === 'image') {
    const opacity = /^opacity:\s*(0(?:\.\d+)?|1(?:\.0+)?)\s*$/i.exec(attrs.prLst || '');
    if (opacity) return { kind: 'paint', property: 'opacity', value: Number(opacity[1]) };
  }
  const match = /^([a-z]+)(?:\(([a-z0-9]{1,24})\))?$/i.exec(attrs.filter ?? '');
  const effect = match?.[1].toLowerCase();
  if (!filters.has(effect) || !['in', 'out'].includes(attrs.transition)) return;
  const value = { kind: attrs.transition === 'in' ? 'show' : 'hide', effect };
  const variant = match[2]?.toLowerCase();
  if (effect === 'wipe') {
    if (!['left', 'right', 'up', 'down'].includes(variant)) return;
    value.direction = variant;
  } else if (variant) value.variant = variant;
  return value;
}

function readNumber(raw, limit) {
  if (typeof raw !== 'string' || raw.length > 24 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return;
  const n = Number(raw);
  if (Number.isFinite(n) && Math.abs(n) <= limit) return n;
}

function point(node, limit) {
  const x = readNumber(node?.attrs?.x, limit), y = readNumber(node?.attrs?.y, limit);
  if (x !== undefined && y !== undefined) return [x / 100000, y / 100000];
}

function colorProperty(name) {
  if (typeof name !== 'string') return;
  switch (name.toLowerCase()) {
    case 'fillcolor': case 'fill.color': return 'fill';
    case 'strokecolor': case 'stroke.color': return 'stroke';
    case 'color': case 'style.color': return 'color';
  }
}

function color(value, lookup) {
  const source = value?.['a:srgbClr']?.attrs?.val;
  const scheme = value?.['a:schemeClr']?.attrs?.val;
  const rgb = source ?? (scheme && /^(?:accent[1-6]|dk[12]|lt[12]|tx[12]|bg[12]|hlink|folHlink)$/.test(scheme)
    ? lookup?.(scheme) : undefined);
  if (typeof rgb !== 'string' || !/^[a-f0-9]{6}$/i.test(rgb)) return;
  const node = source == null ? value['a:schemeClr'] : value['a:srgbClr'];
  const alpha = percentage(node?.['a:alpha']?.attrs?.val);
  if (!(alpha >= 0 && alpha < 1)) return '#' + rgb;
  const channels = [0, 2, 4].map(i => parseInt(rgb.slice(i, i + 2), 16));
  return 'rgba(' + channels.join(',') + ',' + alpha + ')';
}

function formulaValue(raw) {
  if (typeof raw !== 'string' || !raw.length || raw.length > 120) return;
  const normal = raw.replace(/#?\bppt_[xywhr]\b/g, token => '#' + token.replace('#',''));
  const remaining = normal.replace(/#ppt_[xywhr]\b|\b(?:abs|acos|asin|atan|ceil|cosh?|deg|exp|floor|ln|max|min|rad|rand|sinh?|sqrt|tanh?|pi|e)\b/g, '1');
  if (/^[\d.eE()+*/%^,$\s-]+$/.test(remaining)) return normal;
}

function frameValue(raw) {
  const number = readNumber(raw, 36000);
  if (number !== undefined) return number;
  // Functions belong to tav@fmla. Scalar values allow arithmetic and the
  // object's geometry, but no function calls or interpolation placeholders.
  const expression = formulaValue(raw);
  if (expression && !/[a-z]+\s*\(|\$|,/i.test(expression)) return expression;
}

function percentage(time) {
  if (typeof time !== 'string' || !/^(?:\d+\.?\d*|\.\d+)%?$/.test(time)) return NaN;
  return time.endsWith('%') ? Number(time.slice(0, -1)) / 100 : Number(time) / 100000;
}

function offsetOf(frame) {
  return percentage(frame.attrs?.tm);
}

function discreteTrack(node, property, lookup) {
  if (node.attrs?.calcmode !== 'discrete') return;
  const channel = node.attrs.valueType === 'clr' ? colorProperty(property) : undefined;
  const visibility = property === 'style.visibility';
  if (!channel && (node.attrs.valueType !== 'str' || (!visibility && property !== 'style.fontWeight'))) return;
  const allowed = visibility ? ['visible', 'hidden'] : ['bold', 'normal'];
  const frames = array(node['p:tavLst']?.['p:tav']);
  if (!frames.length || frames.length > 96) return;
  const values = [];
  for (const frame of frames) {
    const offset = offsetOf(frame);
    const val = frame['p:val'];
    const value = channel ? color(val?.['p:clrVal'], lookup) : val?.['p:strVal']?.attrs?.val;
    if (!value || (!channel && !allowed.includes(value)) || !(offset >= (values[values.length - 1]?.offset ?? 0) && offset <= 1)) return;
    values.push({ offset, value });
  }
  const last = values[values.length - 1];
  if (last.offset < 1) values.push({ ...last, offset: 1 });
  return { kind: 'discrete', property: channel ?? (visibility ? 'visibility' : 'fontWeight'), values };
}

function numericTrack(node, property) {
  const model = typeof property === 'string' && /^3d\.(object|view)\.(rotation|translation|scale)\.[xyz]$/.test(property);
  if ((!model && !properties.has(property)) || (node.attrs?.valueType && node.attrs.valueType !== 'num')) return;
  const frames = array(node['p:tavLst']?.['p:tav']);
  if (frames.length > (model ? 512 : 96)) return;
  const values = [];
  for (const frame of frames) {
    const offset = offsetOf(frame);
    const formula = formulaValue(frame.attrs?.fmla);
    if (frame.attrs?.fmla && !formula) return;
    const val = frame['p:val'];
    const value = frameValue((val?.['p:fltVal'] ?? val?.['p:strVal'] ?? val?.['p:intVal'])?.attrs?.val);
    if (!(offset >= 0 && offset <= 1) || offset < (values[values.length - 1]?.offset ?? 0) || value === undefined) return;
    values.push({ offset, value, ...(formula ? { formula } : {}) });
  }
  if (!values.length) {
    const base = model ? (property.includes('.scale.') ? 1 : 0) :
      property.startsWith('ppt_') ? '#' + property : property === 'style.rotation' ? 0 : 1;
    const start = frameValue(node.attrs?.from);
    if (model && node.attrs?.from != null && start === undefined) return;
    const from = start ?? base;
    const to = frameValue(node.attrs?.to);
    const by = frameValue(node.attrs?.by);
    if (to === undefined && by === undefined) return;
    const end = to ?? (typeof from === 'number' && typeof by === 'number' ? from + by : '(' + from + ')+(' + by + ')');
    values.push({ offset: 0, value: from }, { offset: 1, value: end });
  }
  // PowerPoint writes an identity companion axis on many fly-ins.
  if (values.every(frame => !frame.formula && frame.value === '#' + property)) return;
  if (values.length < 2) return;
  if (model && values.some(f => f.formula || !Number.isFinite(f.value))) return;
  return { kind: model ? 'model' : 'numeric', property, values, ...(node.attrs?.calcmode === 'discrete' ? { discrete: true } : {}) };
}

export function visualAction(name, node, property, lookup) {
  const attrs = node.attrs ?? {};
  switch (name) {
    case 'p:set': return setter(node, property, lookup);
    case 'p:animEffect': return filterAction(attrs);
    case 'p:anim': return attrs.valueType === 'str' || attrs.valueType === 'clr'
      ? discreteTrack(node, property, lookup) : numericTrack(node, property);
    case 'p:animRot': {
      const angle = key => readNumber(attrs[key], 2147483647);
      const from = angle('from') ?? 0, to = angle('to'), by = angle('by');
      if (to === undefined && by === undefined) return;
      return { kind: 'rotate', from: from / 60000, to: (to ?? from + by) / 60000 };
    }
    case 'p:animScale': {
      const from = point(node['p:from'], 10000000) ?? [1, 1];
      const to = point(node['p:to'], 10000000) ?? point(node['p:by'], 10000000);
      if (to) return { kind: 'scale', from, to };
      break;
    }
    case 'p:animMotion': {
      let path = attrs.path;
      if (!path) {
        const from = point(node['p:from'], 10000000) ?? [0, 0];
        const to = point(node['p:to'], 10000000), by = point(node['p:by'], 10000000);
        if (!to && !by) return;
        path = 'M ' + from.join(' ') + (to ? ' L ' : ' l ') + (to ?? by).join(' ');
      }
      if (path.length > 16384 || !/^\s*[Mm][0-9.\s,+\-MLCHVQZE]+$/i.test(path)) return;
      return { kind: 'motion', path, origin: attrs.origin === 'layout' ? 'layout' : 'parent' };
    }
    case 'p:animClr': {
      const to = color(node['p:to'], lookup);
      const from = color(node['p:from'], lookup);
      const channel = colorProperty(property);
      if (!channel) return;
      const data = { kind: 'color', property: channel, ...(from ? { from } : {}) };
      if (attrs.clrSpc === 'hsl') data.space = 'hsl';
      if (attrs.dir === 'ccw') data.counterClockwise = true;
      if (to) return { ...data, to };
      const by = node['p:by'];
      const hsl = by?.['p:hsl']?.attrs, rgb = by?.['p:rgb']?.attrs;
      if (!hsl && !rgb) return;
      const values = hsl ? [readNumber(hsl.h,21600000),readNumber(hsl.s,100000),readNumber(hsl.l,100000)]
        : [readNumber(rgb.r,100000),readNumber(rgb.g,100000),readNumber(rgb.b,100000)];
      if (values.every(v => v !== undefined)) return { ...data, by: hsl ?
        { hsl: [values[0]/60000,values[1]/100000,values[2]/100000] } :
        { rgb: values.map(v => v/100000) } };
      return;
    }
  }
}
