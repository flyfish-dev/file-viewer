import type { FileViewerTextOptions } from '@file-viewer/core'
import { hasXmlDtdOrEntity } from './xmlSafety.js'

export const DEFAULT_PRETTY_PRINT_MAX_BYTES = 512 * 1024

export type FileViewerPrettyPrintReason =
  | 'formatted'
  | 'disabled'
  | 'unsupported'
  | 'too-large'
  | 'whitespace-sensitive'
  | 'failed'
  | 'aborted'

export interface FileViewerPrettyPrintResult {
  text: string;
  formatted: boolean;
  reason: FileViewerPrettyPrintReason;
  parser?: string;
  sourceByteLength: number;
  maxBytes: number;
}

type PrettierPlugin = Record<string, unknown>

type PrettierRuntime = {
  format: (
    source: string,
    options: Record<string, unknown>
  ) => string | Promise<string>;
  plugins: PrettierPlugin[];
}

type PrettierPluginName =
  | 'babel'
  | 'estree'
  | 'typescript'
  | 'postcss'
  | 'html'
  | 'markdown'
  | 'yaml'
  | 'graphql'
  | 'xml'

interface PrettierLanguageDefinition {
  parser: string;
  plugins: readonly PrettierPluginName[];
  resolvePlugins?: (source: string) => readonly PrettierPluginName[];
  options?: Readonly<Record<string, unknown>>;
}

export type FileViewerPrettierRuntimeLoader = (
  definition: PrettierLanguageDefinition,
  source: string
) => Promise<PrettierRuntime>

const htmlEmbeddedLanguagePattern = /<(?:script|style)(?:\s|>)/i
const htmlScriptPattern = /<script(?:\s|>)/i
const htmlStylePattern = /<style(?:\s|>)/i

const withHtmlEmbeddedPlugins = (source: string): readonly PrettierPluginName[] => {
  if (!htmlEmbeddedLanguagePattern.test(source)) {
    return ['html']
  }
  const plugins: PrettierPluginName[] = ['html']
  if (htmlScriptPattern.test(source)) {
    plugins.push('babel', 'estree', 'typescript')
  }
  if (htmlStylePattern.test(source)) {
    plugins.push('postcss')
  }
  return plugins
}

const prettierLanguages: Readonly<Record<string, PrettierLanguageDefinition>> = {
  cjs: { parser: 'babel', plugins: ['babel', 'estree'] },
  css: { parser: 'css', plugins: ['postcss'] },
  graphql: { parser: 'graphql', plugins: ['graphql'] },
  gql: { parser: 'graphql', plugins: ['graphql'] },
  html: { parser: 'html', plugins: ['html'], resolvePlugins: withHtmlEmbeddedPlugins },
  htm: { parser: 'html', plugins: ['html'], resolvePlugins: withHtmlEmbeddedPlugins },
  ipynb: { parser: 'json', plugins: ['babel', 'estree'] },
  js: { parser: 'babel', plugins: ['babel', 'estree'] },
  json: { parser: 'json', plugins: ['babel', 'estree'] },
  json5: { parser: 'json5', plugins: ['babel', 'estree'] },
  jsonc: { parser: 'jsonc', plugins: ['babel', 'estree'] },
  jsx: { parser: 'babel', plugins: ['babel', 'estree'] },
  markdown: { parser: 'markdown', plugins: ['markdown'] },
  md: { parser: 'markdown', plugins: ['markdown'] },
  mjs: { parser: 'babel', plugins: ['babel', 'estree'] },
  react: { parser: 'babel', plugins: ['babel', 'estree'] },
  ts: { parser: 'typescript', plugins: ['typescript', 'estree'] },
  tsx: { parser: 'typescript', plugins: ['typescript', 'estree'] },
  vue: {
    parser: 'vue',
    plugins: ['html', 'babel', 'estree', 'typescript', 'postcss']
  },
  xml: {
    parser: 'xml',
    plugins: ['xml'],
    options: {
      xmlWhitespaceSensitivity: 'preserve',
      xmlQuoteAttributes: 'preserve',
      xmlSortAttributesByKey: false
    }
  },
  yaml: { parser: 'yaml', plugins: ['yaml'] },
  yml: { parser: 'yaml', plugins: ['yaml'] }
}


const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace'

// The formatter can accept mismatched tags and duplicate attributes. Reject
// such inputs before importing it, and avoid reflowing text around markup.
const xmlSkipReason = (source: string): 'failed' | 'whitespace-sensitive' | undefined => {
  if (hasXmlDtdOrEntity(source)) return 'failed'
  if (typeof globalThis.DOMParser !== 'function') return 'whitespace-sensitive'

  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (!doc.documentElement) return 'failed'
  // A document can legitimately contain an element named "parsererror".
  // Gecko uses its own namespace, Chromium and WebKit insert an HTML diagnostic.
  for (const error of Array.from(doc.getElementsByTagName('parsererror'))) {
    if (
      error.namespaceURI === 'http://www.mozilla.org/newlayout/xml/parsererror.xml' ||
      error.namespaceURI === 'http://www.w3.org/1999/xhtml'
    ) return 'failed'
  }

  // Walk only elements, without recursion or a childNodes copy per element.
  const walker = doc.createTreeWalker(doc, 1 /* SHOW_ELEMENT */)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node as Element
    if (element.getAttributeNS(XML_NAMESPACE, 'space')?.toLowerCase() === 'preserve') {
      return 'whitespace-sensitive'
    }
    if (!element.firstElementChild) continue
    for (let child = element.firstChild; child; child = child.nextSibling) {
      if ((child.nodeType === 3 || child.nodeType === 4) && child.nodeValue?.trim()) {
        return 'whitespace-sensitive'
      }
    }
  }
}

