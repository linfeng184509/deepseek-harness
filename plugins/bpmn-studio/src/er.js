/**
 * ER model helpers: layout, SVG rendering, Mermaid text, and the data
 * dictionary derived from entity fields. The same SVG feeds the panel and the
 * Word export so both views show the same relationship diagram.
 */

const FONT = 'Microsoft YaHei, SimSun, sans-serif'
const BOX_WIDTH = 300
const HEADER_HEIGHT = 36
const ROW_HEIGHT = 20
const BOX_PADDING = 10
const GAP_X = 64
const GAP_Y = 48
const PAD = 28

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

function tableName(entity) {
  return entity.tableName || entity.id
}

function fieldLabel(field) {
  return field.label || field.name || field.id || ''
}

function entityBoxHeight(entity) {
  const rows = Math.max(1, (entity.fields ?? []).length)
  return HEADER_HEIGHT + rows * ROW_HEIGHT + BOX_PADDING
}

/**
 * Arrange entities in a grid and place relationship endpoints on box borders.
 * @param model - normalized process document.
 * @returns diagram geometry and resolved relationship endpoints.
 */
export function computeErLayout(model) {
  const entities = Array.isArray(model.entities) ? model.entities : []
  const relations = Array.isArray(model.relations) ? model.relations : []
  const columns = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(Math.max(1, entities.length)))))
  const boxes = []
  const rowHeights = []
  for (let index = 0; index < entities.length; index += 1) {
    const entity = entities[index]
    const column = index % columns
    const row = Math.floor(index / columns)
    const height = entityBoxHeight(entity)
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, height)
    boxes.push({ entity, column, row, width: BOX_WIDTH, height })
  }
  for (const box of boxes) {
    let y = PAD
    for (let row = 0; row < box.row; row += 1) y += (rowHeights[row] ?? 0) + GAP_Y
    box.x = PAD + box.column * (BOX_WIDTH + GAP_X)
    box.y = y
  }
  const rows = rowHeights.length
  const height = PAD * 2 + rowHeights.reduce((sum, value) => sum + value, 0) + Math.max(0, rows - 1) * GAP_Y
  const width = PAD * 2 + Math.min(columns, Math.max(1, boxes.length)) * BOX_WIDTH + Math.max(0, Math.min(columns, Math.max(1, boxes.length)) - 1) * GAP_X
  const boxById = new Map(boxes.map(box => [box.entity.id, box]))
  const edges = []
  for (const relation of relations) {
    const from = boxById.get(relation.from)
    const to = boxById.get(relation.to)
    if (from === undefined || to === undefined || from === to) continue
    const fromCenter = [from.x + from.width / 2, from.y + from.height / 2]
    const toCenter = [to.x + to.width / 2, to.y + to.height / 2]
    const fromPoint = borderPoint(from, toCenter[0], toCenter[1])
    const toPoint = borderPoint(to, fromCenter[0], fromCenter[1])
    const fromField = from.entity.fields?.find(field => field.id === relation.fromField)
    const toField = to.entity.fields?.find(field => field.id === relation.toField)
    edges.push({
      relation,
      from,
      to,
      fromPoint,
      toPoint,
      label: relation.type,
      detail: [fromField?.name, toField?.name].filter(Boolean).join(' → '),
    })
  }
  return { width: Math.max(width, 620), height: Math.max(height, 240), boxes, edges, columns }
}

function borderPoint(box, towardX, towardY) {
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const dx = towardX - cx
  const dy = towardY - cy
  if (dx === 0 && dy === 0) return [cx, cy]
  const tx = dx === 0 ? Number.POSITIVE_INFINITY : (box.width / 2) / Math.abs(dx)
  const ty = dy === 0 ? Number.POSITIVE_INFINITY : (box.height / 2) / Math.abs(dy)
  const scale = Math.min(tx, ty)
  return [cx + dx * scale, cy + dy * scale]
}

function text(x, y, value, options = {}) {
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${options.size ?? 10}" fill="${options.fill ?? '#1f2937'}"${options.weight ? ` font-weight="${options.weight}"` : ''}${options.anchor ? ` text-anchor="${options.anchor}"` : ''}${options.halo ? ' stroke="#ffffff" stroke-width="2.5" paint-order="stroke" stroke-linejoin="round"' : ''}>${escapeXml(value)}</text>`
}

