export type HeicReply =
  | { kind: 'png'; blob: Blob }
  | { kind: 'rgba'; width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer>; profile?: Uint8Array<ArrayBuffer> }
  | { kind: 'error'; message: string };

const cancelled = () => new DOMException('Image preview cancelled.', 'AbortError');

export function resolveInstalledHeicWorkerUrl(value: string | URL, documentRef: Document): URL {
  let target: URL, owner: URL;
  try {
    target = new URL(value, documentRef.baseURI);
    owner = new URL(documentRef.defaultView?.origin || '');
  } catch {
    throw new Error('Invalid installed HEIC Worker URL.');
  }
  // Comparing protocol and host also covers extension origins whose URL.origin
  // serialization can be 'null'. The actual Window origin must not be opaque.
  if (!/^(?:https?|chrome-extension|moz-extension|safari-web-extension):$/.test(target.protocol) ||
      !target.host || target.host !== owner.host || target.protocol !== owner.protocol ||
      target.username || target.password || target.hash) {
    throw new Error('HEIC Worker must use an installed same-origin URL.');
  }
  return target;
}

/** Do not transfer the originating file buffer: the toolbar and the next consumer may still use it. */
export const decodeHeicPreview = (
  bytes: ArrayBuffer,
  documentRef: Document,
  signal?: AbortSignal,
  workerUrl?: string | URL,
  workerType: 'module' | 'classic' = 'module'
): Promise<Blob> => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(cancelled()); return; }
  if (typeof Worker === 'undefined') { reject(new Error('HEIC preview requires a Web Worker.')); return; }
  if (bytes.byteLength === 0 || bytes.byteLength > 64 * 1024 * 1024) {
    reject(new Error('HEIC input must be between 1 byte and 64 MiB.')); return;
  }
  if (workerType === 'classic' && !workerUrl) {
    reject(new Error('A self-hosted HEIC Worker URL is required for classic Workers.'));
    return;
  }
  // Webpack 4/legacy hosts install the explicit relative module or classic
  // asset tree. Modern bundlers can still discover the static Worker entry.
  const worker = workerUrl
    ? new Worker(resolveInstalledHeicWorkerUrl(workerUrl, documentRef), { type: workerType, name: 'file-viewer-heic' })
    : new Worker(new URL('@file-viewer/codec-heif/worker/heicWorker.js', import.meta.url), { type: 'module', name: 'file-viewer-heic' });
  let settled = false;
  const finish = (complete: () => void) => {
    if (settled) return;
    settled = true;
    signal?.removeEventListener('abort', abort);
    worker.terminate();
    complete();
  };
  const abort = () => finish(() => reject(cancelled()));
  const fail = (error: unknown) => finish(() => reject(error));
  const done = (blob: Blob) => finish(() => resolve(blob));
  signal?.addEventListener('abort', abort, { once: true });
  worker.onerror = () => fail(new Error('The HEIC Worker could not load. Check the self-hosted Worker URL and CSP.'));
  worker.onmessageerror = () => fail(new Error('The HEIC Worker returned an unreadable result.'));
  worker.onmessage = ({ data }: MessageEvent<HeicReply>) => {
    if (settled) return;
    if (data.kind === 'error') { fail(new Error(data.message)); return; }
    if (data.kind === 'png') { done(data.blob); return; }
    const canvas = documentRef.createElement('canvas');
    try {
      canvas.width = data.width;
      canvas.height = data.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('HEIC preview requires a 2D canvas.');
      ctx.putImageData(new ImageData(data.pixels, data.width, data.height), 0, 0);
      canvas.toBlob(blob => {
        canvas.width = canvas.height = 1;
        if (settled) return;
        if (!blob) { fail(new Error('The browser could not encode the HEIC preview.')); return; }
        // The Worker retains the ICC profile and applies it once, so even
        // the DOM-canvas fallback never runs PNG profile rewriting on the UI.
        try { worker.postMessage(blob); } catch (error) { fail(error); }
      }, 'image/png');
    } catch (error) {
      canvas.width = canvas.height = 1;
      fail(error);
    }
  };
  try { worker.postMessage(bytes); } catch (error) { fail(error); }
});
