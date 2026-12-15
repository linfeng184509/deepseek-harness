/**
 * Self-contained SVG business-process diagram for the Word export. The Web
 * panel draws its own live SVG; this module renders a static, print-friendly
 * version with lanes as columns and the flow running top to bottom, so a wide
 * horizontal model still fits a landscape Word page with readable labels.
 */

const FONT = 'Microsoft YaHei, SimSun, sans-serif'
const PLATFORM_PALETTE = [
  '#2f7ae5', '#0f9d76', '#c07a1a', '#c2410c', '#7c5cf0', '#0e7490',
  '#be185d', '#4d7c0f', '#6d28d9', '#b45309', '#0369a1', '#475569',
]
const PLATFORM_KIND_LABELS = {
  'third-party': '第三方系统',
  'internal-system': '内部系统',
  offline: '线下',
  'pc-browser': 'PC 浏览器',
  mobile: '手机移动端',
  pda: '工业 PDA',
  phone: '电话',
  kiosk: '自助终端',
  wechat: '微信',
  api: 'API',
  other: '其他平台',
}
const NODE_KIND_LABELS = {
  start: '开始', end: '结束', task: '任务', decision: '条件判断', parallel: '并行',
  timer: '定时', message: '消息/事件', subprocess: '子流程',
}
const COL_GAP = 16
const MIN_COL_WIDTH = 190
const ROW_HEIGHT = 70
const HEADER_HEIGHT = 56
const PAD = 20
const SLOT_WIDTH = 176
const SLOT_GAP = 16

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function clip(value, max) {
  const chars = [...String(value ?? '')]
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max - 1).join('')}…`
}

function wrap(value, maxChars) {
  const chars = [...String(value ?? '')]
  if (chars.length <= maxChars) return [chars.join('')]
  const lines = []
  let current = ''
  for (const char of chars) {
    current += char
    if ([...current].length >= maxChars) {
      lines.push(current)
      current = ''
    }
  }
  if (current !== '') lines.push(current)
  return lines
}

function textElement(x, y, value, options = {}) {
  const lines = options.lines ?? [String(value ?? '')]
  const lineHeight = options.lineHeight ?? 12
  const anchor = options.anchor ?? 'start'
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${options.size ?? 11}" fill="${options.fill ?? '#1f2937'}"${options.weight ? ` font-weight="${options.weight}"` : ''}${options.stroke ? ` stroke="${options.stroke}" stroke-width="${options.strokeWidth ?? 2}" paint-order="stroke" stroke-linejoin="round"` : ''} text-anchor="${anchor}">${lines.map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : lineHeight}">${escapeXml(line)}</tspan>`).join('')}</text>`
}

function labelAnchor(points) {
  let best = null
  for (let index = 0; index < points.length - 1; index += 1) {
    const [x1, y1] = points[index]
    const [x2, y2] = points[index + 1]
    const length = Math.hypot(x2 - x1, y2 - y1)
    if (best === null || length > best.length) best = { length, x: (x1 + x2) / 2, y: (y1 + y2) / 2 }
  }
  return best === null ? [0, 0] : [best.x, best.y]
}

function verticalLayout(model, layout) {
  const lanes = layout.lanes ?? []
  const sourceNodes = layout.nodes ?? []
  const nodesByLane = new Map()
  for (const node of sourceNodes) {
    const list = nodesByLane.get(node.lane) ?? []
    list.push(node)
    nodesByLane.set(node.lane, list)
  }
  const laneColumns = []
  let cursorX = PAD
  for (const lane of lanes) {
    const members = nodesByLane.get(lane.key) ?? []
    const counts = new Map()
    for (const node of members) counts.set(node.rank, (counts.get(node.rank) ?? 0) + 1)
    const maxPerRank = Math.max(1, ...counts.values())
    const width = Math.max(MIN_COL_WIDTH, maxPerRank * SLOT_WIDTH + Math.max(0, maxPerRank - 1) * SLOT_GAP + 24)
    laneColumns.push({ lane, x: cursorX, width })
    cursorX += width + COL_GAP
  }
  const width = cursorX - COL_GAP + PAD
  const maxRank = sourceNodes.length === 0 ? 0 : Math.max(...sourceNodes.map(node => node.rank))
  const nodesStartY = PAD + HEADER_HEIGHT + 10
  const laneHeight = HEADER_HEIGHT + 10 + (maxRank + 1) * ROW_HEIGHT
  const height = nodesStartY + (maxRank + 1) * ROW_HEIGHT + PAD

  const geometry = new Map()
  const columnByKey = new Map(laneColumns.map(column => [column.lane.key, column]))
  for (const node of sourceNodes) {
    const column = columnByKey.get(node.lane)
    if (column === undefined) continue
    const members = (nodesByLane.get(node.lane) ?? [])
      .filter(entry => entry.rank === node.rank)
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    const slot = members.findIndex(entry => entry.id === node.id)
    const x = column.x + 12 + slot * (SLOT_WIDTH + SLOT_GAP) + (SLOT_WIDTH - node.width) / 2
    const y = nodesStartY + node.rank * ROW_HEIGHT + (ROW_HEIGHT - node.height) / 2
    geometry.set(node.id, {
      ...node,
      x,
      y,
      centerX: x + node.width / 2,
      centerY: y + node.height / 2,
    })
  }
  return { width, height, lanes: laneColumns, laneHeight, geometry, maxRank }
}

function nodeColor(node, colors) {
  return colors.get(node.platform) ?? '#94a3b8'
}

function renderNode(node, colors) {
  const color = nodeColor(node, colors)
  const name = clip(node.name, 14)
  if (node.kind === 'start' || node.kind === 'end') {
    const radius = node.width / 2
    const cx = node.centerX
    const cy = node.centerY
    const stroke = node.kind === 'start' ? '#0f9d76' : '#c2410c'
    const inner = node.kind === 'end'
      ? `<circle cx="${cx}" cy="${cy}" r="${Math.max(2, radius - 5)}" fill="none" stroke="${stroke}" stroke-width="1.2"/>`
      : ''
    const lines = wrap(name, 10)
    return `<g><circle cx="${cx}" cy="${cy}" r="${radius - 1}" fill="#ffffff" stroke="${stroke}" stroke-width="1.6"/>${inner}${textElement(cx + radius + 6, cy - ((lines.length - 1) * 12) / 2 + 4, '', { lines, size: 11, fill: '#334155' })}</g>`
  }
  if (node.kind === 'decision' || node.kind === 'parallel') {
    const cx = node.centerX
    const cy = node.centerY
    const half = node.width / 2 - 1
    const stroke = node.kind === 'parallel' ? '#2f7ae5' : '#c2410c'
    const plus = node.kind === 'parallel'
      ? `<path d="M${cx - 7} ${cy} H${cx + 7} M${cx} ${cy - 7} V${cy + 7}" stroke="${stroke}" stroke-width="1.6"/>`
      : ''
    const lines = wrap(name, 12)
    return `<g><path d="M${cx} ${cy - half} L${cx + half} ${cy} L${cx} ${cy + half} L${cx - half} ${cy} Z" fill="#ffffff" stroke="${stroke}" stroke-width="1.6"/>${plus}${textElement(cx, cy + half + 14, '', { lines, size: 10, fill: '#334155', anchor: 'middle' })}</g>`
  }
  const subtitle = [node.platformName, node.positionName || node.roleName].filter(Boolean).join(' · ')
  const ruleBadge = node.ruleCount > 0
    ? `<circle cx="${node.x + node.width - 11}" cy="${node.y + 11}" r="7" fill="#2f7ae5"/><text x="${node.x + node.width - 11}" y="${node.y + 14.5}" font-family="${FONT}" font-size="9" font-weight="600" fill="#ffffff" text-anchor="middle">${node.ruleCount}</text>`
    : ''
  const docBadge = node.docCount > 0
    ? `<circle cx="${node.x + node.width - 29}" cy="${node.y + 11}" r="7" fill="#c07a1a"/><text x="${node.x + node.width - 29}" y="${node.y + 14.5}" font-family="${FONT}" font-size="9" font-weight="600" fill="#ffffff" text-anchor="middle">${node.docCount}</text>`
    : ''
  return `<g><rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="7" fill="#ffffff" stroke="${color}" stroke-width="1.6"/><rect x="${node.x}" y="${node.y + 6}" width="4" height="${node.height - 12}" rx="2" fill="${color}"/>${textElement(node.x + 13, node.y + 21, '', { lines: [clip(node.name, 13)], size: 11, fill: '#111827', weight: 500 })}${textElement(node.x + 13, node.y + 37, '', { lines: [clip(subtitle, 22)], size: 9, fill: '#64748b' })}${ruleBadge}${docBadge}</g>`
}

/**
 * Render the process diagram as a static SVG image.
 * @param model - normalized process document.
 * @param layout - value from `computeLayout(model)`.
 * @returns SVG text plus its logical width and height in pixels.
 */
export function toDiagramSvg(model, layout) {
  const vertical = verticalLayout(model, layout)
  const platforms = model.platforms ?? []
  const colors = new Map(platforms.map((platform, index) => [platform.id, PLATFORM_PALETTE[index % PLATFORM_PALETTE.length]]))
  const edges = layout.edges ?? []
  const backwardEdges = edges.filter(edge => {
    const from = vertical.geometry.get(edge.from)
    const to = vertical.geometry.get(edge.to)
    return from !== undefined && to !== undefined && to.rank <= from.rank
  })
  const totalWidth = vertical.width + (backwardEdges.length > 0 ? 20 + backwardEdges.length * 14 : 0)
  const outgoing = new Map()
  for (const edge of edges) {
    const list = outgoing.get(edge.from) ?? []
    list.push(edge)
    outgoing.set(edge.from, list)
  }
  const backwardIndex = new Map()
  let backwardCount = 0
  const parts = []
  parts.push(`<rect x="0" y="0" width="${vertical.width}" height="${vertical.height}" fill="#ffffff"/>`)

  for (const column of vertical.lanes) {
    const lane = column.lane
    const lines = wrap(lane.label, 16)
    const tag = lane.kind === 'system' ? 'SYSTEM' : lane.kind === 'position' ? 'DEPT / POS / ROLE' : ''
    parts.push(`<rect x="${column.x}" y="${PAD}" width="${column.width}" height="${vertical.laneHeight}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>`)
    parts.push(textElement(column.x + 10, PAD + 20, '', { lines, size: 10, fill: '#334155', weight: 600, lineHeight: 13 }))
    if (tag !== '') parts.push(textElement(column.x + 10, PAD + 20 + lines.length * 13, '', { lines: [tag], size: 8, fill: '#64748b' }))
  }

  for (const group of layout.groups ?? []) {
    const xs = []
    const ys = []
    for (const nodeId of group.nodeIds ?? []) {
      const node = vertical.geometry.get(nodeId)
      if (node === undefined) continue
      xs.push(node.x, node.x + node.width)
      ys.push(node.y, node.y + node.height)
    }
    if (xs.length === 0) continue
    const minX = Math.min(...xs) - 8
    const maxX = Math.max(...xs) + 8
    const minY = Math.min(...ys) - 8
    const maxY = Math.max(...ys) + 8
    const color = group.kind === 'exception' ? '#c2410c' : '#2f7ae5'
    parts.push(`<rect x="${minX}" y="${minY}" width="${maxX - minX}" height="${maxY - minY}" rx="10" fill="${color}" fill-opacity="0.05" stroke="${color}" stroke-opacity="0.45" stroke-dasharray="6 4"/>`)
    parts.push(textElement(minX + 6, minY - 5, '', { lines: [group.name], size: 9, fill: '#475569' }))
  }

  for (const edge of edges) {
    const from = vertical.geometry.get(edge.from)
    const to = vertical.geometry.get(edge.to)
    if (from === undefined || to === undefined) continue
    const backward = to.rank <= from.rank
    let points
    if (backward) {
      let index = backwardIndex.get(edge.from) ?? 0
      const channel = vertical.width + 10 + backwardCount * 14
      backwardCount += 1
      backwardIndex.set(edge.from, index + 1)
      const startX = from.kind === 'decision' || from.kind === 'parallel' ? from.x + from.width - 1 : from.x + from.width
      const endX = to.kind === 'decision' || to.kind === 'parallel' ? to.x + to.width - 1 : to.x + to.width
      points = [[startX, from.centerY], [channel, from.centerY], [channel, to.centerY], [endX, to.centerY]]
    } else {
      const siblings = outgoing.get(edge.from) ?? [edge]
      const spacing = Math.min(10, from.width / (siblings.length + 1))
      const offset = siblings.length > 1 ? (siblings.indexOf(edge) - (siblings.length - 1) / 2) * spacing : 0
      const gateway = from.kind === 'decision' || from.kind === 'parallel'
      const prefix = []
      let startX
      let startY
      if (gateway) {
        const vertexX = from.centerX
        const vertexY = from.y + from.height - 1
        if (offset === 0) {
          startX = vertexX
          startY = vertexY
        } else {
          prefix.push([vertexX, vertexY])
          startX = vertexX + offset
          startY = vertexY + 10
        }
      } else {
        startX = from.centerX + offset
        startY = from.y + from.height
      }
      const endX = to.centerX
      const endY = to.kind === 'decision' || to.kind === 'parallel' ? to.y + 1 : to.y
      let route
      if (Math.abs(startX - endX) < 0.5) route = [[startX, startY], [endX, endY]]
      else {
        const midY = (startY + endY) / 2
        route = [[startX, startY], [startX, midY], [endX, midY], [endX, endY]]
      }
      points = prefix.length > 0 ? [...prefix, ...route] : route
    }
    parts.push(`<polyline points="${points.map(point => point.join(',')).join(' ')}" fill="none" stroke="#64748b" stroke-width="1.2" marker-end="url(#arrow)"/>`)
    const conditionText = edge.condition || edge.label || ''
    const displayText = edge.isDefault
      ? (conditionText !== '' ? `${conditionText} · 默认分支` : '默认分支')
      : conditionText
    if (displayText !== '') {
      const [anchorX, anchorY] = labelAnchor(points)
      const lines = wrap(displayText, 12)
      parts.push(textElement(anchorX + 4, anchorY - 8 - (lines.length - 1) * 10, '', {
        lines,
        size: 9,
        fill: edge.isDefault ? '#64748b' : '#b45309',
        stroke: '#ffffff',
        strokeWidth: 2.5,
        lineHeight: 10,
      }))
    }
  }

  for (const node of vertical.geometry.values()) parts.push(renderNode(node, colors))

  const legendY = vertical.height + 14
  let legendX = PAD
  let legendRow = 0
  const legendItems = []
  const title = '图例：'
  legendItems.push({ text: title, color: null })
  for (const platform of platforms) {
    legendItems.push({ text: `${platform.name}（${PLATFORM_KIND_LABELS[platform.kind] ?? platform.kind}）`, color: colors.get(platform.id) })
  }
  const legendLines = []
  for (const item of legendItems) {
    const itemWidth = item.color === null ? 44 : 22 + [...item.text].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 10 : 6), 0)
    if (legendX + itemWidth > totalWidth - PAD && legendX > PAD) {
      legendX = PAD
      legendRow += 1
    }
    legendLines.push({ ...item, x: legendX, y: legendY + legendRow * 18 })
    legendX += itemWidth + 8
  }
  const legendHeight = (legendRow + 1) * 18 + 12
  const totalHeight = vertical.height + legendHeight
  for (const item of legendLines) {
    if (item.color !== null) parts.push(`<rect x="${item.x}" y="${item.y - 8}" width="12" height="9" rx="2" fill="${item.color}"/>`)
    parts.push(textElement(item.x + (item.color === null ? 0 : 18), item.y, '', { lines: [item.text], size: 10, fill: '#475569' }))
  }
  parts.unshift(`<rect x="0" y="0" width="${totalWidth}" height="${totalHeight}" fill="#ffffff"/>`)
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${totalHeight}" viewBox="0 0 ${totalWidth} ${totalHeight}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#64748b"/></marker></defs>${parts.join('')}</svg>`,
    width: totalWidth,
    height: totalHeight,
  }
}
