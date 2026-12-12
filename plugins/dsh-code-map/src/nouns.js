/**
 * Noun extraction for the file search index.
 *
 * Identifiers, comments, and string literals are split into lowercase words so
 * `findFilesByNouns` can rank files without a full-text engine. Keywords and
 * common stop words are filtered; counts are per file.
 */

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'can', 'do', 'does', 'for', 'from',
  'has', 'have', 'if', 'in', 'into', 'is', 'it', 'its', 'may', 'not', 'of', 'on', 'or', 'should',
  'so', 'than', 'that', 'the', 'their', 'then', 'there', 'these', 'this', 'to', 'was', 'were',
  'when', 'where', 'which', 'while', 'will', 'with', 'you', 'your',
  'const', 'let', 'var', 'function', 'class', 'interface', 'type', 'enum', 'return', 'import',
  'export', 'default', 'public', 'private', 'protected', 'static', 'readonly', 'async', 'await',
  'new', 'void', 'string', 'number', 'boolean', 'any', 'unknown', 'null', 'undefined', 'true',
  'false', 'def', 'self', 'none', 'elif', 'else', 'try', 'except', 'finally', 'raise', 'pass',
  'func', 'struct', 'impl', 'pub', 'use', 'mod', 'mut', 'match', 'fn', 'let', 'package', 'end',
  'module', 'require', 'include', 'val', 'fun', 'object', 'private', 'internal', 'override',
])

const COMMENT_TYPES = new Set(['comment', 'line_comment', 'block_comment', 'documentation_comment'])
const STRING_TYPES = new Set([
  'string',
  'string_literal',
  'template_string',
  'string_content',
  'raw_string_literal',
  'interpreted_string_literal',
  'char_literal',
  'symbol',
])
const IDENTIFIER_TYPES = new Set([
  'identifier',
  'property_identifier',
  'field_identifier',
  'type_identifier',
  'shorthand_property_identifier',
  'constant',
  'name',
  'word',
])

/** @param {any} node tree-sitter node. */
function children(node) {
  const out = []
  for (let index = 0; index < node.childCount; index++) {
    const child = node.child(index)
    if (child !== null) out.push(child)
  }
  return out
}

/**
 * Split text into candidate nouns.
 * @param {string} text Raw text.
 * @returns {string[]} Lowercase words.
 */
export function splitNouns(text) {
  const out = []
  for (const chunk of text.split(/[^A-Za-z0-9_]+/)) {
    if (chunk === '') continue
    for (const part of chunk.split(/_+/)) {
      if (part === '') continue
      const camel = part.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      for (const word of camel.split(/\s+/)) {
        const lower = word.toLowerCase()
        if (lower.length < 2 || /^\d+$/.test(lower)) continue
        if (STOP_WORDS.has(lower)) continue
        out.push(lower)
      }
    }
  }
  return out
}

/**
 * Extract per-file noun counts from one syntax tree.
 * @param {any} root Root node.
 * @param {string} filePath Workspace-relative path.
 * @param {{maxNouns?: number}} [options] Limits.
 * @returns {{noun: string, count: number}[]} Noun counts.
 */
export function extractNouns(root, filePath, options = {}) {
  const maxNouns = options.maxNouns ?? 400
  const counts = new Map()
  const add = text => {
    for (const noun of splitNouns(text)) counts.set(noun, (counts.get(noun) ?? 0) + 1)
  }
  const walk = node => {
    if (counts.size >= maxNouns) return
    if (IDENTIFIER_TYPES.has(node.type) || COMMENT_TYPES.has(node.type) || STRING_TYPES.has(node.type)) {
      add(node.text)
      if (COMMENT_TYPES.has(node.type) || STRING_TYPES.has(node.type)) return
    }
    for (const child of children(node)) walk(child)
  }
  walk(root)
  add(filePath.split('/').pop() ?? '')
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, maxNouns)
    .map(([noun, count]) => ({ noun, count }))
}
