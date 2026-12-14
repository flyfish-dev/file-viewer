import {
  DEFAULT_RENDERER_DEFINITIONS,
  PCB_LAYER_EXTENSIONS,
  type FileRenderHandler,
  type FileViewerRenderedInstance,
  type FileViewerRendererPlugin,
  type RendererDefinition,
} from '@file-viewer/core';

const edaDefinition = DEFAULT_RENDERER_DEFINITIONS.find(
  definition => definition.id === 'eda'
) as RendererDefinition | undefined;

if (!edaDefinition) {
  throw new Error('@file-viewer/renderer-eda could not locate the shared EDA renderer definition.');
}

export const edaRendererDefinition = edaDefinition;

export const renderFileViewerEda: FileRenderHandler<FileViewerRenderedInstance, HTMLDivElement> = (
  buffer,
  target,
  type,
  context
) => {
  const suffix = type?.toLowerCase() || 'olb'
  if (PCB_LAYER_EXTENSIONS.includes(suffix) || /^(?:gcode|nc|ngc|tap|cnc|gco|ncl)$/.test(suffix)) {
    return import('./fabrication/viewer.js').then(({ renderFabrication }) =>
      renderFabrication(buffer, target, suffix, context))
  }
  return import('./eda.js').then(({ default: renderEda }) => renderEda(buffer, target, type, context))
};

export const edaRenderer: FileViewerRendererPlugin<FileRenderHandler<FileViewerRenderedInstance, HTMLDivElement>> = {
  id: 'file-viewer-renderer-eda',
  label: 'Flyfish File Viewer EDA renderer',
  definitions: [edaRendererDefinition],
  handlers: [{
    rendererId: edaRendererDefinition.id,
    handler: renderFileViewerEda,
  }],
};

// Keep OrCAD and GDS/OASIS out of the initial registry and the board viewer.
export const parseEdaFile: typeof import('./edaParser.js').parseEdaFile = async (...args) =>
  (await import('./edaParser.js')).parseEdaFile(...args);

export type {
  EdaDomainRole,
  EdaEntity,
  EdaFileType,
  EdaLayoutElement,
  EdaLayoutPreview,
  EdaParseResult,
  EdaStreamKind,
  EdaStreamView,
  EdaTreeNode,
} from './edaParser.js';

export default edaRenderer;
