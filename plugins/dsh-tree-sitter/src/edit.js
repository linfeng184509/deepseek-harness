import { disposeDocument } from './document.js'
import { collectSyntaxDiagnostics } from './diagnostics.js'
import { getPatterns } from './patterns.js'
import { runQuery } from './query.js'
import { clip, walkNamed } from './util.js'

const IDENTIFIER_TYPES = new Set([
  'identifier', 'type_identifier', 'property_identifier', 'shorthand_property_identifier',
  'shorthand_property_identifier_pattern', 'tag_name', 'jsx_identifier', 'attribute_value',
])

function renderReplacement(template, match, targetText) {
  return String(template).replace(/\$\{([A-Za-z_][\w.-]*|\d+)\}|\$([A-Za-z_][\w.-]*|\d+)/g, (whole, braced, plain) => {
    const key = braced ?? plain
    if (key === '0' || key === '&') return match.text
    if (key === '1' && targetText !== undefined) return targetText
    const capture = match.captures.find(item => item.name === key)
    return capture === undefined ? whole : capture.text
  })
}

function applyEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => a.startIndex - b.startIndex || a.endIndex - b.endIndex)
  for (let index = 1; index < sorted.length; index++) {
    if (sorted[index].startIndex < sorted[index - 1].endIndex) {
      throw new Error(`Overlapping edits: ${sorted[index - 1].startIndex}-${sorted[index - 1].endIndex} and ${sorted[index].startIndex}-${sorted[index].endIndex}`)
    }
  }
  let result = text
  for (const edit of [...sorted].reverse()) {
    result = result.slice(0, edit.startIndex) + edit.replacement + result.slice(edit.endIndex)
  }
  return result
}

async function previewResult(analyzer, rel, original, edits) {
  const afterText = applyEdits(original, edits)
  let afterDoc
  let diagnostics = []
  try {
    afterDoc = await analyzer.parseText(rel, afterText)
    diagnostics = collectSyntaxDiagnostics(afterDoc)
  } finally {
    if (afterDoc !== undefined) disposeDocument(afterDoc)
  }
  return {
    file: rel,
    edits: [...edits].sort((a, b) => a.startIndex - b.startIndex),
    diff: unifiedDiff(original, afterText),
    diagnostics,
    valid: diagnostics.length === 0,
    afterText,
  }
}

/** Preview a query-based rewrite. Never writes files. */
export async function rewritePreview(analyzer, options) {
  const resolved = analyzer.resolveInput(options.filePath)
  const doc = await analyzer.getDocument(resolved.rel)
  let querySource = options.query
  let languageIds
  if (options.pattern !== undefined) {
    const patterns = await getPatterns(analyzer)
    const pattern = patterns.find(item => item.id === options.pattern)
    if (pattern === undefined) throw new Error(`Unknown pattern: ${options.pattern}`)
    querySource = pattern.query
    languageIds = options.language === undefined ? pattern.languages : [options.language]
  } else if (typeof querySource === 'string') {
    languageIds = options.language === undefined ? [doc.languageId] : [options.language]
  } else {
    throw new Error('rewrite needs pattern or query')
  }
  if (typeof options.replacement !== 'string') throw new Error('replacement is required')
  const result = await runQuery(doc, {
    querySource,
    languageIds,
    capture: options.capture,
    maxResults: options.limit ?? 200,
    timeoutMs: analyzer.settings.queryTimeoutMs,
  })
  const edits = []
  for (const match of result.matches) {
    const targets = options.capture === undefined
      ? [match.range]
      : match.captures.filter(item => item.name === options.capture).map(item => item.range)
    for (const range of targets) {
      const targetText = doc.text.slice(range.startIndex, range.endIndex)
      edits.push({
        startIndex: range.startIndex,
        endIndex: range.endIndex,
        replacement: renderReplacement(options.replacement, match, targetText),
      })
    }
  }
  return {
    ...(await previewResult(analyzer, resolved.rel, doc.text, edits)),
    matched: result.matches.length,
    truncated: result.truncated,
    timedOut: result.timedOut,
  }
}

