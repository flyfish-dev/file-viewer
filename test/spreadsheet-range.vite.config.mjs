import { browserCoreAliases } from '../packages/build-support/browser-runtime-options.mjs'
import { fileURLToPath } from 'node:url';

const local = path => fileURLToPath(new URL(path, import.meta.url));
export default {
  root: local('../'),
  server: { host: '127.0.0.1', port: 43141, strictPort: true },
  optimizeDeps: { entries: ['test/fixtures/spreadsheet-range/index.html'] },
  resolve: {
    dedupe: ['@file-viewer/core'],
    alias: [
      ...browserCoreAliases(local('../')),
      { find: '@file-viewer/renderer-spreadsheet/worker/sheet.worker.js?url', replacement: local('../packages/renderers/spreadsheet/dist/worker/sheet.worker.js') + '?url' },
    ],
  },
};
