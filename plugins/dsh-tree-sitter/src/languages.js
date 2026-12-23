/** Built-in language packs. Each pack owns its wasm asset and optional query files. */
export const LANGUAGES = {
  typescript: {
    id: 'typescript',
    label: 'TypeScript',
    extensions: ['.ts', '.mts', '.cts'],
    asset: 'tree-sitter-typescript.wasm',
    tagsQuery: 'typescript/tags.scm',
    localsQuery: 'typescript/locals.scm',
  },
  tsx: {
    id: 'tsx',
    label: 'TSX',
    extensions: ['.tsx'],
    asset: 'tree-sitter-tsx.wasm',
    tagsQuery: 'typescript/tags.scm',
    localsQuery: 'typescript/locals.scm',
  },
  javascript: {
    id: 'javascript',
    label: 'JavaScript',
    extensions: ['.js', '.jsx', '.mjs', '.cjs'],
    asset: 'tree-sitter-javascript.wasm',
    tagsQuery: 'javascript/tags.scm',
    localsQuery: 'javascript/locals.scm',
    injectionsQuery: 'javascript/injections.scm',
  },
  vue: {
    id: 'vue',
    label: 'Vue SFC',
    extensions: ['.vue'],
    asset: 'tree-sitter-vue.wasm',
  },
  html: {
    id: 'html',
    label: 'HTML',
    extensions: ['.html', '.htm'],
    asset: 'tree-sitter-html.wasm',
    injectionsQuery: 'html/injections.scm',
  },
  css: {
    id: 'css',
    label: 'CSS',
    extensions: ['.css'],
    asset: 'tree-sitter-css.wasm',
  },
  markdown: {
    id: 'markdown',
    label: 'Markdown',
    extensions: ['.md', '.markdown'],
    asset: 'tree-sitter-markdown.wasm',
  },
  xml: {
    id: 'xml',
    label: 'XML / BPMN',
    extensions: ['.xml', '.bpmn', '.svg'],
    asset: 'tree-sitter-xml.wasm',
  },
  java: {
    id: 'java',
    label: 'Java',
    extensions: ['.java'],
    asset: 'tree-sitter-java.wasm',
    tagsQuery: 'java/tags.scm',
  },
  python: {
    id: 'python',
    label: 'Python',
    extensions: ['.py', '.pyi'],
    asset: 'tree-sitter-python.wasm',
    tagsQuery: 'python/tags.scm',
  },
  json: {
    id: 'json',
    label: 'JSON',
    extensions: ['.json'],
    asset: 'tree-sitter-json.wasm',
  },
}

/** Extension to language id. */
export const EXTENSION_MAP = new Map()
for (const pack of Object.values(LANGUAGES)) {
  for (const extension of pack.extensions) EXTENSION_MAP.set(extension.toLowerCase(), pack.id)
}

/** Fence language aliases for Markdown injection. */
export const FENCE_LANGUAGE_MAP = new Map([
  ['ts', 'typescript'],
  ['typescript', 'typescript'],
  ['tsx', 'tsx'],
  ['js', 'javascript'],
  ['javascript', 'javascript'],
  ['jsx', 'javascript'],
  ['java', 'java'],
  ['py', 'python'],
  ['python', 'python'],
  ['json', 'json'],
  ['xml', 'xml'],
  ['bpmn', 'xml'],
  ['html', 'html'],
  ['css', 'css'],
  ['vue', 'vue'],
  ['md', 'markdown'],
  ['markdown', 'markdown'],
])

/** Detect the language for a file path. */
export function languageForPath(filePath) {
  const lower = String(filePath).toLowerCase()
  for (const extension of [...EXTENSION_MAP.keys()].sort((a, b) => b.length - a.length)) {
    if (lower.endsWith(extension)) return EXTENSION_MAP.get(extension)
  }
  return undefined
}

/** Get one pack. */
export function getLanguage(languageId) {
  return LANGUAGES[languageId]
}

/** List language packs for the tool. */
export function listLanguages() {
  return Object.values(LANGUAGES).map(pack => ({
    id: pack.id,
    label: pack.label,
    extensions: pack.extensions,
    queries: {
      tags: pack.tagsQuery !== undefined,
      locals: pack.localsQuery !== undefined,
      injections: pack.injectionsQuery !== undefined,
    },
  }))
}