function renderEntity(box) {
  const entity = box.entity
  const fields = Array.isArray(entity.fields) ? entity.fields : []
  const parts = []
  parts.push(`<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="6" fill="#ffffff" stroke="#94a3b8" stroke-width="1.2"/>`)
  parts.push(`<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${HEADER_HEIGHT}" rx="6" fill="#1F4E79"/>`)
  parts.push(text(box.x + 12, box.y + 23, clip(entity.name, 18), { size: 12, fill: '#ffffff', weight: 600 }))
  parts.push(text(box.x + box.width - 10, box.y + 22, clip(tableName(entity), 18), { size: 9, fill: '#dbeafe', anchor: 'end' }))
  if (fields.length === 0) {
    parts.push(text(box.x + 12, box.y + HEADER_HEIGHT + 16, '（暂无字段）', { size: 10, fill: '#94a3b8' }))
    return parts.join('')
  }
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index]
    const y = box.y + HEADER_HEIGHT + index * ROW_HEIGHT
    if (index % 2 === 1) {
      parts.push(`<rect x="${box.x + 1}" y="${y}" width="${box.width - 2}" height="${ROW_HEIGHT}" fill="#F7F9FC"/>`)
    }
    const badge = field.primaryKey ? 'PK' : field.foreignKey ? 'FK' : ''
    if (badge !== '') {
      parts.push(`<rect x="${box.x + 8}" y="${y + 4}" width="20" height="12" rx="3" fill="${field.primaryKey ? '#c07a1a' : '#2f7ae5'}"/>`)
      parts.push(text(box.x + 18, y + 13, badge, { size: 7, fill: '#ffffff', weight: 600, anchor: 'middle' }))
    }
    parts.push(text(box.x + 32, y + 14, clip(`${field.name} : ${field.type}`, 25), { size: 9, fill: '#1f2937' }))
    parts.push(text(box.x + box.width - 8, y + 14, clip(fieldLabel(field), 13), { size: 8, fill: '#64748b', anchor: 'end' }))
  }
  return parts.join('')
}

function placeholderSvg(message) {
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="160" viewBox="0 0 900 160"><rect width="900" height="160" fill="#ffffff"/><text x="450" y="86" font-family="${FONT}" font-size="14" fill="#94a3b8" text-anchor="middle">${escapeXml(message)}</text></svg>`,
    width: 900,
    height: 160,
  }
}

/**
 * Render the ER relationship diagram as SVG.
 * @param model - normalized process document.
 * @returns SVG text plus its logical width and height in pixels.
 */
export function toErSvg(model) {
  const entities = Array.isArray(model.entities) ? model.entities : []
  if (entities.length === 0) return placeholderSvg('尚未生成 ER 关系图')
  const layout = computeErLayout(model)
  const parts = [`<rect x="0" y="0" width="${layout.width}" height="${layout.height}" fill="#ffffff"/>`]
  for (const edge of layout.edges) {
    const [x1, y1] = edge.fromPoint
    const [x2, y2] = edge.toPoint
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#64748b" stroke-width="1.3"/>`)
    const midX = (x1 + x2) / 2
    const midY = (y1 + y2) / 2
    parts.push(text(midX, midY - 4, edge.label, { size: 10, fill: '#b45309', weight: 600, anchor: 'middle', halo: true }))
    if (edge.detail !== '') parts.push(text(midX, midY + 10, edge.detail, { size: 8, fill: '#64748b', anchor: 'middle', halo: true }))
  }
  for (const box of layout.boxes) parts.push(renderEntity(box))
  parts.push(text(PAD, layout.height - 10, 'PK 主键 · FK 外键 · 连线标注关系基数', { size: 9, fill: '#94a3b8' }))
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">${parts.join('')}</svg>`,
    width: layout.width,
    height: layout.height,
  }
}

/**
 * Render the ER model as a Mermaid `erDiagram` block for Markdown consumers.
 * @param model - normalized process document.
 * @returns Mermaid source, or an empty string when no entities exist.
 */