const pluginLoaders: Readonly<Record<PrettierPluginName, () => Promise<PrettierPlugin>>> = {
  babel: () => import('prettier/plugins/babel').then(module => module.default as PrettierPlugin),
  estree: () => import('prettier/plugins/estree').then(module => module.default as PrettierPlugin),
  typescript: () => import('prettier/plugins/typescript').then(module => module.default as PrettierPlugin),
  postcss: () => import('prettier/plugins/postcss').then(module => module.default as PrettierPlugin),
  html: () => import('prettier/plugins/html').then(module => module.default as PrettierPlugin),
  markdown: () => import('prettier/plugins/markdown').then(module => module.default as PrettierPlugin),
  yaml: () => import('prettier/plugins/yaml').then(module => module.default as PrettierPlugin),
  graphql: () => import('prettier/plugins/graphql').then(module => module.default as PrettierPlugin),
  xml: () => import('@prettier/plugin-xml').then(module => module.default as PrettierPlugin)
}

const loadPrettierRuntime: FileViewerPrettierRuntimeLoader = async (definition, source) => {
  const prettierPromise = import('prettier/standalone')
  const pluginNames = definition.resolvePlugins?.(source) ?? definition.plugins
  const [prettier, ...plugins] = await Promise.all([
    prettierPromise,
    ...pluginNames.map(pluginName => pluginLoaders[pluginName]())
  ])
  return {
    format: prettier.format,
    plugins
  }
}

const utf8ByteLength = (source: string) => new TextEncoder().encode(source).byteLength

export const resolveFileViewerPrettyPrintMaxBytes = (options?: FileViewerTextOptions) => {
  const configured = options?.prettyPrintMaxBytes ?? options?.virtualizeAboveBytes
  if (!Number.isFinite(configured)) {
    return DEFAULT_PRETTY_PRINT_MAX_BYTES
  }
  return Math.max(0, Math.trunc(Number(configured)))
}

const resolvePrettierLanguage = (extension: string) => {
  const key = extension.trim().toLowerCase()
  return Object.prototype.hasOwnProperty.call(prettierLanguages, key) ? prettierLanguages[key] : undefined
}

export const supportsFileViewerPrettyPrint = (extension: string) =>
  Boolean(resolvePrettierLanguage(extension))

/**
 * Formats a decoded display representation without mutating the source buffer.
 *
 * Parser support and byte limits are resolved before the Prettier runtime or
 * any parser plugin is imported. Failures intentionally return the original
 * source so malformed or unsupported uploads remain previewable.
 */
export const formatFileViewerTextForDisplay = async (
  source: string,
  extension: string,
  options?: FileViewerTextOptions,
  signal?: AbortSignal,
  runtimeLoader: FileViewerPrettierRuntimeLoader = loadPrettierRuntime
): Promise<FileViewerPrettyPrintResult> => {
  const maxBytes = resolveFileViewerPrettyPrintMaxBytes(options)
  const sourceByteLength = utf8ByteLength(source)
  if (options?.prettyPrint !== true) {
    return { text: source, formatted: false, reason: 'disabled', sourceByteLength, maxBytes }
  }

  const definition = resolvePrettierLanguage(extension)
  if (!definition) {
    return { text: source, formatted: false, reason: 'unsupported', sourceByteLength, maxBytes }
  }
  const original = (reason: Exclude<FileViewerPrettyPrintReason, 'formatted'>): FileViewerPrettyPrintResult => ({
    text: source, formatted: false, reason, parser: definition.parser, sourceByteLength, maxBytes
  })
  if (sourceByteLength > maxBytes) return original('too-large')
  if (signal?.aborted) return original('aborted')

  try {
    if (definition.parser === 'xml') {
      const reason = xmlSkipReason(source)
      if (reason) return original(reason)
    }
    const runtime = await runtimeLoader(definition, source)
    if (signal?.aborted) return original('aborted')
    const formatted = await runtime.format(source, {
      parser: definition.parser,
      plugins: runtime.plugins,
      tabWidth: 2,
      useTabs: false,
      printWidth: 80,
      endOfLine: 'lf',
      ...definition.options
    })
    if (signal?.aborted) return original('aborted')
    return {
      text: formatted.replace(/\n$/, ''),
      formatted: true,
      reason: 'formatted',
      parser: definition.parser,
      sourceByteLength,
      maxBytes
    }
  } catch {
    return original('failed')
  }
}
