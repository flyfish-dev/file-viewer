import type { HLJSApi, LanguageFn } from 'highlight.js'
import { grammars, loadCore } from './syntaxImports.js'

const languageMap: Record<string, string> = {
  xhtml: 'xml',
  rss: 'xml',
  atom: 'xml',
  xjb: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  plist: 'xml',
  wsf: 'xml',
  svg: 'xml',
  zsh: 'bash',
  'c++': 'cpp',
  'h++': 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  cxx: 'cpp',
  'c#': 'csharp',
  mkdown: 'markdown',
  mkd: 'markdown',
  gemspec: 'ruby',
  podspec: 'ruby',
  thor: 'ruby',
  irb: 'ruby',
  golang: 'go',
  jsp: 'java',
  kts: 'kotlin',
  ktm: 'kotlin',
  ktx: 'kotlin',
  pluto: 'lua',
  mk: 'makefile',
  mak: 'makefile',
  make: 'makefile',
  pl: 'perl',
  pm: 'perl',
  mm: 'objectivec',
  objc: 'objectivec',
  'obj-c': 'objectivec',
  'obj-c++': 'objectivec',
  'objective-c++': 'objectivec',
  text: 'plaintext',
  gyp: 'python',
  ipython: 'python',
  pycon: 'python-repl',
  console: 'shell',
  shellsession: 'shell',
  mts: 'typescript',
  cts: 'typescript',
  vb: 'vbnet',
  bash: 'bash',
  c: 'c',
  cc: 'cpp',
  cjs: 'javascript',
  cpp: 'cpp',
  cs: 'csharp',
  css: 'css',
  diff: 'diff',
  patch: 'diff',
  bundle: 'plaintext',
  bdl: 'plaintext',
  gv: 'plaintext',
  go: 'go',
  graphql: 'graphql',
  gql: 'graphql',
  h: 'c',
  hcl: 'plaintext',
  hpp: 'cpp',
  html: 'xml',
  htm: 'xml',
  http: 'http',
  ini: 'ini',
  ipynb: 'json',
  java: 'java',
  js: 'javascript',
  json: 'json',
  json5: 'json',
  jsonc: 'json',
  jsx: 'javascript',
  kt: 'kotlin',
  log: 'plaintext',
  md: 'markdown',
  markdown: 'markdown',
  mjs: 'javascript',
  php: 'php',
  proto: 'protobuf',
  py: 'python',
  rb: 'ruby',
  react: 'javascript',
  rs: 'rust',
  sh: 'bash',
  sql: 'sql',
  swift: 'swift',
  tex: 'latex',
  toml: 'ini',
  ts: 'typescript',
  tsx: 'typescript',
  txt: 'plaintext',
  vue: 'xml',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml'
}

type GrammarFamily = {
  names: string[]
  load: () => Promise<{ default: Record<string, LanguageFn> }>
}

// Defer by language family without turning every small grammar into a request.
const grammarFamilies: GrammarFamily[] = [
  {
    names: ['c', 'cpp', 'objectivec', 'rust', 'swift', 'go', 'wasm'],
    load: grammars.native
  },
  {
    names: ['java', 'kotlin', 'csharp', 'vbnet'],
    load: grammars.managed
  },
  {
    names: ['javascript', 'typescript', 'css', 'less', 'scss'],
    load: grammars.web
  },
  {
    names: ['python', 'python-repl', 'ruby', 'perl', 'lua', 'r'],
    load: grammars.scripting
  },
  {
    names: ['bash', 'shell', 'makefile', 'ini', 'diff'],
    load: grammars.tooling
  },
  {
    names: ['json', 'yaml', 'xml', 'http', 'protobuf', 'graphql', 'sql'],
    load: grammars.data
  },
  { names: ['php', 'php-template'], load: grammars.php },
  { names: ['markdown', 'latex'], load: grammars.documents }
]

const languageLoaders = new Map(
  grammarFamilies.flatMap(({ names, load }) => names.map((name) => [name, load] as const))
)

let highlighterPromise: Promise<HLJSApi> | undefined

export const isConfigExtension = (extension: string) => extension === 'cfg' || extension === 'config'

// Configuration suffixes describe a use, not a syntax. Inspect only a small
// decoded prefix for familiar shapes. This selects a highlighter, never a parser.
const configLanguage = (source: string) => {
  const prefix = source.slice(0, 4096).trimStart()
  if (/^<\?xml(?=\s|\?>)|^<[A-Za-z_][\w.:-]*(?:\s[^<>]*)?\/?>/.test(prefix)) return 'xml'
  for (const raw of prefix.split(/\r\n?|\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith(';') || line.startsWith('#')) continue
    return /^(?:\[[^\]\r\n]+\](?:\s*[;#].*)?$|[A-Za-z_][\w.-]*\s*=)/.test(line)
      ? 'ini'
      : 'plaintext'
  }
  return 'plaintext'
}

export const resolveLanguage = (type: string, source = '') => {
  const normalized = type.trim().toLowerCase()
  if (isConfigExtension(normalized)) return configLanguage(source)
  if (Object.prototype.hasOwnProperty.call(languageMap, normalized)) return languageMap[normalized]
  return languageLoaders.has(normalized) ? normalized : 'plaintext'
}

export const escapeHtml = (value: string) => {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }
    return entities[char]
  })
}

export const loadHighlighter = () => {
  // Keep preview grammars and plugins separate from a host's highlighter.
  return (highlighterPromise ??= loadCore()
    .then(({ default: core }) => core.newInstance())
    .catch((error) => {
      highlighterPromise = undefined
      throw error
    }))
}

export const registerLanguageOnce = async (hljs: HLJSApi, name: string) => {
  const load = languageLoaders.get(name)
  if (!load) return false
  if (hljs.getLanguage(name)) return true
  const { default: family } = await load()
  // Another document may have registered the grammar during the import.
  if (!hljs.getLanguage(name)) hljs.registerLanguage(name, family[name])
  return true
}
