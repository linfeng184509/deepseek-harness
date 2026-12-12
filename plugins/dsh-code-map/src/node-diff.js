/**
 * Symbol-level AST diff between two versions of one file.
 *
 * Symbols align by stable id (file, kind, name, parent, signature), so a body
 * edit keeps its id and a signature or rename produces an added/removed pair.
 * Unmatched pairs with the same kind and signature become `renamed` when their
 * lines are close; otherwise they are `added` and `removed`.
 */

/**
 * Compare the symbols of two file versions.
 * @param {object[]} before Baseline symbols.
 * @param {object[]} after Current symbols.
 * @returns {{entries: object[], summary: object}} Diff report.
 */
export function diffSymbols(before, after) {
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
    if (!sameDetail) {
      entries.push(entry('modified', next, symbol.detail, next.detail))
    } else if (lineDelta > 5) {
      entries.push(entry('moved', next, symbol.detail, next.detail))
    } else {
      entries.push(entry('unchanged', next, symbol.detail, next.detail))
    }
  }
  for (const [id, symbol] of afterById) {
    if (beforeById.has(id)) continue
    added.push(symbol)
  }
  const renamedPairs = []
  for (const missing of [...removed]) {
    const match = added.find(candidate =>
      candidate.kind === missing.kind
      && (candidate.detail ?? '') === (missing.detail ?? '')
      && Math.abs(candidate.range.start.line - missing.range.start.line) <= 5)
    if (match === undefined) continue
    renamedPairs.push({ missing, match })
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
 * @param {string | undefined} beforeText Baseline detail.
 * @param {string | undefined} afterText Current detail.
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
