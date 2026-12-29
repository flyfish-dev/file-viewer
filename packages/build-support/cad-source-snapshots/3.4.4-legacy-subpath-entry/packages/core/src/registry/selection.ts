import { normalizeFileExtension } from '../source';
import { matchesFileViewerRendererFilename, resolveFileViewerRendererDefinition } from './registry';
import type {
  FileViewerOptions,
  FileViewerRendererSelection,
  FileViewerRendererSelectionContext,
  FileViewerRendererSelectionParent,
  NormalizedFileViewerSource,
  RendererDefinition,
  RendererRegistry,
} from '../contracts/types';

export class FileViewerRendererSelectionError extends Error {
  readonly code: 'renderer-selection-unavailable' | 'renderer-selection-incompatible';
  readonly rendererId: string;

  constructor(code: FileViewerRendererSelectionError['code'], rendererId: string, extension: string) {
    super(code === 'renderer-selection-unavailable'
      ? `Selected renderer "${rendererId}" is not installed in this viewer.`
      : `Selected renderer "${rendererId}" does not support "${extension || '(no extension)'}".`);
    this.name = 'FileViewerRendererSelectionError';
    this.code = code;
    this.rendererId = rendererId;
  }
}

export const isFileViewerRendererCompatible = (
  definition: RendererDefinition,
  source: Pick<NormalizedFileViewerSource, 'filename' | 'extension'>
) => definition.extensions.some(extension => normalizeFileExtension(extension) === normalizeFileExtension(source.extension)) ||
  matchesFileViewerRendererFilename(definition, source.filename);

interface SelectionInput {
  registry: RendererRegistry;
  source: NormalizedFileViewerSource;
  options?: FileViewerOptions;
  rendererId?: string;
  parent?: FileViewerRendererSelectionParent;
  signal?: AbortSignal;
}

interface SelectionResult {
  renderer: RendererDefinition | undefined;
  selection: FileViewerRendererSelection | undefined;
}

function beginSelection({ registry, source, options = {}, rendererId, parent, signal }: SelectionInput) {
  signal?.throwIfAborted();
  const defaultRenderer = resolveFileViewerRendererDefinition(registry, source);
  const context: FileViewerRendererSelectionContext = {
    source,
    defaultRendererId: defaultRenderer?.id,
    availableRendererIds: registry.list()
      .filter(definition => !!definition.load && isFileViewerRendererCompatible(definition, source))
      .map(definition => definition.id),
    ...(parent ? { parent: { source: parent.source, rendererId: parent.rendererId } } : {}),
  };
  const requested = rendererId === undefined
    ? options.selectRenderer?.(signal ? { ...context, signal } : context)
    : rendererId;

  const finish = (requested: string | undefined): SelectionResult => {
    signal?.throwIfAborted();
    let renderer = defaultRenderer;
    if (requested !== undefined) {
      renderer = registry.getById(requested);
      const code = !renderer?.load
        ? 'renderer-selection-unavailable'
        : !isFileViewerRendererCompatible(renderer, source)
          ? 'renderer-selection-incompatible'
          : undefined;
      if (code) {
        const error = new FileViewerRendererSelectionError(code, requested, source.extension);
        options.onDiagnostic?.({
          code,
          level: 'error',
          message: error.message,
          detail: { rendererId: requested, filename: source.filename, extension: source.extension },
        });
        throw error;
      }
    }
    const selection = renderer?.load ? {
      ...context,
      rendererId: renderer.id,
      ...(requested === undefined ? {} : { requestedRendererId: requested }),
    } : undefined;
    if (selection) options.onRendererSelected?.(selection);
    return { renderer, selection };
  };
  return { requested, finish };
}

const isPending = (value: string | undefined | PromiseLike<string | undefined>):
  value is PromiseLike<string | undefined> => value != null && typeof value !== 'string' && typeof value.then === 'function';

/** Synchronous API for hosts with a synchronous selector. */
export function selectFileViewerRenderer(input: SelectionInput): SelectionResult {
  const { requested, finish } = beginSelection(input);
  if (isPending(requested)) {
    // A selector may already have started work. Observe a late rejection even
    // though this synchronous caller cannot wait for the selection.
    void Promise.resolve(requested).catch(() => {});
    throw new TypeError('Use selectFileViewerRendererAsync for an asynchronous selectRenderer callback.');
  }
  return finish(requested);
}

// Stop waiting on replacement even if the host does not observe the signal.
// Promise.race also consumes a rejected probe that settles after cancellation.
async function waitForSelection(choice: PromiseLike<string | undefined>, signal: AbortSignal) {
  let cancel!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    return await Promise.race([choice, aborted]);
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

/** Resolve a per-document choice without initializing any candidate engines. */
export async function selectFileViewerRendererAsync(input: SelectionInput): Promise<SelectionResult> {
  const { requested, finish } = beginSelection(input);
  if (!isPending(requested)) return finish(requested);
  return finish(await (input.signal ? waitForSelection(requested, input.signal) : requested));
}
