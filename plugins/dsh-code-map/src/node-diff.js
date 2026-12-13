/**
 * Symbol-level AST diff between two versions of one file.
 *
 * Symbols align by stable id (file, kind, name, parent, signature), so a body
 * edit keeps its id and a signature or rename produces an added/removed pair.
 * Alignment compares the declared source text (not only the signature), so a
 * body-only change is reported as `modified`. Unmatched pairs with the same
 * kind and signature become `renamed` when their lines are close; otherwise
 * they are `added` and `removed`.
 */

/**
 * Extract the declared text of one symbol from its source.
 * @param {string} source File contents.
 * @param {object} range Symbol range with zero-based line/col.
 * @returns {string} Declared text.
 */
function extractText(source, range) {
  const lines = source.split('\n')
  const start = range.start
  const end = range.end
  if (start.line === end.line) {
    return (lines[start.line] ?? '').slice(start.col, end.col)
  }
  const parts = [(lines[start.line] ?? '').slice(start.col)]
  for (let line = start.line + 1; line < end.line; line++) parts.push(lines[line] ?? '')
  parts.push((lines[end.line] ?? '').slice(0, end.col))
  return parts.join('\n')
}

/**
 * Compare the symbols of two file versions.
 * @param {object[]} before Baseline symbols.
 * @param {object[]} after Current symbols.
 * @param {{beforeSource?: string, afterSource?: string}} [sources] File contents for text comparison.
 * @returns {{entries: object[], summary: object}} Diff report.
 */
export function diffSymbols(before, after, sources = {}) {
  const beforeById = new Map(before.map(symbol => [symbol.id, symbol]))
  const afterById = new Map(after.map(symbol => [symbol.id, symbol]))
  const entries = []
  const removed = []
  const added = []
  for (const [id, symbol] of beforeById) {
    const next = afterById.get(id)
    if (next === undefined) {
      removed.push(symbol)
      continue
    }
    const sameDetail = (symbol.detail ?? '') === (next.detail ?? '')
    const lineDelta = Math.abs(next.range.start.line - symbol.range.start.line)
    // Compare declared text when both sources are available so body-only edits
    // are not reported as unchanged.
    const beforeText = sources.beforeSource === undefined ? symbol.detail : extractText(sources.beforeSource, symbol.range)
    const afterText = sources.afterSource === undefined ? next.detail : extractText(sources.afterSource, next.range)
    const sameText = beforeText === afterText
    if (!sameText) {
      entries.push(entry('modified', next, beforeText, afterText))
    } else if (lineDelta > 5) {
      entries.push(entry('moved', next, beforeText, afterText))
    } else {
      entries.push(entry('unchanged', next, beforeText, afterText))
    }
  }
  for (const [id, symbol] of afterById) {
    if (beforeById.has(id)) continue
    added.push(symbol)
  }
  for (const missing of [...removed]) {
    const match = added.find(candidate =>
      candidate.kind === missing.kind
      && (candidate.detail ?? '') === (missing.detail ?? '')
      && Math.abs(candidate.range.start.line - missing.range.start.line) <= 5)
    if (match === undefined) continue
    removed.splice(removed.indexOf(missing), 1)
    added.splice(added.indexOf(match), 1)
    entries.push(entry('renamed', match, missing.name, match.name))
  }
  for (const symbol of removed) entries.push(entry('removed', symbol, symbol.detail, undefined))
  for (const symbol of added) entries.push(entry('added', symbol, undefined, symbol.detail))
  const summary = { added: 0, removed: 0, modified: 0, moved: 0, renamed: 0, unchanged: 0 }
  for (const item of entries) summary[item.kind]++
  return { entries: entries.sort((left, right) => left.range.start.line - right.range.start.line), summary }
}

/**
 * Build one diff entry.
 * @param {string} kind Diff kind.
 * @param {object} symbol Current or baseline symbol.
 * @param {string | undefined} beforeText Baseline text.
 * @param {string | undefined} afterText Current text.
 * @returns {object} Entry.
 */
function entry(kind, symbol, beforeText, afterText) {
  return {
    kind,
    symbolId: symbol.id,
    name: symbol.name,
    kindOfSymbol: symbol.kind,
    range: symbol.range,
    beforeText,
    afterText,
  }
}
