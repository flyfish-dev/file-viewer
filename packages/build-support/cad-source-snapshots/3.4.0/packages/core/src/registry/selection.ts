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

/** Select from installed definitions without mutating default routing or initializing engines. */
export const selectFileViewerRenderer = ({
  registry,
  source,
  options = {},
  rendererId,
  parent,
}: {
  registry: RendererRegistry;
  source: NormalizedFileViewerSource;
  options?: FileViewerOptions;
  rendererId?: string;
  parent?: FileViewerRendererSelectionParent;
}): { renderer: RendererDefinition | undefined; selection: FileViewerRendererSelection | undefined } => {
  const defaultRenderer = resolveFileViewerRendererDefinition(registry, source);
  const context: FileViewerRendererSelectionContext = {
    source,
    defaultRendererId: defaultRenderer?.id,
    availableRendererIds: registry.list()
      .filter(definition => !!definition.load && isFileViewerRendererCompatible(definition, source))
      .map(definition => definition.id),
    ...(parent ? { parent: { source: parent.source, rendererId: parent.rendererId } } : {}),
  };
  const requested = rendererId === undefined ? options.selectRenderer?.(context) : rendererId;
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
