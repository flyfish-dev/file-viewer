import {
  renderWithFileViewerDocumentInspection,
  type FileRenderHandler,
  type FileViewerRenderedInstance,
  type FileViewerRendererPlugin,
} from '@file-viewer/core';
import { pdfRendererDefinition } from './definition.js';

export { pdfRendererDefinition };

export {
  getFileViewerPdfIdentityFontRepair,
  registerFileViewerPdfIdentityFontRepair,
} from './optionalCapabilities.js';
export type { FileViewerPdfIdentityFontRepair } from './optionalCapabilities.js';
export type { PdfIdentityFontRepairResult } from './pdfIdentityFontRepair.js';

export const renderFileViewerPdf: FileRenderHandler<FileViewerRenderedInstance, HTMLDivElement> = (
  buffer,
  target,
  _type,
  context
) => renderWithFileViewerDocumentInspection(buffer, target, 'pdf', context,
  () => import('./pdf.js').then(({ default: renderPdf }) => renderPdf(buffer, target, context)));

export const pdfRenderer: FileViewerRendererPlugin<FileRenderHandler<FileViewerRenderedInstance, HTMLDivElement>> = {
  id: 'file-viewer-renderer-pdf',
  label: 'Flyfish File Viewer PDF renderer',
  definitions: [pdfRendererDefinition],
  handlers: [{
    rendererId: pdfRendererDefinition.id,
    handler: renderFileViewerPdf,
  }],
};

export default pdfRenderer;
