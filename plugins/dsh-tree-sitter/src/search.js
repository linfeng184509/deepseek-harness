import { getPatterns } from './patterns.js'
import { runQuery } from './query.js'
import { clip } from './util.js'

function fileMayContainLanguage(fileLanguage, targetLanguages) {
  if (targetLanguages.includes(fileLanguage)) return true
  if ((fileLanguage === 'vue' || fileLanguage === 'html') && targetLanguages.some(language => ['typescript', 'tsx', 'javascript', 'css'].includes(language))) return true
  if (fileLanguage === 'markdown' && targetLanguages.length > 0) return true
  return false
}

/** Search one file or a directory with a pattern id or an SCM query. */
export async function searchWorkspace(analyzer, options) {
  const resolved = analyzer.resolveInput(options.filePath)
  const isFile = await analyzer.isFile(resolved.rel)
  let files
  let truncated = false
  if (isFile) files = [resolved.rel]
  else {
    const listing = await analyzer.listFiles(resolved.rel)
    files = listing.files
    truncated = listing.truncated
  }
  let pattern
  if (options.pattern !== undefined) {
    const patterns = await getPatterns(analyzer)
    pattern = patterns.find(item => item.id === options.pattern)
    if (pattern === undefined) throw new Error(`Unknown pattern: ${options.pattern}`)
  } else if (typeof options.query !== 'string' || options.query.trim() === '') {
    throw new Error('search needs pattern or query')
  }
  const limit = Math.max(1, Math.min(options.limit ?? analyzer.settings.searchLimit, 1000))
  const matches = []
  let scanned = 0
  for (const file of files) {
    if (matches.length >= limit) {
      truncated = true
      break
    }
    const fileLanguage = analyzer.languageFor(file)
    if (fileLanguage === undefined) continue
    const targetLanguages = pattern !== undefined ? pattern.languages : (options.language === undefined ? [fileLanguage] : [options.language])
    if (!fileMayContainLanguage(fileLanguage, targetLanguages)) continue
    let doc
    try {
      doc = await analyzer.getDocument(file)
    } catch {
      continue
    }
    scanned++
    try {
      const result = await runQuery(doc, {
        querySource: pattern !== undefined ? pattern.query : options.query,
        languageIds: options.language === undefined ? targetLanguages : [options.language],
        capture: options.capture,
        maxResults: limit - matches.length,
        timeoutMs: analyzer.settings.queryTimeoutMs,
      })
      for (const match of result.matches) {
        matches.push({ file, ...match })
        if (matches.length >= limit) {
          truncated = true
          break
        }
      }
      if (result.timedOut) truncated = true
    } catch (error) {
      if (files.length === 1) throw error
    }
  }
  return { matches, scanned, truncated }
}

/** Format search matches. */
export function formatSearch(result) {
  const lines = [`Matches: ${result.matches.length} (scanned ${result.scanned} files${result.truncated ? ', truncated' : ''})`]
  for (const match of result.matches) {
    const location = `${match.file}:${match.range.startLine}:${match.range.startColumn}`
    const language = match.injected ? `${match.languageId} injected` : match.languageId
    const captures = match.captures.map(capture => `${capture.name}=${clip(capture.text.replace(/\s+/g, ' '), 80)}`).join(', ')
    lines.push(`- ${location} [${language}] ${captures}`)
  }
  if (result.truncated) lines.push('(truncated; narrow the path or raise limit)')
  return lines.join('\n')
}
