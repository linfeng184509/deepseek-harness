/**
 * SVG rendering for a goal graph.
 *
 * The Mermaid form is text a model can read or paste into a Mermaid viewer; this
 * renderer produces an actual diagram file a user can open or preview. Layout is
 * deterministic: roles, carrier files, methods, and interactions become four
 * columns, with carrier, declaration, implementation, and dependency edges.
 * No external dependency and no browser are involved.
 */

const COLUMN_WIDTH = 300
const COLUMN_GAP = 56
const MARGIN = 30
const NODE_GAP = 22
const TITLE_LINE = 17
const SUB_LINE = 14
const NODE_PADDING = 12
const MAX_TITLE_CHARS = 34
const MAX_SUB_CHARS = 42

const CHANGE_COLORS = {
  create: { fill: '#d7f5dd', stroke: '#1a7f37' },
  modify: { fill: '#fff4d6', stroke: '#9a6700' },
  delete: { fill: '#ffd7d5', stroke: '#cf222e' },
}

/**
 * Escape text for XML content and attributes.
 * @param {unknown} value Raw value.
 * @returns {string} Escaped text.
 */
function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Wrap one line into at most `limit` characters per line.
 * @param {string} text Input text.
 * @param {number} limit Characters per line.
 * @returns {string[]} Wrapped lines.
 */
function wrap(text, limit) {
  const words = String(text ?? '').split(/\s+/).filter(word => word !== '')
  if (words.length === 0) return ['']
  const lines = []
  let current = ''
  const push = () => {
    if (current !== '') lines.push(current)
    current = ''
  }
  for (const word of words) {
    if (word.length > limit) {
      push()
      for (let index = 0; index < word.length; index += limit) lines.push(word.slice(index, index + limit))
      continue
    }
    const candidate = current === '' ? word : `${current} ${word}`
    if (candidate.length <= limit) current = candidate
    else {
      push()
      current = word
    }
  }
  push()
  return lines
}

/**
 * Node label lines for one graph entity.
 * @param {string} kind Entity kind.
 * @param {object} entity Graph entity.
 * @returns {{title: string[], sub: string[]}} Label lines.
 */
function labelsFor(kind, entity) {
  if (kind === 'role') {
    return {
      title: wrap(entity.name, MAX_TITLE_CHARS),
      sub: wrap(entity.responsibility ?? '', MAX_SUB_CHARS),
    }
  }
  if (kind === 'file') {
    return { title: wrap(entity.path, MAX_TITLE_CHARS), sub: wrap(entity.change ?? 'modify', MAX_SUB_CHARS) }
  }
  if (kind === 'method') {
    const carrier = entity.carrier === undefined ? '' : `${entity.carrier}.`
    return {
      title: wrap(`${carrier}${entity.name}()`, MAX_TITLE_CHARS),
      sub: wrap(`${entity.input ?? '?'} -> ${entity.output ?? '?'}`, MAX_SUB_CHARS),
    }
  }
  return { title: wrap(entity.name, MAX_TITLE_CHARS), sub: wrap(entity.data ?? '', MAX_SUB_CHARS) }
}

/**
 * Measure one node box.
 * @param {{title: string[], sub: string[]}} labels Label lines.
 * @returns {{width: number, height: number, title: string[], sub: string[]}} Box size.
 */
function measure(labels) {
  const height = NODE_PADDING * 2 + labels.title.length * TITLE_LINE + labels.sub.length * SUB_LINE
  return { width: COLUMN_WIDTH, height, title: labels.title, sub: labels.sub }
}

/**
 * Render a goal graph as a standalone SVG document.
 * @param {object} graph Validated goal graph.
 * @returns {string} SVG document.
 */
