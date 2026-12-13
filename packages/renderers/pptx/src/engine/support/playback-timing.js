import { getMainTimeNode, hasShapeTimingAttrs, timingChildren, timingId } from './drawing-semantics.js';
import { visualAction } from './animation-values.js';

const asArray = value => value == null ? [] : Array.isArray(value) ? value : [value];
const MAX_TIME = 600_000;
const MAX_ACTIONS = 4096;

function milliseconds(value, max = MAX_TIME) {
  return typeof value === 'string' && /^\d{1,9}$/.test(value) ? Math.min(Number(value), max) : undefined;
}

const diagramId = value => /^\{[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\}$/i.test(value) ? value.toLowerCase() : undefined;

function graphicPart(node) {
  const children = timingChildren(node);
  if (children.length !== 1) return;
  const [[name, child]] = children;
  const { bldStep, id, seriesIdx, categoryIdx } = child.attrs ?? {};
  if (name === 'a:dgm') {
    const model = diagramId(id);
    if (model && (bldStep === 'sp' || bldStep === undefined)) return { kind: 'diagram', model };
    return;
  }
  if (name !== 'a:chart') return;
  if (bldStep === 'gridLegend') return { kind: 'chart', grid: true };
  if (bldStep === 'allPts') return { kind: 'chart' };
  const series = Number(timingId(seriesIdx)), category = Number(timingId(categoryIdx));
  if (bldStep === 'series' && series <= 0x7fffffff) return { kind: 'chart', series };
  if (bldStep === 'category' && category <= 0x7fffffff) return { kind: 'chart', category };
  if (['ptInSeries', 'ptInCategory'].includes(bldStep) && series <= 0x7fffffff && category <= 0x7fffffff) {
    return { kind: 'chart', series, category };
  }
}

// A SmartArt data point can own separate presentation shapes for text and
// geometry. Follow explicit presOf edges only, scoped to this graphic frame.
export function diagramPlaybackIds(data) {
  const sources = new Map();
  const edges = asArray(data?.['dgm:dataModel']?.['dgm:cxnLst']?.['dgm:cxn']);
  for (const { attrs } of edges.slice(0, 20000)) {
    if (attrs?.type !== 'presOf') continue;
    const from = diagramId(attrs.srcId), to = diagramId(attrs.destId);
    if (!from || !to) continue;
    const ids = sources.get(to) ?? new Set();
    if (ids.size < 32) ids.add(from);
    sources.set(to, ids);
  }
  return value => {
    const model = diagramId(value);
    return model ? [model, ...(sources.get(model) ?? [])].join(' ') : '';
  };
}

function targetFor(behavior) {
  const target = behavior?.['p:tgtEl']?.['p:spTgt'];
  const id = timingId(target?.attrs?.spid);
  if (id === undefined || !hasShapeTimingAttrs(target)) return;
  const children = timingChildren(target);
  if (!children.length) return { id };
  const [[name, text]] = children;
  if (children.length !== 1) return;
  if (name === 'p:graphicEl') {
    const part = graphicPart(text);
    if (part) return { id, part };
    return;
  }
  if (name !== 'p:txEl') return;
  const range = (text['p:pRg'] ?? text['p:charRg'])?.attrs;
  const start = timingId(range?.st), end = timingId(range?.end);
  if (timingChildren(text).length === 1 && start !== undefined && end !== undefined && +start <= +end) {
    return text['p:pRg'] ? { id, paragraphs: [+start, +end] } : { id, characters: [+start, +end] };
  }
}

// Two authored linear keyframes for "rise/fly in" can be expressed as a
// translation relative to the slide. Keep complex tracks for the slide player.
function relativeOffset(node, property) {
  const values = asArray(node['p:tavLst']?.['p:tav']);
  if (values[0]?.attrs?.fmla || node.attrs?.calcmode !== 'lin' || node.attrs?.valueType !== 'num' ||
      values.length !== 2 || !['0', '0%'].includes(values[0].attrs?.tm) ||
      !['100000', '100%'].includes(values[1].attrs?.tm)) return;
  const from = values[0]['p:val']?.['p:strVal']?.attrs?.val;
  const to = values[1]['p:val']?.['p:strVal']?.attrs?.val;
  if (to !== '#' + property || typeof from !== 'string' || !from.startsWith(to)) return;
  const offset = from.slice(to.length);
  if (!/^[+-](?:\d{1,2}(?:\.\d{1,8})?|\.\d{1,8})$/.test(offset)) return;
  const value = Number(offset);
  if (value !== 0 && Math.abs(value) <= 2) return value;
}

function parseAction(name, node, at, inheritedFill, lookup) {
  const behavior = node['p:cBhvr'];
  const target = targetFor(behavior);
  if (!target) return;
  const time = behavior['p:cTn'];
  const duration = milliseconds(time?.attrs?.dur) ?? 0;
  const property = asArray(behavior['p:attrNameLst']?.['p:attrName'])[0];
  const base = { ...target, at, duration };
  switch (name) {
    case 'p:set': {
      const value = node['p:to']?.['p:strVal']?.attrs?.val;
      if (property === 'style.visibility' && ['hold', 'freeze'].includes(time?.attrs?.fill ?? inheritedFill) &&
          ['visible', 'hidden'].includes(value)) {
        return { ...base, duration: 0, kind: value === 'visible' ? 'show' : 'hide' };
      }
      break;
    }
    case 'p:anim': {
      const offset = (property === 'ppt_x' || property === 'ppt_y') ? relativeOffset(node, property) : undefined;
      if (offset !== undefined && duration > 0) {
        return { ...base, kind: 'move', x: property === 'ppt_x' ? offset : 0, y: property === 'ppt_y' ? offset : 0 };
      }
      break;
    }
    case 'p:cmd': {
      if (target.part || target.paragraphs || target.characters || node.attrs?.type !== 'call') return;
      const command = node.attrs.cmd;
      const seek = /^playFrom\((\d{1,6}(?:\.\d{1,8})?)\)$/.exec(command || '');
      if (seek) return { ...base, duration: 0, kind: 'play', from: Number(seek[1]) };
      if (command === 'play' || command === 'resume') return { ...base, duration: 0, kind: 'play' };
      if (command === 'pause' || command === 'stop' || command === 'togglePause') {
        return { ...base, duration: 0, kind: command };
      }
      break;
    }
  }
  const visual = visualAction(name, node, property, lookup);
  if (!visual || (!duration && name !== 'p:set' && visual.kind !== 'paint')) return;
  // A finite colour flash restores the authored colour. The click group's
  // hold keeps the object visible, not the transient colour of each glyph.
  const flash = name === 'p:anim' && visual.kind === 'discrete' && node.attrs?.valueType === 'clr';
  const hold = ['hold', 'freeze'].includes(time?.attrs?.fill ?? (flash ? undefined : inheritedFill));
  if ((hold || time?.attrs?.dur === 'indefinite') && !visual.effect) base.hold = true;
  return { ...base, ...visual };
}

function starts(time) {
  return asArray(time?.['p:stCondLst']?.['p:cond']);
}

function relativeStart(time, parentStart, previousEnd, known, rootStart) {
  if (rootStart !== undefined) return rootStart;
  const conditions = starts(time);
  const after = ['afterGroup', 'afterEffect'].includes(time?.attrs?.nodeType);
  for (const condition of conditions) {
    const delay = milliseconds(condition.attrs?.delay);
    if (delay === undefined && condition.attrs?.delay !== undefined) continue;
    const event = condition.attrs?.evt;
    if (!event && !condition['p:tgtEl'] && !condition['p:tn'] && !condition['p:rtn']) {
      return (after ? previousEnd : parentStart) + (delay ?? 0);
    }
    if (event === 'onBegin' || event === 'onEnd') {
      const reference = known.get(condition['p:tn']?.attrs?.val);
      if (reference) return reference[event === 'onBegin' ? 0 : 1] + (delay ?? 0);
    }
  }
  if (!conditions.length) return after ? previousEnd : parentStart;
}

const targetKey = a => [a.id, a.paragraphs, a.characters, a.part && JSON.stringify(a.part)].join(':');

// Some PowerPoint presets are instructions, not interpolated properties.
// Resolve them only when their actual behaviour and target agree.
function resolveVisibilityPreset(actions, first, time) {
  if (actions.length !== first + 1) return;
  const action = actions[first], attrs = time.attrs;
  if (action.effect || !(action.kind === 'show' && attrs.presetClass === 'entr' ||
      action.kind === 'hide' && attrs.presetClass === 'exit')) return;
  const children = time['p:childTnLst'];
  if (attrs.presetID === '24') {
    const marker = children?.['p:anim'];
    const target = targetFor(marker?.['p:cBhvr']);
    const property = marker?.['p:cBhvr']?.['p:attrNameLst']?.['p:attrName'];
    if (!target || targetKey(target) !== targetKey(action) || marker.attrs?.to !== '' ||
        marker.attrs.valueType !== 'num' || marker['p:tavLst'] ||
        (property !== '' && (!property?.attrs || Array.isArray(property)))) return;
    action.effect = 'random';
    action.duration = 500;
  } else if (attrs.presetID === '11') {
    const setting = children?.['p:set']?.['p:cBhvr']?.['p:cTn']?.attrs;
    const duration = milliseconds(setting?.dur);
    if (duration && !['freeze','hold'].includes(setting.fill) && duration + action.at <= MAX_TIME) {
      actions.push({ ...action, kind: action.kind === 'show' ? 'hide' : 'show', at: action.at + duration });
    }
  }
}

// When an absolute segment repeats the previous landing point after a rest,
// hold that displacement for the gap only. A permanent additive transform
// would apply the same offset twice. Leave bare-axis relative moves alone.
function bridgeGeometryPauses(local, budget) {
  const previous = new Map();
  const segments = local.filter(a => a.kind === 'numeric' &&
    ['ppt_x','ppt_y','ppt_w','ppt_h'].includes(a.property)).sort((a,b) => a.at - b.at);
  for (const next of segments) {
    const key = targetKey(next) + '/' + next.property;
    const prior = previous.get(key);
    previous.set(key, next);
    if (!prior?.hold || !prior.duration || !Number.isInteger(prior.repeat ?? 1) ||
        prior.repeat === -1 || prior.timeFilter || budget.remaining <= 0) continue;
    const at = prior.at + span(prior);
    if (at >= next.at) continue;
    const end = prior.values[prior.reverse ? 0 : prior.values.length - 1];
    const start = next.values[0];
    if (start.formula || end.formula || start.offset !== 0 || end.offset !== (prior.reverse ? 0 : 1) ||
        start.value !== end.value || start.value === '#' + prior.property) continue;
    budget.remaining--;
    delete prior.hold;
    const { id, property, paragraphs, characters, part } = prior;
    local.push({ kind: 'numeric', id, property, paragraphs, characters, part, at, duration: next.at - at,
      values: [{ offset: 0, value: end.value }, { offset: 1, value: end.value }] });
  }
}

function combineBehaviors(actions, first, budget) {
  // PowerPoint pairs a visibility setter with effects like fade. The setter
  // must not reveal or hide the object independently of that interpolation.
  const local = actions.slice(first);
  if (local.length > 1) bridgeGeometryPauses(local, budget);
  const visibilityEffects = new Map(), moves = new Map(), paint = new Set(), geometryStarts = new Set();
  for (const action of local) {
    if (action.kind === 'numeric') {
      const first = action.values[0];
      // A segment starting on the bare axis is relative to the previous
      // landing point. A formula repeating that displacement replaces it.
      const relative = ['ppt_x', 'ppt_y', 'ppt_w', 'ppt_h'].includes(action.property) &&
        !first.formula && first.value === '#' + action.property;
      if (!relative) geometryStarts.add([targetKey(action), action.property, action.at].join('/'));
    }
    if (!action.effect) continue;
    const key = targetKey(action) + action.kind;
    const entries = visibilityEffects.get(key) ?? [];
    entries.push(action);
    visibilityEffects.set(key, entries);
  }
  actions.length = first;
  for (const action of local) {
    // A replacement carries its own origin, so release the previous transform.
    if (action.kind === 'numeric' && action.hold && action.duration &&
        geometryStarts.has([targetKey(action), action.property, action.at + span(action)].join('/'))) {
      delete action.hold;
    }
    // Transparency has a legacy image filter alongside the standard setter.
    // Keep the filter when it is the only cue, but never apply both copies.
    if (action.kind === 'paint') {
      const key = JSON.stringify(action);
      if (paint.has(key)) continue;
      paint.add(key);
    }
    if ((action.kind === 'show' || action.kind === 'hide') && !action.effect &&
        visibilityEffects.get(targetKey(action) + action.kind)?.some(effect =>
          action.at >= effect.at - 1 && action.at <= effect.at + span(effect) + 1)) continue;
    const key = action.kind === 'move' ? [targetKey(action), action.at, action.duration, action.repeat, action.reverse].join('/') : '';
    const move = moves.get(key);
    if (move) {
      move.x ||= action.x;
      move.y ||= action.y;
    } else {
      if (key) moves.set(key, action);
      actions.push(action);
    }
  }
}

function readModifiers(attrs, inherited) {
  if (!attrs) return inherited;
  const settings = { ...inherited };
  if (typeof attrs.tmFilter === 'string' && attrs.tmFilter.length <= 512) {
    const entries = attrs.tmFilter.split(';').map(pair=>pair.trim().split(/\s*,\s*/));
    const points = entries.map(pair=>pair.map(Number));
    if (points.length >= 2 && points.length <= 32 && entries.every(pair=>pair.length===2 && pair.every(v=>/^(?:\d(?:\.\d*)?|\.\d+)$/.test(v))) &&
        points[0][0]===0 && points[points.length-1][0]===1 &&
        points.every(([x,y],i)=>x>=0 && x<=1 && y>=0 && y<=1 && (!i || x>points[i-1][0]))) settings.timeFilter=points;
  }
  const count = Number(attrs.repeatCount) / 1000;
  if (count > 0 && Number.isFinite(count)) settings.repeat = Math.min(1000, count);
  if (attrs.repeatCount === 'indefinite') settings.repeat = -1;
  if (attrs.autoRev != null) settings.reverse = ['1', 'true'].includes(attrs.autoRev);
  for (const [key, prop] of [['accel', 'accelerate'], ['decel', 'decelerate']]) {
    const percent = Number(attrs[key]) / 100000;
    if (percent > 0 && percent <= 1) settings[prop] = percent;
  }
  return settings;
}

function span(action) {
  return action.duration * (action.reverse ? 2 : 1) * (action.repeat === -1 ? 1 : action.repeat ?? 1);
}

function collectGroup(name, group, start, budget) {
  const actions = [];
  const relativeTurns = new Set();
  const known = new Map();
  function visit(name, node, parentStart, previousEnd, inheritedFill, depth, rootStart, modifiers) {
    if (depth > 40 || --budget.remaining < 0) return parentStart;
    const time = node?.['p:cTn'] ?? node?.['p:cBhvr']?.['p:cTn'];
    const attrs = time?.attrs;
    if (attrs?.nodeType === 'interactiveSeq' && depth > 0) return parentStart;
    const timing = readModifiers(attrs, modifiers);
    const at = relativeStart(time, parentStart, previousEnd, known, rootStart);
    if (at === undefined || at > MAX_TIME) return parentStart;
    const action = parseAction(name, node, at, inheritedFill, budget.lookup);
    if (action && (action.duration || timing.repeat !== -1)) {
      if (action.duration) {
        Object.assign(action, timing);
        const repeatDuration = milliseconds(attrs?.repeatDur);
        if (repeatDuration) action.repeat = repeatDuration / action.duration / (action.reverse ? 2 : 1);
        if (span(action) > MAX_TIME) action.repeat = MAX_TIME / action.duration / (action.reverse ? 2 : 1);
      }
      if (name === 'p:animRot' && node.attrs?.by != null && node.attrs.from == null && node.attrs.to == null) {
        relativeTurns.add(action);
      }
      actions.push(action);
    }
    let end = at + (milliseconds(attrs?.dur) ?? 0);
    if (action?.duration) end = at + span(action);
    let lastEnd = at;
    const first = actions.length;
    for (const [childName, child] of timingChildren(time?.['p:childTnLst'])) {
      lastEnd = visit(childName, child, name === 'p:seq' ? lastEnd : at, lastEnd, attrs?.fill ?? inheritedFill, depth + 1, undefined, timing);
      end = Math.max(end, lastEnd);
    }
    if (['clickEffect', 'withEffect', 'afterEffect'].includes(attrs?.nodeType)) {
      combineBehaviors(actions, first, budget);
      resolveVisibilityPreset(actions, first, time);
      for (let i = first; i < actions.length; i++) end = Math.max(end, actions[i].at + span(actions[i]));
    }
    const iterate = time?.['p:iterate'];
    if (iterate && ['lt', 'wd', 'el'].includes(iterate.attrs?.type)) {
      const fraction = Number(iterate['p:tmPct']?.attrs?.val) / 100000;
      const delay = milliseconds(iterate['p:tmAbs']?.attrs?.val) ?? Math.round((end - at) * fraction);
      if (delay >= 0 && delay <= MAX_TIME) {
        const spec = { type: iterate.attrs.type, delay, backwards: ['1', 'true'].includes(iterate.attrs.backwards) };
        for (let i = first; i < actions.length; i++) {
          const action = actions[i];
          action.iterate = spec;
          if (!action.paragraphs && !action.characters && !action.part &&
              budget.backgrounds.has(action.id + ':' + attrs?.grpId)) action.animateBackground = true;
        }
      }
    }
    if (attrs?.id) known.set(attrs.id, [at, end]);
    return end;
  }
  visit(name, group, start, start, undefined, 0, start);
  // A sequence of animRot@by segments describes relative turns, even
  // when the XML lists a later segment before its predecessor. Resolve
  // them before text iteration so each glyph has the same local origin.
  if (relativeTurns.size) {
    const held = new Map();
    for (const turn of actions.filter(a => a.kind === 'rotate').sort((a,b) => a.at - b.at)) {
      const key = targetKey(turn);
      const prior = held.get(key);
      // A held endpoint remains the origin across pauses. A new channel
      // replaces the previous one, so never borrow its future endpoint.
      if (relativeTurns.has(turn) && prior && prior.end <= turn.at) {
        turn.from += prior.angle;
        turn.to += prior.angle;
      }
      if (turn.hold && turn.repeat !== -1 && Number.isInteger(turn.repeat ?? 1)) {
        held.set(key, { end: turn.at + span(turn), angle: turn.reverse ? turn.from : turn.to });
      } else held.delete(key);
    }
  }
  return actions;
}

function makeStep(actions) {
  actions.sort((a, b) => a.at - b.at);
  return { actions, duration: actions.reduce((end, action) => Math.max(end, action.at + span(action)), 0) };
}

// The media settings are siblings of the main sequence. Their indefinite
// start condition describes the player, not another click in the sequence.
function readMediaSettings(children) {
  const settings = new Map();
  for (const [name, node] of children) {
    if (name !== 'p:video' && name !== 'p:audio') continue;
    const media = node['p:cMediaNode'];
    const target = targetFor(media);
    if (!target || target.part || target.paragraphs || target.characters) continue;
    const volume = Number(media.attrs?.vol);
    const props = {};
    if (Number.isFinite(volume) && volume >= 0 && volume <= 100000) props.volume = volume / 100000;
    if (['1', 'true'].includes(media.attrs?.mute)) props.volume = 0;
    if (media['p:cTn']?.attrs?.repeatCount === 'indefinite') props.loop = true;
    if (name === 'p:audio') {
      const count = media.attrs?.numSld;
      if (/^\d{1,10}$/.test(count) && Number(count) > 1 && Number(count) <= 0xffffffff)
        props.slides = Number(count);
      // cTn.display alone is also set on ordinary visible videos.
      if (['0', 'false'].includes(media.attrs?.showWhenStopped)) props.hideIcon = true;
    }
    settings.set(target.id, props);
  }
  return settings;
}

function getAnimationSteps(slide, lookup, main) {
  if (main?.attrs?.repeatCount != null || main?.attrs?.repeatDur != null) return;
  const root = slide['p:sld']['p:timing']?.['p:tnLst']?.['p:par']?.['p:cTn'];
  const children = timingChildren(root?.['p:childTnLst']);
  const media = readMediaSettings(children);
  const automatic = [], steps = [];
  const triggers = new Map();
  const backgrounds = new Set();
  for (const build of asArray(slide['p:sld']['p:timing']?.['p:bldLst']?.['p:bldP']).slice(0, MAX_ACTIONS)) {
    const { spid, grpId, animBg } = build?.attrs ?? {};
    if (['1', 'true'].includes(animBg) && timingId(spid) !== undefined && timingId(grpId) !== undefined)
      backgrounds.add(spid + ':' + grpId);
  }
  const budget = { remaining: MAX_ACTIONS, lookup, backgrounds };
  function append(name, group, delay, output) {
    const actions = collectGroup(name, group, delay, budget);
    if (!actions.length) return;
    for (const action of actions) {
      if (action.kind === 'play' || action.kind === 'togglePause') Object.assign(action, media.get(action.id));
    }
    if (output === automatic) actions.forEach(action => automatic.push(action));
    else output.push(makeStep(actions));
  }
  function triggerSteps(condition) {
    if (condition?.attrs?.evt !== 'onClick') return;
    const id = timingId(condition['p:tgtEl']?.['p:spTgt']?.attrs?.spid);
    if (!id) return;
    if (!triggers.has(id)) triggers.set(id, []);
    return triggers.get(id);
  }
  for (const [name, group] of timingChildren(main?.['p:childTnLst'])) {
    const time = group['p:cTn'];
    const conditions = starts(time);
    // A sequence of plain, untriggered visibility setters describes the
    // held static state. Leave it to getFinalSlideHiddenShapeIds. An actual
    // click, nested effect or timed condition still creates a playable cue.
    if (!conditions.length && !time?.attrs?.nodeType && !time?.attrs?.presetClass &&
        timingChildren(time?.['p:childTnLst']).every(([kind, child]) => {
          const behavior = child['p:cBhvr'];
          return kind === 'p:set' && !starts(behavior?.['p:cTn']).length &&
            behavior?.['p:attrNameLst']?.['p:attrName'] === 'style.visibility' &&
            !timingChildren(behavior['p:tgtEl']?.['p:spTgt']).length;
        })) continue;
    const onStart = conditions.find(condition => condition.attrs?.evt === 'onBegin' &&
      condition['p:tn']?.attrs?.val === main.attrs?.id);
    const timedStart = conditions.length && conditions.every(condition => !condition.attrs?.evt &&
      !condition['p:tgtEl'] && !condition['p:tn'] && milliseconds(condition.attrs?.delay) !== undefined);
    const isInitial = steps.length === 0 && (onStart ||
      (timedStart && time?.attrs?.nodeType !== 'clickEffect') ||
      (!conditions.length && ['withGroup', 'afterGroup', 'withEffect', 'afterEffect'].includes(time?.attrs?.nodeType)));
    const isClick = !conditions.length || conditions.some(condition => (
      condition.attrs?.evt === 'onClick' && condition['p:tgtEl']?.['p:sldTgt'] != null
    ) || (!condition.attrs?.evt && !condition['p:tgtEl'] &&
      (condition.attrs?.delay === 'indefinite' || milliseconds(condition.attrs?.delay) !== undefined)));
    const triggered = triggerSteps(conditions.find(c => c.attrs?.evt === 'onClick'));
    if (!isInitial && !isClick && !triggered) continue;
    const delay = milliseconds((onStart || conditions[0])?.attrs?.delay) ?? 0;
    append(name, group, delay, triggered ?? (isInitial ? automatic : steps));
    if (budget.remaining < 0) return;
  }
  for (const [, node] of children) {
    const time = node['p:cTn'];
    if (time?.attrs?.nodeType !== 'interactiveSeq') continue;
    const condition = starts(time).find(c => c.attrs?.evt === 'onClick');
    const output = triggerSteps(condition);
    if (!output) continue;
    for (const [name, group] of timingChildren(time['p:childTnLst'])) {
      append(name, group, milliseconds(condition.attrs.delay) ?? 0, output);
      if (budget.remaining < 0) return;
    }
  }
  const interactive = Array.from(triggers, ([id, steps]) => ({ id, steps })).filter(item => item.steps.length);
  return { initial: automatic.length ? makeStep(automatic) : undefined, steps: steps.length ? steps : undefined,
    triggers: interactive.length ? interactive : undefined };
}

const directions = { l: 'left', r: 'right', u: 'up', d: 'down' };
const speedDuration = { slow: 1000, med: 750, fast: 500 };
const standard = new Set(['blinds', 'checker', 'circle', 'comb', 'cover', 'cut', 'diamond', 'dissolve',
  'fade', 'newsflash', 'plus', 'pull', 'push', 'random', 'randomBar', 'split', 'strips', 'wedge', 'wheel', 'wipe', 'zoom']);
const extended = new Set(['wheelReverse', 'flash', 'flip', 'switch', 'vortex', 'prism', 'glitter',
  'ripple', 'honeycomb', 'doors', 'window', 'ferris', 'flythrough', 'gallery', 'conveyor', 'pan', 'reveal',
  'warp', 'shred', 'blinds3d', 'cube', 'rotate', 'orbit', 'morph', 'fracture', 'curtains', 'crush',
  'drape', 'origami', 'airplane', 'peelOff', 'pageCurl', 'fallOver', 'wind', 'prestige']);

function transitionKind(name, node) {
  const [ns, type] = name.split(':');
  if (ns === 'p') return standard.has(type) ? type : undefined;
  if (!['p14', 'p15', 'p16', 'p159'].includes(ns)) return;
  const preset = type === 'prstTrans' ? node.attrs?.prst : type;
  if (['pageCurlDouble', 'pageCurlSingle'].includes(preset)) return 'pageCurl';
  if (preset === 'flyThrough') return 'flythrough';
  if (preset === 'revolvingDoor') return 'doors';
  return extended.has(preset) ? preset : undefined;
}

function readTransition(node) {
  const attrs = node?.attrs || {};
  const effect = timingChildren(node).find(([name, target]) => transitionKind(name, target));
  if (!effect) return;
  const kind = transitionKind(...effect);
  const options = effect[1].attrs ?? {};
  const speed = Object.prototype.hasOwnProperty.call(speedDuration, attrs.spd) ? speedDuration[attrs.spd] : speedDuration.fast;
  const throughBlack = ['1', 'true'].includes(options.thruBlk);
  const duration = kind === 'cut' && !throughBlack ? 0 : milliseconds(attrs['p14:dur'], 60_000) ?? speed;
  const direction = Object.prototype.hasOwnProperty.call(directions, options.dir) ? directions[options.dir] :
    ['true', '1'].includes(options.invX) ? 'right' : ['true', '1'].includes(options.invY) ? 'down' : 'left';
  const transition = { effect: kind, duration, direction, throughBlack };
  if (['lu', 'ld', 'ru', 'rd', 'ul', 'ur', 'dl', 'dr'].includes(options.dir)) transition.variant = options.dir;
  const orient = options.orient ?? options.dir;
  if (orient === 'vert' || orient === 'horz') transition.orientation = orient === 'vert' ? 'vertical' : 'horizontal';
  if (['in', 'out'].includes(options.dir)) transition.inward = options.dir === 'in';
  // CT_ShredTransition defaults to inward strips when the attributes are omitted.
  if (kind === 'shred') {
    transition.inward = options.dir !== 'out';
    transition.pattern = options.pattern === 'rectangle' ? 'rectangle' : 'strip';
  }
  if (options.spokes && [1, 2, 3, 4, 8].includes(+options.spokes)) transition.spokes = +options.spokes;
  if (kind === 'morph' && ['byObject', 'byWord', 'byChar'].includes(options.option)) transition.morphBy = options.option;
  if (kind === 'pageCurl' && options.prst === 'pageCurlDouble') transition.doublePage = true;
  if (kind === 'glitter' && ['diamond', 'hexagon'].includes(options.pattern)) transition.pattern = options.pattern;
  if (kind === 'prism' && ['true', '1'].includes(options.isInverted)) transition.inverted = true;
  if (['prism', 'reveal'].includes(kind) && ['true', '1'].includes(options.isContent)) transition.content = true;
  if (['true', '1'].includes(options.invX)) transition.mirrorX = true;
  if (['true', '1'].includes(options.invY)) transition.mirrorY = true;
  return transition;
}

function scaleStep(step, speed) {
  if (!step) return;
  step.duration /= speed;
  for (const action of step.actions) {
    action.at /= speed;
    action.duration /= speed;
    if (action.iterate) action.iterate = { ...action.iterate, delay: action.iterate.delay / speed };
  }
}

export function getSlidePlayback(slide, options = {}, lookup, main = getMainTimeNode(slide)) {
  const root = slide?.['p:sld'];
  if (!root) return;
  const animation = options.animations === false || !root['p:timing'] ? undefined : getAnimationSteps(slide, lookup, main);
  const choices = [root['p:transition']];
  for (const alternate of asArray(root['mc:AlternateContent'])) {
    for (const choice of asArray(alternate?.['mc:Choice'])) choices.push(choice?.['p:transition']);
    choices.push(alternate?.['mc:Fallback']?.['p:transition']);
  }
  const candidates = choices.filter(Boolean);
  let authored = candidates[0], transition;
  if (options.transitions !== false) {
    for (const candidate of candidates) {
      transition = readTransition(candidate);
      if (transition) { authored = candidate; break; }
    }
  }
  const speed = Number.isFinite(options.speed) ? Math.min(4, Math.max(.25, options.speed)) : 1;
  if (speed !== 1) {
    if (transition) transition.duration /= speed;
    scaleStep(animation?.initial, speed);
    for (const step of animation?.steps ?? []) scaleStep(step, speed);
    for (const trigger of animation?.triggers ?? []) for (const step of trigger.steps) scaleStep(step, speed);
  }
  const advanceOnClick = authored && !['0', 'false'].includes(authored.attrs?.advClick);
  const advanceAfter = options.autoAdvance ? milliseconds(authored?.attrs?.advTm) : undefined;
  if (animation?.initial || animation?.steps || animation?.triggers || authored) {
    const action = options.transitions !== false && authored?.['p:sndAc'];
    const start = action?.['p:stSnd'];
    const relationship = start?.['p:snd']?.attrs?.['r:embed'];
    const result = { ...animation, transition, advanceOnClick, advanceAfter };
    if (typeof relationship === 'string') result.sound = { relationship, loop: ['true','1'].includes(start.attrs?.loop) };
    else if (action && Object.prototype.hasOwnProperty.call(action,'p:endSnd')) result.sound = { stop: true };
    return result;
  }
}
