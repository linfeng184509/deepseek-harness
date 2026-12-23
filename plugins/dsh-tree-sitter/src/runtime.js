import { readFile } from 'node:fs/promises'
import { readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Parser, Language } from '../vendor/web-tree-sitter.js'
import { LANGUAGES } from './languages.js'
import { hashText } from './util.js'

let initPromise
const languageCache = new Map()
const parserCache = new Map()

/** Initialize the web-tree-sitter wasm runtime once. */
export function initRuntime() {
  if (initPromise === undefined) {
    initPromise = Parser.init({
      locateFile: name => fileURLToPath(new URL(`../vendor/${name}`, import.meta.url)),
    })
    initPromise.catch(() => {
      initPromise = undefined
    })
  }
  return initPromise
}

/** Load one grammar wasm, caching by language id. */
export async function loadLanguage(languageId) {
  const pack = LANGUAGES[languageId]
  if (pack === undefined) throw new Error(`Unsupported language: ${languageId}`)
  let pending = languageCache.get(languageId)
  if (pending === undefined) {
    pending = (async () => {
      await initRuntime()
      const bytes = await readFile(fileURLToPath(new URL(`../vendor/parsers/${pack.asset}`, import.meta.url)))
      return Language.load(bytes)
    })()
    pending.catch(() => {
      if (languageCache.get(languageId) === pending) languageCache.delete(languageId)
    })
    languageCache.set(languageId, pending)
  }
  return pending
}

/** One parser per language, reused synchronously. */
export async function getParser(languageId) {
  let parser = parserCache.get(languageId)
  if (parser === undefined) {
    const language = await loadLanguage(languageId)
    parser = new Parser()
    parser.setLanguage(language)
    parserCache.set(languageId, parser)
  }
  return parser
}

/** Parse text with a language. The caller owns the returned tree. */
export async function parseText(languageId, text) {
  const parser = await getParser(languageId)
  const tree = parser.parse(text)
  if (tree === null) throw new Error(`tree-sitter could not parse ${languageId}`)
  return tree
}

/** Incrementally parse text using an edited copy of a previous tree. */
export async function parseTextWithOldTree(languageId, text, oldTree) {
  const parser = await getParser(languageId)
  const tree = parser.parse(text, oldTree)
  if (tree === null) throw new Error(`tree-sitter could not incrementally parse ${languageId}`)
  return tree
}

/** Dispose parsers and grammars (plugin unload). */
export function disposeRuntime() {
  for (const parser of parserCache.values()) {
    try { parser.delete() } catch { /* already disposed */ }
  }
  parserCache.clear()
  languageCache.clear()
  initPromise = undefined
}

let fingerprintCache

/** Fingerprint of the vendored grammar set, used to invalidate persistent caches. */
export function parserFingerprint() {
  if (fingerprintCache !== undefined) return fingerprintCache
  const directory = fileURLToPath(new URL('../vendor/parsers/', import.meta.url))
  const parts = []
  try {
    for (const name of readdirSync(directory).filter(entry => entry.endsWith('.wasm')).sort()) {
      try {
        const stat = statSync(path.join(directory, name))
        parts.push(`${name}:${stat.size}`)
      } catch {
        parts.push(`${name}:missing`)
      }
    }
  } catch {
    parts.push('parsers:missing')
  }
  fingerprintCache = hashText(parts.join('|'))
  return fingerprintCache
}
