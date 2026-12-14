// MS-ODRAWXML 2.37.4.4. Bare offsets are milliseconds. Apply the same
// upper bound as the rest of the slideshow before scheduling any timer.
const units = {h:3600000,min:60000,s:1000,ms:1,'µs':.001,ns:.000001};
function offsetMs(value='0') {
  const m = /^(\d{1,12}(?:\.\d{1,12})?)(h|min|s|ms|µs|ns)?$/.exec(value);
  return m ? Number(m[1]) * units[m[2] || 'ms'] : NaN;
}

export function modelClip(model,id,speed) {
  const extensions = model['am3d:extLst']?.['a:ext'];
  if (!extensions || !id) return;
  for (const ext of Array.isArray(extensions) ? extensions : [extensions]) {
    const embedded = ext?.['a3danim:embedAnim'];
    const opts = embedded?.['a3danim:animPr']?.attrs;
    if (!opts || !['1','true'].includes(opts.auto ?? 'true')) continue;
    const raw=embedded.attrs?.animId;
    const count=opts.count ?? '1';
    if (!/^\d{1,10}$/.test(raw) || Number(raw)>0xffffffff ||
        (count!=='indefinite' && (!/^\d{1,10}$/.test(count)||Number(count)<1||Number(count)>0xffffffff))) continue;
    const length=offsetMs(opts.length), offset=offsetMs(opts.offset);
    const from=offsetMs(opts.st), to=length-offsetMs(opts.end);
    if (!(length>0 && length<=600000 && offset<=600000 &&
      from<=length && to>=0 && Math.abs(to-from)>=1)) continue;
    const rate=Number.isFinite(speed)?Math.max(.25,Math.min(4,speed)):1;
    return {kind:'model',id,property:'3d.clip',index:Number(raw),at:offset/rate,
      duration:Math.abs(to-from)/rate, repeat:count==='indefinite'?-1:Number(count),hold:true,
      values:[{offset:0,value:from/1000},{offset:1,value:to/1000}]};
  }
}

function readModelPose(model) {
  const transform = model['am3d:trans'], camera = model['am3d:camera'];
  const number = (v, fallback = 0) => v !== undefined && Number.isFinite(Number(v)) ? Number(v) : fallback;
  const vector = (node, keys, unit) => keys.map(k => number(node?.attrs?.[k]) / unit);
  const ratio = node => number(node?.attrs?.n, 1) / (number(node?.attrs?.d, 1) || 1);
  const lamps = [];
  // The Office rig uses linear RGB and positions in 1/36,000,000 m.
  // Preserve black/disabled lights. Ignore unsupported color encodings
  // rather than inventing a black light for a missing color.
  const readLight = (lamp, ambient) => {
    const rgb = lamp?.['am3d:clr']?.['a:scrgbClr'];
    if (!rgb || (!ambient && !lamp['am3d:pos'])) return;
    const color = vector(rgb, ['r', 'g', 'b'], 100000).map(v => Math.max(0, Math.min(1, v)));
    const intensity = Math.max(0, ratio(lamp[ambient ? 'am3d:illuminance' : 'am3d:intensity']));
    const position = ambient ? undefined : vector(lamp['am3d:pos'], ['x','y','z'], 36000000);
    lamps.push({ color, intensity, position });
  };
  readLight(model['am3d:ambientLight'], true);
  const points = model['am3d:ptLight'];
  // Bound the shader light count independently of the number of XML children.
  if (Array.isArray(points)) points.slice(0, 4).forEach(point => readLight(point, false));
  else if (points) readLight(points, false);
  return {
    lamps: lamps.length ? lamps : undefined,
    rotation: vector(transform?.['am3d:rot'], ['ax','ay','az'], 60000),
    pre: vector(transform?.['am3d:preTrans'], ['dx','dy','dz'], 36000000),
    post: vector(transform?.['am3d:postTrans'], ['dx','dy','dz'], 36000000),
    scale: ['sx','sy','sz'].map(k => ratio(transform?.['am3d:scale']?.['am3d:'+k])),
    unit: ratio(transform?.['am3d:meterPerModelUnit']),
    camera: vector(camera?.['am3d:pos'], ['x','y','z'], 36000000),
    target: vector(camera?.['am3d:lookAt'], ['x','y','z'], 36000000),
    up: vector(camera?.['am3d:up'], ['dx','dy','dz'], 36000000),
    fov: number(camera?.['am3d:perspective']?.attrs?.fov, 2700000) / 60000,
    viewport: number(model['am3d:objViewport']?.attrs?.viewportSz) / 9525,
  };
}

