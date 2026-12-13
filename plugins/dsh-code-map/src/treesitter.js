/**
 * Thin tree-sitter runtime wrapper over the vendored web-tree-sitter build.
 *
 * `web-tree-sitter` is loaded from `vendor/` rather than a package dependency
 * so installation stays a plain directory link with no package-manager run.
 * Grammars load lazily from `vendor/parsers` and are cached per asset.
 */

import { readFile } from 'node:fs/promises'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { Parser, Language } from '../vendor/web-tree-sitter.js'
import { TREE_FORMAT_VERSION } from './tree-serial.js'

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
    // A failed load must not be cached: drop the entry so the next call retries.
    pending.catch(() => {
      if (languageCache.get(asset) === pending) languageCache.delete(asset)
    })
    languageCache.set(asset, pending)
  }
  return pending
}

/**
 * Parse one source text with its grammar.
 *
 * Parsing is synchronous once the grammar is loaded, so one parser per
 * language is reused without a lock. The caller owns the returned tree and
 * must delete it when extraction finishes.
 *
 * Incremental parsing (`tree.edit` + `parser.parse(text, oldTree)`) is
 * deliberately not used: web-tree-sitter 0.26.9 drifts node positions by a
 * line when an edit replaces a large region and non-ASCII text precedes the
 * edit point, even when the edit's byte offsets verify exactly. A full
 * re-parse (~1ms per file) keeps every position correct; unchanged files
 * reuse their cached tree without parsing at all.
 * @param {import('./languages.js').LanguageSpec} language Language registry entry.
 * @param {string} text Source text.
 * @returns {Promise<import('../vendor/web-tree-sitter.js').Tree>} The syntax tree.
 */
export async function parseSource(language, text) {
  await initTreeSitter()
  const grammar = await loadLanguage(language.asset)
  let parser = parserCache.get(language.id)
  if (parser === undefined) {
    parser = new Parser()
    parser.setLanguage(grammar)
    parserCache.set(language.id, parser)
  }
  const tree = parser.parse(text)
  if (tree === null) {
    throw new Error(`code-map: failed to parse ${language.id} source`)
  }
  return tree
}

/**
 * Fingerprint of the grammar set and tree format.
 *
 * Memoized per process: grammars are fixed at runtime, so hashing every wasm
 * once is enough. A change (plugin update, format bump) invalidates stored
 * indexes, matching the reference's parser_set / tree_format gating.
 * @returns {string} Hex fingerprint.
 */
export function parserSetFingerprint() {
  if (fingerprintCache !== undefined) return fingerprintCache
  const hash = createHash('md5')
  hash.update(`tree-format:${TREE_FORMAT_VERSION}`)
  let names
  try {
    names = readdirSync(fileURLToPath(parserDir)).sort()
  } catch {
    names = []
  }
  for (const name of names) {
    if (!name.endsWith('.wasm')) continue
    hash.update(name)
    try {
      hash.update(readFileSync(fileURLToPath(new URL(name, parserDir))))
    } catch {
      hash.update('missing')
    }
  }
  fingerprintCache = hash.digest('hex')
  return fingerprintCache
}

/** @type {string | undefined} */
let fingerprintCache

/**
 * Release every cached parser and grammar. Used by tests and plugin unload.
 * @returns {void}
 */
export function disposeTreeSitter() {
  for (const parser of parserCache.values()) parser.delete()
  parserCache.clear()
  languageCache.clear()
  fingerprintCache = undefined
  initPromise = undefined
}
