// Split on the same boundaries in ESM and the classic-script Full build.
export const loadCore = () => import('highlight.js/lib/core')
export const grammars = {
  native: () => import('./syntaxGrammars/native.js'),
  managed: () => import('./syntaxGrammars/managed.js'),
  web: () => import('./syntaxGrammars/web.js'),
  scripting: () => import('./syntaxGrammars/scripting.js'),
  tooling: () => import('./syntaxGrammars/tooling.js'),
  data: () => import('./syntaxGrammars/data.js'),
  php: () => import('./syntaxGrammars/php.js'),
  documents: () => import('./syntaxGrammars/documents.js')
}
