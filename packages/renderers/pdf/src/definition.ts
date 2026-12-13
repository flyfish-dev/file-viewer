import { DEFAULT_RENDERER_DEFINITIONS, type RendererDefinition } from '@file-viewer/core';

// Needed for URL range negotiation before the PDF runtime has loaded.
const pdfDefinition = DEFAULT_RENDERER_DEFINITIONS.find(
  definition => definition.id === 'pdf'
) as RendererDefinition | undefined;

if (!pdfDefinition) {
  throw new Error('@file-viewer/renderer-pdf could not locate the core PDF renderer definition.');
}

export const pdfRendererDefinition: RendererDefinition = {
  ...pdfDefinition,
  sourceAccess: 'stream-preferred',
};
