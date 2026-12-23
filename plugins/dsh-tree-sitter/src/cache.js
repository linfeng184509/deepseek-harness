import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './util.js'
import { workspaceKey } from './state.js'
import { parserFingerprint } from './runtime.js'

const CACHE_VERSION = 1

function cacheFile(analyzer) {
  return path.join(analyzer.stateRoot, workspaceKey(analyzer.root), 'analysis-cache.json')
}

function emptyCache() {
  return { version: CACHE_VERSION, fingerprint: parserFingerprint(), updatedAt: null, files: {} }
}

/** Load the persistent AST-analysis cache for a workspace. */
export async function loadAnalysisCache(analyzer) {
  const data = await readJson(cacheFile(analyzer))
  if (data === null || typeof data !== 'object' || data.version !== CACHE_VERSION || data.fingerprint !== parserFingerprint() || typeof data.files !== 'object') {
    return emptyCache()
  }
  return data
}

/** Save the persistent AST-analysis cache. */
export async function saveAnalysisCache(analyzer, cache) {
  cache.version = CACHE_VERSION
  cache.fingerprint = parserFingerprint()
  cache.updatedAt = new Date().toISOString()
  await writeJsonAtomic(cacheFile(analyzer), cache)
}

/** Remove the persistent AST-analysis cache. */
export async function clearAnalysisCache(analyzer) {
  await fsp.rm(cacheFile(analyzer), { force: true })
}

/** Cache metadata for the cache tool action. */
export async function analysisCacheStatus(analyzer) {
  const cache = await loadAnalysisCache(analyzer)
  return {
    path: cacheFile(analyzer),
    version: cache.version,
    fingerprint: cache.fingerprint,
    updatedAt: cache.updatedAt,
    entries: Object.keys(cache.files).length,
  }
}
