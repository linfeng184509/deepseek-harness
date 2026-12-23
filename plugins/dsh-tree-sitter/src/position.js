/** Line-start indices for a text. */
export function buildLineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) starts.push(i + 1)
  }
  return starts
}

/** 1-based line/column for a JS string index. */
export function indexToPosition(lineStarts, index) {
  const clamped = Math.max(0, index)
  let low = 0
  let high = lineStarts.length - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    if (lineStarts[mid] <= clamped) low = mid + 1
    else high = mid - 1
  }
  const line = Math.max(0, high)
  return { line: line + 1, column: clamped - lineStarts[line] + 1 }
}

/** JS string index for a 1-based line/column. */
export function positionToIndex(text, lineStarts, line, column) {
  const lineIndex = Math.min(Math.max(1, line), lineStarts.length) - 1
  const start = lineStarts[lineIndex]
  const end = lineIndex + 1 < lineStarts.length ? lineStarts[lineIndex + 1] : text.length
  return Math.min(Math.max(start + Math.max(1, column) - 1, start), end)
}

/** A range with absolute indices and 1-based line/column positions. */
export function rangeFromIndices(doc, start, end) {
  const textLength = doc.text.length
  const s = Math.min(Math.max(0, start), textLength)
  const e = Math.min(Math.max(s, end), textLength)
  const sp = indexToPosition(doc.lineStarts, s)
  const ep = indexToPosition(doc.lineStarts, e)
  return {
    startIndex: s,
    endIndex: e,
    startLine: sp.line,
    startColumn: sp.column,
    endLine: ep.line,
    endColumn: ep.column,
  }
}

/** Format a range as line:column. */
export function formatRange(range) {
  if (range === undefined || range === null) return ''
  return `${range.startLine}:${range.startColumn}`
}