export function toErMermaid(model) {
  const entities = Array.isArray(model.entities) ? model.entities : []
  if (entities.length === 0) return ''
  const names = new Map()
  const used = new Set()
  for (const entity of entities) {
    let name = String(tableName(entity)).replace(/[^A-Za-z0-9_]/g, '_')
    if (name === '' || /^[0-9]/.test(name)) name = `E_${name}`
    let candidate = name
    let suffix = 1
    while (used.has(candidate)) candidate = `${name}_${suffix++}`
    used.add(candidate)
    names.set(entity.id, candidate)
  }
  const lines = ['erDiagram']
  for (const entity of entities) {
    const name = names.get(entity.id)
    const fields = Array.isArray(entity.fields) ? entity.fields : []
    if (fields.length === 0) continue
    lines.push(`  ${name} {`)
    for (const field of fields) {
      const keys = [field.primaryKey ? 'PK' : '', field.foreignKey ? 'FK' : ''].filter(Boolean).join(', ')
      const comment = [fieldLabel(field), field.description].filter(Boolean).join('：').replace(/"/g, '\\"')
      lines.push(`    ${field.type} ${String(field.name).replace(/[^A-Za-z0-9_]/g, '_')}${keys === '' ? '' : ` ${keys}`} "${comment}"`)
    }
    lines.push('  }')
  }
  for (const relation of Array.isArray(model.relations) ? model.relations : []) {
    const from = names.get(relation.from)
    const to = names.get(relation.to)
    if (from === undefined || to === undefined) continue
    const marker = relation.type === '1:1' ? '||--||' : relation.type === '1:N' ? '||--o{' : relation.type === 'N:1' ? '}o--||' : '}o--o{'
    const label = [relation.type, relation.description].filter(Boolean).join(' ').replace(/"/g, '\\"')
    lines.push(`  ${from} ${marker} ${to} : "${label}"`)
  }
  return lines.join('\n')
}

/**
 * Flatten entities and fields into data dictionary rows.
 * @param model - normalized process document.
 * @returns one row per entity field; an entity without fields yields one blank row.
 */
export function dataDictionaryRows(model) {
  const rows = []
  for (const entity of Array.isArray(model.entities) ? model.entities : []) {
    const fields = Array.isArray(entity.fields) ? entity.fields : []
    if (fields.length === 0) {
      rows.push({
        entityId: entity.id, entityName: entity.name, tableName: tableName(entity),
        fieldId: '', fieldName: '', label: '', type: '', length: '', required: false,
        primaryKey: false, foreignKey: false, defaultValue: '', description: entity.description ?? '',
      })
      continue
    }
    for (const field of fields) {
      rows.push({
        entityId: entity.id, entityName: entity.name, tableName: tableName(entity),
        fieldId: field.id ?? '', fieldName: field.name ?? '', label: fieldLabel(field),
        type: field.type ?? '', length: field.length ?? '', required: Boolean(field.required),
        primaryKey: Boolean(field.primaryKey), foreignKey: Boolean(field.foreignKey),
        defaultValue: field.defaultValue ?? '', description: field.description ?? '',
      })
    }
  }
  return rows
}

function csvCell(value) {
  const textValue = String(value ?? '')
  return /[",\r\n]/.test(textValue) ? `"${textValue.replace(/"/g, '""')}"` : textValue
}

/**
 * Render the data dictionary as UTF-8 CSV for spreadsheet consumers.
 * @param model - normalized process document.
 * @returns CSV text with a UTF-8 BOM and a header row.
 */
export function toDataDictionaryCsv(model) {
  const rows = dataDictionaryRows(model)
  const lines = [
    ['实体', '表名', '字段名', '中文名', '数据类型', '长度', '必填', '主键', '外键', '默认值', '说明'],
    ...rows.map(row => [
      row.entityName, row.tableName, row.fieldName, row.label, row.type, row.length,
      row.required ? '是' : '否', row.primaryKey ? '是' : '否', row.foreignKey ? '是' : '否',
      row.defaultValue, row.description,
    ]),
  ]
  return `\ufeff${lines.map(line => line.map(csvCell).join(',')).join('\r\n')}\r\n`
}
