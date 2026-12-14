const asArray = value => value == null ? [] : Array.isArray(value) ? value : [value];
const videoTypes = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
  webm: 'video/webm', ogv: 'video/ogg', ogg: 'video/ogg',
};
const audioTypes = {
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
  m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', webm: 'audio/webm', flac: 'audio/flac',
};
const allowedTypes = new Set([...Object.values(videoTypes), ...Object.values(audioTypes)]);
const mimeAlias = new Map([
  ['audio/x-wav', 'audio/wav'], ['audio/wave', 'audio/wav'],
  ['audio/x-m4a', 'audio/mp4'], ['video/x-m4v', 'video/mp4'],
]);

/** PowerPoint keeps a modern embedded relationship beside the legacy link. */
export async function getEmbeddedMedia(nv, resources, zip, contentType) {
  const video = nv?.['a:videoFile'] ?? nv?.['a:quickTimeFile'];
  const audio = nv?.['a:audioFile'] ?? nv?.['a:wavAudioFile'];
  const preferred = video != null ? 'video' : audio != null ? 'audio' : undefined;
  const ids = [];
  for (const extension of asArray(nv?.['p:extLst']?.['p:ext'])) {
    const media = extension?.['p14:media'];
    if (media?.attrs?.['r:embed']) ids.push(media.attrs['r:embed']);
  }
  const legacy = (video ?? audio)?.attrs;
  ids.push(legacy?.['r:embed'], legacy?.['r:link']);
  for (const id of new Set(ids)) {
    if (!id || !Object.prototype.hasOwnProperty.call(resources, id)) continue;
    const resource = resources[id];
    const { target, type, external } = resource;
    const role = type.split('/').pop();
    if (external || !['media', 'video', 'audio'].includes(role) || !target ||
        /^(?:[a-z][a-z0-9+.-]*:|[/\\]|#)/i.test(target)) continue;
    const entry = zip.file(target);
    if (!entry) continue;
    const declared = await contentType(target);
    const mime = mimeAlias.get(declared) ?? declared;
    const kind = preferred ?? (role !== 'media' ? role : (allowedTypes.has(mime) ? mime.split('/')[0] : undefined));
    const extension = target.split('.').pop().toLowerCase();
    const types = kind === 'video' ? videoTypes : kind === 'audio' ? audioTypes : undefined;
    if (!types) continue;
    const mimeType = allowedTypes.has(mime) && mime.startsWith(kind + '/') ? mime :
      Object.prototype.hasOwnProperty.call(types, extension) ? types[extension] : undefined;
    if (mimeType) return { target, entry, kind, mimeType };
  }
}
