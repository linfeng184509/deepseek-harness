/**
 * Thin tree-sitter runtime wrapper over the vendored web-tree-sitter build.
 *
 * `web-tree-sitter` is loaded from `vendor/` rather than a package dependency
 * so installation stays a plain directory link with no package-manager run.
 * Grammars load lazily from `vendor/parsers` and are cached per asset.
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { Edit, Parser, Language } from '../vendor/web-tree-sitter.js'

const parserDir = new URL('../vendor/parsers/', import.meta.url)

/** @type {Promise<void> | undefined} */
let initPromise
/** @type {Map<string, Promise<Language>>} */
const languageCache = new Map()
/** @type {Map<string, Parser>} */
const parserCache = new Map()

/**
 * Initialize the tree-sitter wasm runtime once.
 * @returns {Promise<void>} Resolves when a parser can be created.
 */
export function initTreeSitter() {
  initPromise ??= Parser.init()
  return initPromise
}

/**
 * Load one grammar, caching by asset file name.
 * @param {string} asset Grammar file name under `vendor/parsers`.
 * @returns {Promise<Language>} The loaded grammar.
 */
export function loadLanguage(asset) {
  let pending = languageCache.get(asset)
  if (pending === undefined) {
    pending = (async () => {
      const bytes = await readFile(fileURLToPath(new URL(asset, parserDir)))
      return Language.load(bytes)
    })()
    languageCache.set(asset, pending)
  }
  return pending
}

/**
 * Parse one source text with its grammar, optionally reusing an edited tree.
 *
 * Parsing is synchronous once the grammar is loaded, so one parser per
 * language is reused without a lock. The caller owns the returned tree.
 * @param {import('./languages.js').LanguageSpec} language Language registry entry.
 * @param {string} text Source text.
 * @param {import('../vendor/web-tree-sitter.js').Tree | null} [oldTree] Edited previous tree for incremental parse.
 * @returns {Promise<import('../vendor/web-tree-sitter.js').Tree>} The syntax tree.
 */
export async function parseSource(language, text, oldTree = null) {
  await initTreeSitter()
  const grammar = await loadLanguage(language.asset)
  let parser = parserCache.get(language.id)
  if (parser === undefined) {
    parser = new Parser()
    parser.setLanguage(grammar)
    parserCache.set(language.id, parser)
  }
  const tree = parser.parse(text, oldTree)
  if (tree === null) {
    throw new Error(`code-map: failed to parse ${language.id} source`)
  }
  return tree
}

/**
 * Compute one tree-sitter edit between two texts using JS string indices.
 * @param {string} oldText Previous source text.
 * @param {string} newText New source text.
 * @returns {Edit} Edit to apply to the old tree.
 */
export function computeEdit(oldText, newText) {
  const oldLength = oldText.length
  const newLength = newText.length
  let prefix = 0
  while (prefix < oldLength && prefix < newLength && oldText[prefix] === newText[prefix]) prefix++
  let suffix = 0
  while (
    suffix < oldLength - prefix
    && suffix < newLength - prefix
    && oldText[oldLength - 1 - suffix] === newText[newLength - 1 - suffix]
  ) suffix++
  return new Edit({
    startIndex: prefix,
    oldEndIndex: oldLength - suffix,
    newEndIndex: newLength - suffix,
    startPosition: positionAt(oldText, prefix),
    oldEndPosition: positionAt(oldText, oldLength - suffix),
    newEndPosition: positionAt(newText, newLength - suffix),
  })
}

/**
 * Compute the zero-based row and column of one string index.
 * @param {string} text Source text.
 * @param {number} index String index.
 * @returns {{row: number, column: number}} Position.
 */
function positionAt(text, index) {
  let row = 0
  let column = 0
  for (let cursor = 0; cursor < index; cursor++) {
    if (text[cursor] === '\n') {
      row++
      column = 0
    } else {
      column++
    }
  }
  return { row, column }
}

/**
 * Release every cached parser and grammar. Used by tests and plugin unload.
 * @returns {void}
 */
export function disposeTreeSitter() {
  for (const parser of parserCache.values()) parser.delete()
  parserCache.clear()
  languageCache.clear()
  initPromise = undefined
}
