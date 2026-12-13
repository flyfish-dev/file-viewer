/// <reference lib="webworker" />
import { parseIworkDocument } from './parser.js';
import type { IworkParseLimits } from './model.js';

interface IworkWorkerRequest {
  id: number;
  buffer: ArrayBuffer;
  type?: string;
  limits?: Partial<IworkParseLimits>;
}

// This standalone ES module is also the public parser. Importing it on the
// page, in Node or in a different worker must not attach a message handler.
export { inspectIworkContainer, parseIworkDocument } from './parser.js';

if (
  typeof DedicatedWorkerGlobalScope !== 'undefined' &&
  self instanceof DedicatedWorkerGlobalScope &&
  (self.name === 'file-viewer-iwork' || self.location.pathname.endsWith('/iwork.worker.js'))
) {
  const workerScope = self;
  workerScope.addEventListener('message', async (event: MessageEvent<IworkWorkerRequest>) => {
    const { id, buffer, type, limits } = event.data;
    try {
      const document = await parseIworkDocument(buffer, type, limits);
      workerScope.postMessage({ id, ok: true, document });
    } catch (error) {
      workerScope.postMessage({
        id,
        ok: false,
        error: {
          name: error instanceof Error ? error.name : 'Error',
          message: error instanceof Error ? error.message : String(error),
          actualRendererId: error && typeof error === 'object' && 'actualRendererId' in error
            ? String(error.actualRendererId)
            : undefined,
        },
      });
    }
  });
}
