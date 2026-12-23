import { Query } from '../vendor/web-tree-sitter.js'
import { loadLanguage } from './runtime.js'
import { allDocs } from './document.js'
import { rangeFromIndices } from './position.js'
import { clip } from './util.js'

const queryCache = new Map()

/** Query-time cancellation signal. */
export class QueryTimeoutError extends Error {
  constructor() {
    super('Query timed out')
    this.name = 'QueryTimeoutError'
  }
}

/** Compile and cache one SCM query per language. */
export async function compileQuery(languageId, source) {
  const key = languageId + '\u0000' + source
  let query = queryCache.get(key)
  if (query !== undefined) return query
  const language = await loadLanguage(languageId)
  try {
    query = new Query(language, source)
  } catch (error) {
    throw new Error(`Invalid query for ${languageId}: ${error?.message ?? String(error)}`)
  }
  queryCache.set(key, query)
  return query
}

/** Run a query over the host and injected documents. */
export async function runQuery(doc, options) {
  const {
    querySource,
    languageId,
    languageIds,
    capture,
    matchLimit = 200,
    maxResults = 500,
    maxStartDepth,
    timeoutMs = 2000,
  } = options
  const wanted = languageIds ?? (languageId === undefined ? undefined : [languageId])
  const targets = allDocs(doc).filter(target => wanted === undefined || wanted.includes(target.languageId))
  const matches = []
  let timedOut = false
  let truncated = false
  for (const target of targets) {
    const query = await compileQuery(target.languageId, querySource)
    const queryOptions = { matchLimit }
    if (maxStartDepth !== undefined) queryOptions.maxStartDepth = maxStartDepth
    const deadline = Date.now() + timeoutMs
    queryOptions.progressCallback = () => {
      if (Date.now() > deadline) throw new QueryTimeoutError()
    }
    let raw
    try {
      raw = query.matches(target.tree.rootNode, queryOptions)
    } catch (error) {
      if (error instanceof QueryTimeoutError) {
        timedOut = true
        break
      }
      throw error
    }
    for (const match of raw) {
      if (capture !== undefined && !match.captures.some(item => item.name === capture)) continue
      if (match.captures.length === 0) continue
      let start = Infinity
      let end = -Infinity
      const captures = []
      for (const item of match.captures) {
        const absStart = target.baseIndex + item.node.startIndex
        const absEnd = target.baseIndex + item.node.endIndex
        start = Math.min(start, absStart)
        end = Math.max(end, absEnd)
        captures.push({
          name: item.name,
          text: clip(item.node.text, 500),
          range: rangeFromIndices(doc, absStart, absEnd),
        })
      }
      if (start === Infinity) continue
      matches.push({
        languageId: target.languageId,
        injected: target !== doc.host,
        range: rangeFromIndices(doc, start, end),
        captures,
        text: clip(doc.text.slice(start, end), 500),
      })
      if (matches.length >= maxResults) {
        truncated = true
        break
      }
    }
    if (truncated) break
    if (raw.length >= matchLimit) truncated = true
  }
  matches.sort((a, b) => a.range.startIndex - b.range.startIndex || a.range.endIndex - b.range.endIndex)
  return { matches, truncated, timedOut }
}

/** Release all compiled queries (plugin unload). */
export function disposeQueryCache() {
  for (const query of queryCache.values()) {
    try { query.delete() } catch { /* already disposed */ }
  }
  queryCache.clear()
}
