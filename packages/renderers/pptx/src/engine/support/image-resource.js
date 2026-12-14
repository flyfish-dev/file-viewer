import { normalizeJpegExifOrientation } from './image.js';
import { dataUrlFromBytes } from './metafile/utils.js';

// Keep optional decoders inside the offline worker, initializing them only
// for files that actually contain those formats.
async function decodeTiff(buffer) {
  const module = await import('utif');
  const utif = module.default || module;
  const frame = utif.decode(buffer)?.[0];
  if (!frame) return;
  utif.decodeImage(buffer, frame);
  const { width, height } = frame;
  if (!width || !height) return;
  let canvas;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(width, height);
  } else if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas?.getContext('2d');
  if (!context) return;
  const rgba = utif.toRGBA8(frame);
  const pixels = ArrayBuffer.isView(rgba)
    ? new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength)
    : new Uint8ClampedArray(rgba);
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  if (!canvas.convertToBlob) return canvas.toDataURL?.('image/png');
  const png = await canvas.convertToBlob({ type: 'image/png' });
  return dataUrlFromBytes(await png.arrayBuffer(), 'image/png');
}

async function decodeImage(type, buffer) {
  if (type === 'image/tiff') return decodeTiff(buffer);
  if (type === 'image/x-emf' || type === 'image/x-wmf') {
    const { convertMetafileToSvg } = await import('./metafile/vector.js');
    return convertMetafileToSvg(type.replace('image/x-', 'image/'), new Uint8Array(buffer))?.dataUrl;
  }
  return dataUrlFromBytes(type === 'image/jpeg' ? normalizeJpegExifOrientation(buffer).bytes : buffer, type);
}

export async function loadImage(deck, path, entry = deck.zip.file(path)) {
  if (!entry) return;
  return deck.images.load(path, async () => {
    const type = await deck.parts.imageType(path);
    if (!type) return;
    try {
      return await decodeImage(type, await entry.async('arraybuffer'));
    } catch {
      // A damaged optional picture must still allow a fallback blip or poster.
      return undefined;
    }
  });
}

// Only tiled image patterns require intrinsic dimensions. Release the
// graphics resource immediately; the output needs just the two numbers.
export async function imageDimensions(dataUrl) {
  if (typeof createImageBitmap !== 'function') return [1, 1];
  try {
    const comma = dataUrl.indexOf(',');
    const type = dataUrl.slice(5, dataUrl.indexOf(';'));
    const binary = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const image = await createImageBitmap(new Blob([bytes], { type }));
    try {
      return [image.width, image.height];
    } finally {
      image.close?.();
    }
  } catch {
    return [1, 1];
  }
}