// The graphic frame owns the slide rectangle. The model's own transform is
// local to it; the compatibility image can still have an older rectangle.
// Fall back as a unit so a partial frame cannot distort a working poster.
function modelFrame(transform) {
  const offset = transform?.['a:off']?.attrs;
  const extent = transform?.['a:ext']?.attrs;
  if (!offset || !extent || !(extent.cx > 0 && extent.cy > 0)) return;
  const values = [offset.x, offset.y, extent.cx, extent.cy];
  if (values.every(v => /^[-+]?\d+$/.test(v) && Number.isSafeInteger(Number(v)))) return transform;
}

// A model always has an authored picture for the static view. Give the picture
// an opaque identity now, without inflating the model from the ZIP.
export function modelPoster(choices, slide, shapeId) {
  const { deck } = slide;
  const animated = slide.modelTargets?.has(shapeId);
  if (!deck.settings.mediaProcess) return;
  for (const choice of choices) {
    const frame = choice?.['p:graphicFrame'];
    const data = frame?.['a:graphic']?.['a:graphicData'];
    if (data?.attrs?.uri !== 'http://schemas.microsoft.com/office/drawing/2017/model3d') continue;
    const model = data['am3d:model3d'];
    const resource = slide.slideResObj?.[model?.attrs?.['r:embed']];
    if (!resource || resource.external || resource.type?.split('/').pop() !== 'model3d') continue;
    const { target } = resource;
    if (!target || !/\.glb$/i.test(target) || !deck.zip.file(target)) continue;
    const playback=deck.settings.playback;
    const clip = playback?.animations!==false && (slide.clips?.length??0)<16 &&
      modelClip(model,shapeId,playback?.speed);
    if (!clip && !animated && playback?.transitions===false) return;
    const ids = deck.modelIds ??= new Map();
    if (!ids.has(target)) ids.set(target, 'pptx-model-' + (ids.size + 1));
    const id = ids.get(target);
    if (clip) {
      (slide.clips ??= []).push(clip);
      slide.playbackTargets.add(shapeId);
    }
    if (animated||clip) (slide.animatedModels ??= new Set()).add(id);
    (slide.models ??= new Map()).set(target, id);
    const pose=readModelPose(model);
    if (clip) pose.clip=clip.index;
    return { id, pose, transform: modelFrame(frame['p:xfrm']) };
  }
}

// Only a shape with an authored 3D track or a successful adjacent Morph
// pair needs the GLB. Static slides and ordinary fades keep the poster.
export async function prepareModelAssets(slide, transition) {
  const { deck, models } = slide;
  const morph = transition?.effect === 'morph' && transition.duration && deck.previousModels;
  if (!models || (!morph && !slide.animatedModels)) return;
  for (const [target, id] of models) {
    if (!slide.animatedModels?.has(id) && (!morph || deck.previousModels.get(target) !== id)) continue;
    if (deck.mediaCache.has(id)) continue;
    try {
      const buffer = await deck.zip.file(target).async('arraybuffer');
      if (buffer.byteLength) slide.media.set(id, { id, mimeType: 'model/gltf-binary', kind: 'model', buffer });
    } catch { /* A broken model still has its authored poster. */ }
  }
}
