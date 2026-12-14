import {
  registerFileViewerDiffToHtml,
  registerFileViewerPakoLoader,
} from '@file-viewer/renderer-text';
import { diffToHtml } from './runtime.js';

export const enableFileViewerTextTools = () => {
  registerFileViewerDiffToHtml(diffToHtml);
  registerFileViewerPakoLoader(() => import('pako'));
};

enableFileViewerTextTools();