export function renderGraphSvg(graph) {
  const columns = [
    { key: 'role', title: 'Roles', items: graph.roles ?? [] },
    { key: 'file', title: 'Files', items: graph.files ?? [] },
    { key: 'method', title: 'Methods', items: graph.methods ?? [] },
    { key: 'interaction', title: 'Interactions', items: graph.interactions ?? [] },
  ]
  const requirement = wrap(graph.requirement ?? '', 120)
  // The header and node grid start below the wrapped requirement line.
  const nodeTop = 24 + (requirement.length - 1) * 31 + 46
  const headerY = nodeTop - 14
  const boxes = new Map()
  const columnX = index => MARGIN + index * (COLUMN_WIDTH + COLUMN_GAP)
  let maxBottom = nodeTop
  for (const [index, column] of columns.entries()) {
    let y = nodeTop
    for (const item of column.items) {
      const box = measure(labelsFor(column.key, item))
      const placed = {
        ...box,
        x: columnX(index),
        y,
        kind: column.key,
        id: item.id,
        change: column.key === 'file' ? (item.change ?? 'modify') : undefined,
      }
      boxes.set(`${column.key}:${item.id}`, placed)
      y += box.height + NODE_GAP
    }
    maxBottom = Math.max(maxBottom, y - NODE_GAP)
  }
  const legendTop = maxBottom + 44
  const width = MARGIN * 2 + columns.length * COLUMN_WIDTH + (columns.length - 1) * COLUMN_GAP
  const height = legendTop + 62
  const lines = []
  lines.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Goal graph">`)
  lines.push('<defs>')
  lines.push('<marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#57606a"/></marker>')
  lines.push('<marker id="arrow-dashed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#8b949e"/></marker>')
  lines.push('</defs>')
  lines.push('<style>')
  lines.push('  .title { font: 600 14px system-ui, -apple-system, "Segoe UI", sans-serif; fill: #1f2328; }')
  lines.push('  .heading { font: 700 13px system-ui, -apple-system, "Segoe UI", sans-serif; fill: #57606a; text-transform: uppercase; letter-spacing: 0.06em; }')
  lines.push('  .node-title { font: 600 12px system-ui, -apple-system, "Segoe UI", sans-serif; fill: #1f2328; }')
  lines.push('  .node-sub { font: 11px ui-monospace, "Cascadia Mono", Consolas, monospace; fill: #57606a; }')
  lines.push('  .edge-label { font: 10px system-ui, -apple-system, "Segoe UI", sans-serif; fill: #6e7781; }')
  lines.push('  .legend { font: 11px system-ui, -apple-system, "Segoe UI", sans-serif; fill: #57606a; }')
  lines.push('</style>')
  lines.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`)
  let requirementY = 24
  for (const line of requirement) {
    lines.push(`<text class="title" x="${MARGIN}" y="${requirementY}">${escapeXml(line)}</text>`)
    requirementY += 31
  }
  for (const [index, column] of columns.entries()) {
    lines.push(`<text class="heading" x="${columnX(index)}" y="${headerY}">${escapeXml(column.title)}</text>`)
  }
  // Node boxes.
  for (const box of boxes.values()) {
    const colors = box.change === undefined
      ? { fill: '#f6f8fa', stroke: '#d0d7de' }
      : CHANGE_COLORS[box.change] ?? CHANGE_COLORS.modify
    lines.push(`<g><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="6" fill="${colors.fill}" stroke="${colors.stroke}" stroke-width="1.2"/>`)
    let textY = box.y + NODE_PADDING + 12
    for (const line of box.title) {
      lines.push(`<text class="node-title" x="${box.x + NODE_PADDING}" y="${textY}">${escapeXml(line)}</text>`)
      textY += TITLE_LINE
    }
    for (const line of box.sub) {
      lines.push(`<text class="node-sub" x="${box.x + NODE_PADDING}" y="${textY}">${escapeXml(line)}</text>`)
      textY += SUB_LINE
    }
    lines.push('</g>')
  }
  const anchor = (kind, id, side) => {
    const box = boxes.get(`${kind}:${id}`)
    if (box === undefined) return undefined
    if (side === 'left') return { x: box.x, y: box.y + box.height / 2 }
    if (side === 'right') return { x: box.x + box.width, y: box.y + box.height / 2 }
    return { x: box.x + box.width / 2, y: side === 'bottom' ? box.y + box.height : box.y }
  }
  const curve = (from, to) => {
    const middle = (from.x + to.x) / 2
    return `M ${from.x} ${from.y} C ${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}`
  }
  const edge = (fromKind, fromId, toKind, toId, label, dashed = false) => {
    const from = anchor(fromKind, fromId, 'right')
    const to = anchor(toKind, toId, 'left')
    if (from === undefined || to === undefined) return
    lines.push(dashed
      ? `<path d="${curve(from, to)}" fill="none" stroke="#8b949e" stroke-width="1.1" stroke-dasharray="5 4" marker-end="url(#arrow-dashed)"/>`
      : `<path d="${curve(from, to)}" fill="none" stroke="#57606a" stroke-width="1.2" marker-end="url(#arrow)"/>`)
    if (label !== undefined && label !== '') {
      lines.push(`<text class="edge-label" x="${(from.x + to.x) / 2}" y="${(from.y + to.y) / 2 - 5}" text-anchor="middle">${escapeXml(label)}</text>`)
    }
  }
  for (const role of graph.roles ?? []) {
    if (role.carrier?.fileId !== undefined) edge('role', role.id, 'file', role.carrier.fileId, 'carrier')
  }
  for (const method of graph.methods ?? []) {
    edge('file', method.fileId, 'method', method.id, 'declares')
    if (method.implements !== undefined) edge('method', method.id, 'interaction', method.implements, 'implements')
  }
  const dependencyEdges = []
  let dependencyIndex = 0
  for (const file of graph.files ?? []) {
    for (const dependency of file.dependsOn ?? []) {
      const from = anchor('file', file.id, 'right')
      const to = anchor('file', dependency, 'right')
      if (from === undefined || to === undefined) continue
      // Route dependencies through a narrow gutter right of the file column so
      // they never cross file boxes; offset lanes keep parallel edges distinct.
      const lane = from.x + 12 + (dependencyIndex++ % 3) * 7
      dependencyEdges.push(`<path d="M ${from.x} ${from.y} H ${lane} V ${to.y} H ${to.x}" fill="none" stroke="#8b949e" stroke-width="1.1" stroke-dasharray="5 4" marker-end="url(#arrow-dashed)"/>`)
    }
  }
  lines.push(...dependencyEdges)
  // Legend.
  let legendX = MARGIN
  for (const [change, colors] of Object.entries(CHANGE_COLORS)) {
    lines.push(`<rect x="${legendX}" y="${legendTop}" width="14" height="14" rx="3" fill="${colors.fill}" stroke="${colors.stroke}"/>`)
    lines.push(`<text class="legend" x="${legendX + 20}" y="${legendTop + 12}">${escapeXml(change)}</text>`)
    legendX += 88
  }
  lines.push(`<text class="legend" x="${legendX + 8}" y="${legendTop + 12}">solid: carrier / declares / implements · dashed: depends on</text>`)
  const counts = [
    `${(graph.roles ?? []).length} roles`,
    `${(graph.files ?? []).length} files`,
    `${(graph.methods ?? []).length} methods`,
    `${(graph.interactions ?? []).length} interactions`,
  ]
  lines.push(`<text class="legend" x="${MARGIN}" y="${legendTop + 38}">${escapeXml(counts.join(' · '))}</text>`)
  lines.push('</svg>')
  return lines.join('\n')
}