/** Preview a syntactic rename. Never writes files. */
export async function renamePreview(analyzer, options) {
  const resolved = analyzer.resolveInput(options.filePath)
  if (typeof options.symbol !== 'string' || options.symbol === '') throw new Error('symbol is required')
  if (typeof options.newName !== 'string' || !/^[A-Za-z_$][A-Za-z0-9_$-]*$/.test(options.newName)) {
    throw new Error('new_name must be a valid identifier-like name')
  }
  const doc = await analyzer.getDocument(resolved.rel)
  const edits = []
  const seen = new Set()
  for (const target of [doc.host, ...doc.virtualDocs]) {
    walkNamed(target.tree.rootNode, node => {
      if (!IDENTIFIER_TYPES.has(node.type) || node.text !== options.symbol) return
      const startIndex = target.baseIndex + node.startIndex
      const endIndex = target.baseIndex + node.endIndex
      const key = `${startIndex}:${endIndex}`
      if (seen.has(key)) return
      seen.add(key)
      edits.push({ startIndex, endIndex, replacement: options.newName })
    })
  }
  return {
    ...(await previewResult(analyzer, resolved.rel, doc.text, edits)),
    matched: edits.length,
    note: 'rename is syntactic and name-based; review the diff for shadowing, strings, comments, and dynamic references',
  }
}

/** Compact line diff with hunks and 3 lines of context. */
export function unifiedDiff(before, after) {
  if (before === after) return ''
  const a = before.split('\n')
  const b = after.split('\n')
  if (a.length * b.length > 4_000_000) return '(diff omitted: file too large; use the edits list)'
  const n = a.length
  const m = b.length
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  let aLine = 1
  let bLine = 1
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: ' ', text: a[i], aLine, bLine })
      i++
      j++
      aLine++
      bLine++
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      ops.push({ type: '-', text: a[i], aLine, bLine })
      i++
      aLine++
    } else {
      ops.push({ type: '+', text: b[j], aLine, bLine })
      j++
      bLine++
    }
  }
  while (i < n) {
    ops.push({ type: '-', text: a[i], aLine, bLine })
    i++
    aLine++
  }
  while (j < m) {
    ops.push({ type: '+', text: b[j], aLine, bLine })
    j++
    bLine++
  }
  const changed = []
  for (let index = 0; index < ops.length; index++) {
    if (ops[index].type !== ' ') changed.push(index)
  }
  if (changed.length === 0) return ''
  const groups = []
  let start = Math.max(0, changed[0] - 3)
  let end = Math.min(ops.length, changed[0] + 4)
  for (let index = 1; index < changed.length; index++) {
    const nextStart = Math.max(0, changed[index] - 3)
    const nextEnd = Math.min(ops.length, changed[index] + 4)
    if (nextStart <= end) end = Math.max(end, nextEnd)
    else {
      groups.push([start, end])
      start = nextStart
      end = nextEnd
    }
  }
  groups.push([start, end])
  const lines = []
  for (const [from, to] of groups) {
    const slice = ops.slice(from, to)
    const oldStart = slice[0].aLine
    const newStart = slice[0].bLine
    const oldCount = slice.filter(op => op.type !== '+').length
    const newCount = slice.filter(op => op.type !== '-').length
    lines.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`)
    for (const op of slice) lines.push(`${op.type}${op.text}`)
  }
  return lines.join('\n')
}

/** Format an edit preview. */
export function formatEditPreview(preview) {
  const lines = [
    `File: ${preview.file}`,
    `Matched: ${preview.matched}; edits: ${preview.edits.length}; valid: ${preview.valid}`,
  ]
  if (preview.note !== undefined) lines.push(`Note: ${preview.note}`)
  if (preview.truncated) lines.push('Query results were truncated.')
  if (preview.timedOut) lines.push('Query timed out.')
  lines.push('Diff:')
  lines.push(preview.diff === '' ? '(no changes)' : preview.diff)
  if (preview.diagnostics.length > 0) {
    lines.push('Diagnostics after rewrite:')
    for (const diagnostic of preview.diagnostics.slice(0, 20)) {
      lines.push(`- ${diagnostic.range.startLine}:${diagnostic.range.startColumn} ${diagnostic.message}`)
    }
  }
  lines.push('No files were written. Apply the change with the standard edit tool.')
  return lines.join('\n')
}
