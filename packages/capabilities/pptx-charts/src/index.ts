import { registerPptxChartLibraryLoader } from '@file-viewer/pptx';

export const enableFileViewerPptxCharts = () => {
  registerPptxChartLibraryLoader(async () => (await import('./runtime.js')).libraries);
};

enableFileViewerPptxCharts();
