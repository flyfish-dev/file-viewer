import { registerFileViewerMermaidLoader } from '@file-viewer/renderer-text'

registerFileViewerMermaidLoader(() => import('./mermaid-imports.mjs'))
