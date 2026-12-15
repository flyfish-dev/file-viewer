import { RECOMMENDED_ZIP_LIMITS } from './options';
import { createPptxWorker } from './worker';
import type { PptxDocumentOptions, PptxSlideSummary, PptxWorkerMessage } from './types';

export const checkDocumentSize = (buffer: ArrayBuffer, options: PptxDocumentOptions) => {
  const limits = {
    ...RECOMMENDED_ZIP_LIMITS,
    ...options.zipLimits,
  };

  if (limits.maxFileBytes && buffer.byteLength > limits.maxFileBytes) {
    throw {
      name: 'PptxDiagnosticError', code: 'PPTX_FILE_TOO_LARGE', stage: 'preflight',
      message: 'PPTX 文件超过浏览器安全预览体积限制。',
      detail: `${buffer.byteLength} bytes > ${limits.maxFileBytes} bytes`,
      hint: '请压缩图片、拆分演示文稿，或在业务侧提高 zipLimits.maxFileBytes 后再预览。',
    };
  }
};

type Reply = (message: PptxWorkerMessage) => void;
type Request = (payload: object, receive: Reply) => () => void;
type Metadata = { slideCount: number; slideDimensions: { width: number; height: number } };

// The viewer releases its own request, never a sibling's worker. Keep the
// protocol private so document consumers cannot substitute package messages.
const requests = new WeakMap<PptxDocument, Request>();
export function renderDocumentSlides(doc: PptxDocument, options: object, receive: Reply) {
  const send = requests.get(doc);
  if (!send) throw new Error('This PPTX document is closed.');
  return send({ type: 'processPPTX', options }, receive);
}

export class PptxDocument {
  readonly slideCount: number;
  readonly slideDimensions: Readonly<Metadata['slideDimensions']>;
  private outline?: Promise<readonly PptxSlideSummary[]>;

  private constructor(meta: Metadata, send: Request, private close: () => void) {
    this.slideCount = meta.slideCount;
    this.slideDimensions = Object.freeze(meta.slideDimensions);
    requests.set(this, send);
  }

  /** Keep one ZIP and a bounded XML cache in a dedicated Worker. */
  static async open(data: ArrayBuffer, options: PptxDocumentOptions = {}) {
    const { signal } = options;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    checkDocumentSize(data, options);
    const worker = createPptxWorker(options);
    const pending = new Map<number, Reply>();
    let next = 0, closed = false;
    let doc: PptxDocument | undefined;
    const close = (error: unknown = new DOMException('Document closed', 'AbortError')) => {
      if (closed) return;
      closed = true;
      if (doc) requests.delete(doc);
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      const jobs = Array.from(pending.values());
      pending.clear();
      for (const callback of jobs) callback({ type: 'ERROR', data: error });
    };
    const abort = () => close();
    signal?.addEventListener('abort', abort, { once: true });
    worker.addEventListener('error', event => close(event.error ?? new Error(event.message)));
    worker.addEventListener('messageerror', () => close(new Error('Invalid PPTX Worker response.')));
    worker.addEventListener('message', ({ data }: MessageEvent<PptxWorkerMessage>) => {
      const id = data?.requestId;
      if (id === undefined) return;
      const receive = pending.get(id);
      if (!receive) return;
      if (['metadata', 'outline', 'ExecutionTime', 'Done', 'ERROR'].includes(data.type)) pending.delete(id);
      receive(data);
    });
    const send: Request = (payload, receive) => {
      if (closed) throw new Error('This PPTX document is closed.');
      const requestId = ++next;
      pending.set(requestId, receive);
      try {
        worker.postMessage({ ...payload, requestId });
      } catch (error) {
        pending.delete(requestId);
        throw error;
      }
      return () => {
        if (pending.delete(requestId)) worker.postMessage({ type: 'cancel', requestId });
      };
    };
    // An older copied Worker cannot answer openPPTX. Fail explicitly.
    const timeout = setTimeout(() => close(new Error('PPTX Worker did not respond. Check its version.')), 30000);
    try {
      const meta = await new Promise<Metadata>((resolve, reject) =>
        send({ type: 'openPPTX', data }, reply => {
          if (reply.type === 'metadata') resolve(reply.data as Metadata);
          else reject(reply.data);
        }));
      if (closed) throw new DOMException('Aborted', 'AbortError');
      doc = new PptxDocument(meta, send, close);
      return doc;
    } catch (error) {
      close();
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  /** Read only slide text. No chart, media or layout processing. */
  getOutline() {
    const send = requests.get(this);
    if (!send) return Promise.reject<readonly PptxSlideSummary[]>(new Error('This PPTX document is closed.'));
    return this.outline ??= new Promise<readonly PptxSlideSummary[]>((resolve, reject) => {
      send({ type: 'outline' }, reply => {
        if (reply.type !== 'outline') return reject(reply.data);
        resolve(Object.freeze((reply.data as PptxSlideSummary[]).map(item => Object.freeze(item))));
      });
    });
  }

  destroy() {
    this.close();
    this.outline = undefined;
  }
}
