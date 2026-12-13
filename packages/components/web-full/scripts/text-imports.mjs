import { load } from './renderer-imports.mjs'

export const loadCore = () => load('text-core.js')
export const grammars = {
  native: () => load('text-native.js'),
  managed: () => load('text-managed.js'),
  web: () => load('text-web.js'),
  scripting: () => load('text-scripting.js'),
  tooling: () => load('text-tooling.js'),
  data: () => load('text-data.js'),
  php: () => load('text-php.js'),
  documents: () => load('text-documents.js')
}

export const loadPatchRenderer = async () => (await load('text-tools.js')).diffToHtml
export const loadBundleInflater = async () => (await load('text-inflate.js')).Inflate
