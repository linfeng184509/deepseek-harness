import { promises as fsp } from 'node:fs'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { languageForPath } from './languages.js'
import { disposeDocument, parseDocument } from './document.js'
import { hashText, isIgnored, isInside, normalizeRel, relativePath, resolveInside, toPosix } from './util.js'
import { resolveStateRoot } from './state.js'

const PLUGIN_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)))
const IMPORT_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.json']

/** Per-workspace parser, document cache, and file discovery. */
export class WorkspaceAnalyzer {
  constructor(root, settings) {
    this.root = path.resolve(root)
    this.settings = settings
    this.stateRoot = resolveStateRoot(settings)
    this.docCache = new Map()
    this.warnings = []
  }

  /** Resolve an input path inside the workspace. */
  resolveInput(input) {
    const abs = resolveInside(this.root, input)
    return { abs, rel: normalizeRel(relativePath(this.root, abs)) }
  }

  /** Language id for a workspace-relative path. */
  languageFor(rel) {
    return languageForPath(rel)
  }

  /** Whether a relative path is a file. */
  async isFile(rel) {
    try {
      return (await fsp.stat(path.join(this.root, rel))).isFile()
    } catch {
      return false
    }
  }

  /** Whether a relative path is a directory. */
  async isDirectory(rel) {
    try {
      return (await fsp.stat(path.join(this.root, rel))).isDirectory()
    } catch {
      return false
    }
  }

  /** Read a workspace file as UTF-8, enforcing maxFileBytes. */
  async readText(rel) {
    const abs = path.join(this.root, rel)
    const stat = await fsp.stat(abs)
    if (!stat.isFile()) throw new Error(`Not a file: ${rel}`)
    if (stat.size > this.settings.maxFileBytes) {
      const error = new Error(`File is larger than maxFileBytes (${this.settings.maxFileBytes}): ${rel}`)
      error.code = 'TOO_LARGE'
      throw error
    }
    return await fsp.readFile(abs, 'utf8')
  }

  /** Parse a file through the cache. */
  async getDocument(rel) {
    const normalized = normalizeRel(rel)
    const languageId = this.languageFor(normalized)
    if (languageId === undefined) throw new Error(`Unsupported language: ${normalized}`)
    const text = await this.readText(normalized)
    const hash = hashText(text)
    const cached = this.docCache.get(normalized)
    if (cached !== undefined && cached.hash === hash) {
      this.docCache.delete(normalized)
      this.docCache.set(normalized, cached)
      return cached.doc
    }
    let doc
    try {
      doc = await parseDocument(normalized, text, languageId, {
        oldDoc: cached?.doc,
        incremental: this.settings.incremental,
      })
    } catch (error) {
      if (cached !== undefined) {
        this.docCache.delete(normalized)
        disposeDocument(cached.doc)
      }
      throw error
    }
    if (cached !== undefined) {
      this.docCache.delete(normalized)
      disposeDocument(cached.doc)
    }
    this.docCache.set(normalized, { hash, doc })
    while (this.docCache.size > this.settings.cacheSize) {
      const [oldestKey, oldest] = this.docCache.entries().next().value
      this.docCache.delete(oldestKey)
      disposeDocument(oldest.doc)
    }
    return doc
  }

  /** Parse an unsaved text for one file without caching it. */
  async parseText(rel, text) {
    const normalized = normalizeRel(rel)
    const languageId = this.languageFor(normalized)
    if (languageId === undefined) throw new Error(`Unsupported language: ${normalized}`)
    return await parseDocument(normalized, text, languageId)
  }

  /** Invalidate one cached document (or all). */
  invalidate(rel) {
    if (rel === undefined || rel === '') {
      for (const cached of this.docCache.values()) disposeDocument(cached.doc)
      this.docCache.clear()
      return
    }
    const normalized = normalizeRel(rel)
    const cached = this.docCache.get(normalized)
    if (cached !== undefined) {
      disposeDocument(cached.doc)
      this.docCache.delete(normalized)
    }
  }

  /** Discover workspace files, bounded by maxFiles. */
  async listFiles(scope) {
    const scopeRel = scope === undefined || scope === null ? '' : normalizeRel(scope)
    const scopeAbs = scopeRel === '' ? this.root : path.join(this.root, scopeRel)
    if (!isInside(this.root, scopeAbs)) throw new Error(`Scope escapes the workspace: ${scope}`)
    try {
      const stat = await fsp.stat(scopeAbs)
      if (stat.isFile()) return { files: [relativePath(this.root, scopeAbs)], truncated: false }
    } catch {
      return { files: [], truncated: false }
    }
    const files = []
    let truncated = false
    const walk = async directory => {
      if (truncated) return
      let entries
      try {
        entries = await fsp.readdir(directory, { withFileTypes: true })
      } catch {
        return
      }
      entries.sort((a, b) => a.name.localeCompare(b.name))
      for (const entry of entries) {
        if (truncated) return
        const abs = path.join(directory, entry.name)
        if (entry.isSymbolicLink()) continue
        if (abs === PLUGIN_ROOT || abs.startsWith(PLUGIN_ROOT + path.sep)) continue
        if (entry.isDirectory()) {
          if (isIgnored(entry.name, this.settings.excludes)) continue
          await walk(abs)
          continue
        }
        if (!entry.isFile()) continue
        const rel = relativePath(this.root, abs)
        if (isIgnored(rel, this.settings.excludes)) continue
        files.push(rel)
        if (files.length >= this.settings.maxFiles) {
          truncated = true
          return
        }
      }
    }
    await walk(scopeAbs)
    files.sort()
    return { files, truncated }
  }

  /** Resolve a relative JS/TS import to a workspace file. */
  resolveImport(fromRel, specifier) {
    if (typeof specifier !== 'string' || !specifier.startsWith('.')) return undefined
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(normalizeRel(fromRel)), specifier))
    const candidates = [base, ...IMPORT_EXTENSIONS.map(extension => base + extension)]
    for (const extension of IMPORT_EXTENSIONS) candidates.push(path.posix.join(base, 'index' + extension))
    for (const candidate of candidates) {
      const abs = path.join(this.root, candidate)
      if (!isInside(this.root, abs)) continue
      try {
        if (existsSync(abs) && statSync(abs).isFile()) return normalizeRel(toPosix(candidate))
      } catch {
        // Try the next candidate.
      }
    }
    return undefined
  }

  /** Dispose cached trees and resources. */
  dispose() {
    for (const cached of this.docCache.values()) disposeDocument(cached.doc)
    this.docCache.clear()
  }
}
