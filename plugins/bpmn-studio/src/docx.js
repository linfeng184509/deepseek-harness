/**
 * Word (.docx) export for a process requirement document. The package is
 * written as a minimal OOXML archive so the bundle stays dependency-free.
 *
 * The document uses Word heading styles, a TOC field updated on open, and a
 * footer with PAGE / NUMPAGES fields. Tables carry fixed column widths and
 * repeating header rows so long requirement tables stay readable.
 */

import { deflateRawSync } from 'node:zlib'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { toDiagramSvg } from './diagram.js'
import { toErSvg } from './er.js'

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const PAGE_WIDTH = 9000
const TABLE_BORDER = [
  '<w:tblBorders>',
  '<w:top w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>',
  '<w:left w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>',
  '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>',
  '<w:right w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>',
  '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="D9D9D9"/>',
  '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="D9D9D9"/>',
  '</w:tblBorders>',
].join('')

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
  gateway: '网关', event: '事件', external: '外部',
}
const RULE_KIND_LABELS = {
  validation: '校验', permission: '权限', approval: '审批', calculation: '计算',
  sla: '时限', notification: '通知', exception: '异常处理', 'data-sync': '数据同步',
  assignment: '分派', other: '其他',
}
const DOCUMENT_CATEGORY_LABELS = {
  management: '管理单据',
  operation: '作业单据',
  financial: '财务单据',
  other: '其他单据',
}
const SEVERITY_LABELS = { error: '必须补齐', warning: '建议补齐', info: '可补充' }

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function formatTime(value) {
  if (value === undefined || value === null || value === '') return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('zh-CN', { hour12: false })
}

function isoTime(value) {
  if (value === undefined || value === null || value === '') return new Date().toISOString()
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function run(text, options = {}) {
  const props = []
  if (options.bold) props.push('<w:b/>')
  if (options.italic) props.push('<w:i/>')
  if (options.color) props.push(`<w:color w:val="${options.color}"/>`)
  if (options.size) props.push(`<w:sz w:val="${options.size}"/><w:szCs w:val="${options.size}"/>`)
  const rPr = props.length > 0 ? `<w:rPr>${props.join('')}</w:rPr>` : ''
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`
}

function paragraph(content, options = {}) {
  const pPr = []
  if (options.style) pPr.push(`<w:pStyle w:val="${options.style}"/>`)
  if (options.keepNext) pPr.push('<w:keepNext/>')
  if (options.spacing !== undefined) pPr.push(`<w:spacing w:after="${options.spacing}"/>`)
  if (options.indent !== undefined) pPr.push(`<w:ind w:left="${options.indent}"/>`)
  if (options.align) pPr.push(`<w:jc w:val="${options.align}"/>`)
  const props = pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''
  const runs = Array.isArray(content)
    ? content.map(part => (typeof part === 'string' ? run(part) : run(part.text, part))).join('')
    : run(String(content ?? ''), options.run ?? {})
  return `<w:p>${props}${runs}</w:p>`
}

function heading(text, level) {
  return paragraph(text, { style: `Heading${level}` })
}

function bullet(text) {
  return paragraph(`• ${text}`, { style: 'Normal', indent: 360, spacing: 60 })
}

function pageBreak() {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
}

function tableCell(value, width, header, options = {}) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ')
  const fill = options.shading ?? (header ? '1F4E79' : '')
  const shading = fill === '' ? '' : `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>`
  const content = run(text === '' ? '—' : text, {
    bold: header || options.bold === true,
    color: header ? 'FFFFFF' : options.color,
  })
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shading}<w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:pStyle w:val="TableText"/></w:pPr>${content}</w:p></w:tc>`
}

function tableFrame(widths, rowsXml) {
  const grid = `<w:tblGrid>${widths.map(width => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>`
  return `<w:tbl><w:tblPr><w:tblW w:w="${PAGE_WIDTH}" w:type="dxa"/>${TABLE_BORDER}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>${grid}${rowsXml}</w:tbl>`
}

function table(headers, rows, weights) {
  const sum = weights.reduce((total, weight) => total + weight, 0)
  const widths = weights.map(weight => Math.round(PAGE_WIDTH * weight / sum))
  const headerRow = `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${headers.map((header, index) => tableCell(header, widths[index], true)).join('')}</w:tr>`
  const bodyRows = rows.map((row, rowIndex) => {
    const shading = rowIndex % 2 === 1 ? 'F7F9FC' : undefined
    return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${row.map((value, index) => tableCell(value, widths[index], false, { shading })).join('')}</w:tr>`
  }).join('')
  return tableFrame(widths, `${headerRow}${bodyRows}`)
}

function keyValueTable(rows) {
  const widths = [2200, 6800]
  const rowsXml = rows.map(([label, value]) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${tableCell(label, widths[0], false, { shading: 'EAF1FB', bold: true })}${tableCell(value, widths[1], false)}</w:tr>`).join('')
  return tableFrame(widths, rowsXml)
}

function infoLine(label, value) {
  if (value === undefined || value === null || value === '') return ''
  return paragraph([{ text: `${label}：`, bold: true }, { text: String(value) }], { style: 'Normal' })
}

function tocField() {
  return [
    '<w:p>',
    '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>',
    '<w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r>',
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>',
    `<w:r><w:t>${escapeXml('目录将在打开文档时自动更新；如未更新，请右键选择“更新域”。')}</w:t></w:r>`,
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>',
    '</w:p>',
  ].join('')
}

function sectionProperties(orientation, options = {}) {
  const landscape = orientation === 'landscape'
  const pageSize = landscape
    ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>'
    : '<w:pgSz w:w="11906" w:h="16838"/>'
  const references = options.headerFooter === false
    ? ''
    : '<w:headerReference w:type="default" r:id="rId4"/><w:footerReference w:type="default" r:id="rId3"/>'
  const numbering = options.pageNumberStart === undefined
    ? ''
    : `<w:pgNumType w:start="${options.pageNumberStart}"/>`
  return `<w:sectPr>${references}${pageSize}<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>${numbering}</w:sectPr>`
}

function sectionBreak(orientation, options = {}) {
  return `<w:p><w:pPr>${sectionProperties(orientation, options)}</w:pPr></w:p>`
}

function diagramParagraph(diagram, options = {}) {
  const contentWidth = 16838 - 1440 * 2
  const contentHeight = 11906 - 1440 * 2 - 1200
  const naturalWidth = diagram.width * 15
  const naturalHeight = diagram.height * 15
  const scale = Math.min(contentWidth / naturalWidth, contentHeight / naturalHeight)
  const cx = Math.round(naturalWidth * scale * 635)
  const cy = Math.round(naturalHeight * scale * 635)
  const id = options.id ?? 1
  const name = escapeXml(options.name ?? '业务流程图')
  const pngRel = options.pngRel ?? 'rId5'
  const svgRel = options.svgRel ?? 'rId6'
  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="120"/></w:pPr><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${id}" name="${name}" descr="${name}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="${name}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${pngRel}"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRel}"/></a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
}

function documentXml(model, report, layout, diagram, erDiagram) {
  const roles = model.roles ?? []
  const departments = model.departments ?? []
  const positions = model.positions ?? []
  const platforms = model.platforms ?? []
  const forms = model.forms ?? []
  const nodes = model.nodes ?? []
  const flows = model.flows ?? []
  const groups = model.groups ?? []
  const entities = model.entities ?? []
  const relations = model.relations ?? []
  const roleById = new Map(roles.map(role => [role.id, role]))
  const departmentById = new Map(departments.map(department => [department.id, department]))
  const positionById = new Map(positions.map(position => [position.id, position]))
  const platformById = new Map(platforms.map(platform => [platform.id, platform]))
  const formById = new Map(forms.map(form => [form.id, form]))
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const entityById = new Map(entities.map(entity => [entity.id, entity]))
  const rankById = new Map((layout.nodes ?? []).map(node => [node.id, node.rank]))
  const ordered = [...nodes].sort((a, b) => (rankById.get(a.id) ?? 0) - (rankById.get(b.id) ?? 0) || String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'))

  const parts = []
  parts.push(paragraph('业务流程需求说明书', { style: 'CoverBand' }))
  parts.push(paragraph(model.name, { style: 'Title' }))
  parts.push(paragraph(`流程编号：${model.id}`, { style: 'Subtitle' }))
  parts.push(keyValueTable([
    ['更新时间', formatTime(model.updatedAt) || '—'],
    ['闭环完成度', `${report.coverage}%`],
    ['闭环状态', report.closed ? '已闭环' : '未闭环'],
    ['文档版本', '1.0'],
  ]))
  parts.push(paragraph(`生成工具：DeepSeek Harness BPMN Studio　生成日期：${formatTime(model.updatedAt) || '—'}`, { style: 'Subtitle' }))
  parts.push(sectionBreak('portrait', { headerFooter: false }))

  parts.push(paragraph('目录', { style: 'TOCHeading' }))
  parts.push(tocField())
  parts.push(sectionBreak('portrait', { headerFooter: true, pageNumberStart: 1 }))

  parts.push(heading('业务流程总览', 1))
  parts.push(diagramParagraph(diagram))
  parts.push(paragraph('图 1 业务流程图（泳道按部门/职位/角色分列，颜色表示平台）', { style: 'Caption' }))
  if (erDiagram !== undefined) {
    parts.push(pageBreak())
    parts.push(heading('ER 关系图', 1))
    parts.push(diagramParagraph(erDiagram, { id: 2, name: 'ER 关系图', pngRel: 'rId7', svgRel: 'rId8' }))
    parts.push(paragraph('图 2 ER 关系图（实体、字段、主键与关系基数）', { style: 'Caption' }))
  }
  parts.push(sectionBreak('landscape', { headerFooter: true }))

  parts.push(heading('文档说明', 1))
  parts.push(infoLine('业务描述', model.description))
  parts.push(infoLine('业务目标', model.goal))
  parts.push(infoLine('业务域', model.domain))
  parts.push(infoLine('补充说明', model.notes))

  parts.push(heading('1. 触发方式', 1))
  if ((model.triggers ?? []).length === 0) {
    parts.push(paragraph('（尚未声明触发方式）', { style: 'Normal' }))
  } else {
    for (const trigger of model.triggers) {
      parts.push(bullet(`${trigger.name}（${trigger.kind ?? 'event'}）${trigger.detail ? `：${trigger.detail}` : ''}`))
    }
  }

  parts.push(heading('2. 参与角色与职责', 1))
  if (roles.length === 0) {
    parts.push(paragraph('（尚未定义角色）', { style: 'Normal' }))
  } else {
    parts.push(table(
      ['角色', '类型', '职责', '职位数'],
      roles.map(role => [
        role.name,
        role.kind,
        role.duties || '—',
        positions.filter(position => position.role === role.id).length,
      ]),
      [18, 12, 50, 20],
    ))
  }

  parts.push(heading('3. 部门与职位', 1))
  if (departments.length === 0 || positions.length === 0) {
    parts.push(paragraph('（尚未定义部门或职位）', { style: 'Normal' }))
  } else {
    parts.push(table(
      ['部门', '职位', '角色', '职责', '节点数'],
      positions.map(position => {
        const department = departmentById.get(position.department)
        const role = roleById.get(position.role)
        return [
          department?.name ?? position.department,
          position.name,
          role?.name ?? position.role,
          position.duties || '—',
          nodes.filter(node => node.position === position.id).length,
        ]
      }),
      [20, 20, 18, 32, 10],
    ))
  }

  parts.push(heading('4. 平台', 1))
  if (platforms.length === 0) {
    parts.push(paragraph('（尚未定义平台）', { style: 'Normal' }))
  } else {
    parts.push(table(
      ['平台', '类型', '集成方式', '说明', '使用节点'],
      platforms.map(platform => {
        const usage = nodes.filter(node => node.platform === platform.id).map(node => node.name)
        const integration = platform.integration
          ? `${platform.integration}${platform.endpoint ? `（${platform.endpoint}）` : ''}`
          : '—'
        return [
          platform.name,
          PLATFORM_KIND_LABELS[platform.kind] ?? platform.kind,
          integration,
          platform.description || '—',
          usage.join('、') || '—',
        ]
      }),
      [20, 15, 18, 27, 20],
    ))
  }

  parts.push(heading('5. 表单信息', 1))
  if (forms.length === 0) {
    parts.push(paragraph('（尚未定义表单）', { style: 'Normal' }))
  } else {
    for (const form of forms) {
      parts.push(heading(`${form.name}（${form.id}）`, 2))
      if (form.notes) parts.push(paragraph(form.notes, { style: 'Normal' }))
      const fields = form.fields ?? []
      if (fields.length === 0) {
        parts.push(paragraph('（尚未定义字段）', { style: 'Normal' }))
      } else {
        parts.push(table(
          ['字段', '类型', '必填', '来源', '规则', '选项'],
          fields.map(field => [
            field.label,
            field.type,
            field.required ? '是' : '否',
            field.source,
            field.rules || '—',
            (field.options ?? []).join('/') || '—',
          ]),
          [20, 12, 8, 10, 35, 15],
        ))
      }
    }
  }

  const documentRows = []
  for (const node of ordered) {
    for (const document of node.documents ?? []) documentRows.push({ node, document })
  }
  parts.push(heading('6. 单据清单', 1))
  if (documentRows.length === 0) {
    parts.push(paragraph('（尚未登记管理单据、作业单据、财务单据）', { style: 'Normal' }))
  } else {
    parts.push(table(
      ['产生节点', '单据', '类别', '生成时机', '编号规则', '字段数', '说明'],
      documentRows.map(row => [
        row.node.name,
        row.document.name,
        DOCUMENT_CATEGORY_LABELS[row.document.category] ?? row.document.category,
        row.document.timing || '—',
        row.document.code || '—',
        (row.document.fields ?? []).length,
        row.document.notes || '—',
      ]),
      [15, 18, 12, 15, 15, 8, 17],
    ))
    const fieldRows = documentRows.flatMap(row => (row.document.fields ?? []).map(field => ({ row, field })))
    if (fieldRows.length > 0) {
      parts.push(heading('6.1 单据字段', 2))
      parts.push(table(
        ['产生节点', '单据', '字段', '类型', '必填', '来源', '规则', '选项'],
        fieldRows.map(({ row, field }) => [
          row.node.name,
          row.document.name,
          field.label,
          field.type,
          field.required ? '是' : '否',
          field.source,
          field.rules || '—',
          (field.options ?? []).join('/') || '—',
        ]),
        [14, 16, 16, 10, 8, 8, 18, 10],
      ))
    }
  }

  parts.push(heading('7. 流程节点', 1))
  if (nodes.length === 0) {
    parts.push(paragraph('（尚未定义节点）', { style: 'Normal' }))
  } else {
    parts.push(table(
      ['#', '节点', '类型', '平台', '部门 / 职位 / 角色', '表单', '规则数', '时限'],
      ordered.map((node, index) => {
        const platform = platformById.get(node.platform)
        const position = positionById.get(node.position)
        const department = position === undefined ? undefined : departmentById.get(position.department)
        const role = position === undefined ? undefined : roleById.get(position.role)
        const owner = [department?.name, position?.name, role?.name].filter(Boolean).join(' / ')
        return [
          index + 1,
          node.name,
          NODE_KIND_LABELS[node.kind] ?? node.kind,
          platform?.name ?? '—',
          owner || '—',
          formById.get(node.form)?.name ?? '—',
          (node.rules ?? []).length,
          node.sla || '—',
        ]
      }),
      [5, 18, 10, 13, 24, 12, 6, 12],
    ))
  }

  parts.push(heading('8. 节点场景业务逻辑处理规则', 1))
  const withRules = ordered.filter(node => (node.rules ?? []).length > 0)
  if (withRules.length === 0) {
    parts.push(paragraph('（尚未登记节点级业务规则；建议补充校验、权限、审批、计算、时限、通知、异常与数据同步规则）', { style: 'Normal' }))
  } else {
    for (const node of withRules) {
      parts.push(heading(node.name, 2))
      if (node.description) parts.push(paragraph(node.description, { style: 'Normal' }))
      for (const rule of node.rules) {
        const kind = RULE_KIND_LABELS[rule.kind] ?? rule.kind
        const when = rule.condition ? `当 ${rule.condition} 时，` : ''
        parts.push(bullet(`${rule.name}（${kind}）：${when}${rule.action}${rule.exception ? `；异常处理：${rule.exception}` : ''}`))
      }
    }
  }

  parts.push(heading('9. 条件路由', 1))
  if (flows.length === 0) {
    parts.push(paragraph('（尚未定义连线）', { style: 'Normal' }))
  } else {
    parts.push(table(
      ['起点', '终点', '条件', '说明'],
      flows.map(flow => {
        const condition = flow.condition
          ? (flow.isDefault ? `${flow.condition}（默认分支）` : flow.condition)
          : (flow.isDefault ? '默认分支' : '—')
        return [
          nodeById.get(flow.from)?.name ?? flow.from,
          nodeById.get(flow.to)?.name ?? flow.to,
          condition,
          flow.label || '—',
        ]
      }),
      [20, 20, 40, 20],
    ))
  }

  parts.push(heading('10. 分组与阶段', 1))
  if (groups.length === 0) {
    parts.push(paragraph('（尚未定义分组）', { style: 'Normal' }))
  } else {
    for (const group of groups) {
      const members = (group.nodeIds ?? []).map(nodeId => nodeById.get(nodeId)?.name ?? nodeId)
      parts.push(bullet(`${group.name}（${group.kind}）：${members.join('、')}${group.notes ? `｜${group.notes}` : ''}`))
    }
  }

  parts.push(heading('11. 闭环校验与待确认事项', 1))
  parts.push(paragraph(`错误 ${report.stats.errors} 项、警告 ${report.stats.warnings} 项、提示 ${report.stats.infos} 项。`, { style: 'Normal' }))
  parts.push(paragraph(`节点 ${report.stats.nodes} 个、连线 ${report.stats.flows} 条、单据 ${report.stats.documents} 份（字段 ${report.stats.documentFields} 个）、端到端路径约 ${report.stats.paths} 条。`, { style: 'Normal' }))
  for (const severity of ['error', 'warning', 'info']) {
    const issues = report.issues.filter(issue => issue.severity === severity)
    if (issues.length === 0) continue
    parts.push(heading(`${SEVERITY_LABELS[severity]}（${issues.length}）`, 2))
    for (const issue of issues) {
      parts.push(bullet(`${issue.message}${issue.hint ? `（${issue.hint}）` : ''}`))
    }
  }

  parts.push(heading('13. ER 关系与数据字典', 1))
  if (entities.length === 0) {
    parts.push(paragraph('（尚未生成 ER 模型与数据字典）', { style: 'Normal' }))
  } else {
    parts.push(heading('实体关系', 2))
    if (relations.length === 0) {
      parts.push(paragraph('（尚未定义实体关系）', { style: 'Normal' }))
    } else {
      parts.push(table(
        ['起点实体', '终点实体', '关系', '起点字段', '终点字段', '说明'],
        relations.map(relation => {
          const from = entityById.get(relation.from)
          const to = entityById.get(relation.to)
          const fromField = from?.fields?.find(field => field.id === relation.fromField)
          const toField = to?.fields?.find(field => field.id === relation.toField)
          return [
            from?.name ?? relation.from,
            to?.name ?? relation.to,
            relation.type,
            fromField?.name ?? '—',
            toField?.name ?? '—',
            relation.description || '—',
          ]
        }),
        [18, 18, 8, 12, 12, 32],
      ))
    }
    for (const entity of entities) {
      parts.push(heading(`${entity.name}（${entity.tableName || entity.id}）`, 2))
      if (entity.description) parts.push(paragraph(entity.description, { style: 'Normal' }))
      const fields = entity.fields ?? []
      if (fields.length === 0) {
        parts.push(paragraph('（暂无字段）', { style: 'Normal' }))
        continue
      }
      parts.push(table(
        ['字段名', '中文名', '类型', '长度', '必填', '键', '默认值', '说明'],
        fields.map(field => [
          field.name,
          field.label ?? field.name,
          field.type,
          field.length || '—',
          field.required ? '是' : '否',
          field.primaryKey ? 'PK' : field.foreignKey ? 'FK' : '—',
          field.defaultValue || '—',
          field.description || '—',
        ]),
        [16, 16, 10, 8, 7, 7, 12, 24],
      ))
    }
  }

  parts.push(heading('14. 交付文件', 1))
  parts.push(bullet(`${model.id}.bpmn：BPMN 2.0 模型，可用 bpmn.io / Camunda Modeler 打开。`))
  parts.push(bullet(`${model.id}.json：流程模型源数据，供插件继续维护。`))
  parts.push(bullet(`${model.id}.md：Markdown 需求说明文档。`))
  parts.push(bullet(`${model.id}.docx：Word 需求说明文档（含目录与页码）。`))
  parts.push(bullet(`${model.id}-er.svg：ER 关系图。`))
  parts.push(bullet(`${model.id}-data-dictionary.csv：数据字典。`))

  return `${XML_HEAD}<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${parts.join('')}${sectionProperties('portrait')}</w:body></w:document>`
}

function baseStylesXml() {
  return `${XML_HEAD}<w:styles xmlns:w="${W_NS}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="240" w:after="200"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:color w:val="666666"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="TOCHeading"><w:name w:val="TOC Heading"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="360" w:after="200"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="2E74B5"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:color w:val="333333"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="Caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="120"/></w:pPr><w:rPr><w:color w:val="666666"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style></w:styles>`
}

function coverBandStyle() {
  return '<w:style w:type="paragraph" w:styleId="CoverBand"><w:name w:val="Cover Band"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="1F4E79"/><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>'
}

function stylesXml() {
  return baseStylesXml().replace('</w:styles>', `${coverBandStyle()}</w:styles>`)
}

function footerXml() {
  const field = (instruction, placeholder) => [
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r>',
    `<w:r><w:instrText xml:space="preserve"> ${instruction} </w:instrText></w:r>`,
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>',
    `<w:r><w:t>${placeholder}</w:t></w:r>`,
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>',
  ].join('')
  return `${XML_HEAD}<w:ftr xmlns:w="${W_NS}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>第 </w:t></w:r>${field('PAGE', '1')}<w:r><w:t> 页 / 共 </w:t></w:r>${field('NUMPAGES', '1')}<w:r><w:t> 页</w:t></w:r></w:p></w:ftr>`
}

function headerXml(model) {
  return `${XML_HEAD}<w:hdr xmlns:w="${W_NS}"><w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="BFBFBF"/></w:pBdr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:color w:val="808080"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve">${escapeXml(model.name)}｜业务流程需求说明</w:t></w:r></w:p></w:hdr>`
}

function settingsXml() {
  return `${XML_HEAD}<w:settings xmlns:w="${W_NS}"><w:defaultTabStop w:val="420"/><w:characterSpacingControl w:val="doNotCompress"/><w:updateFields w:val="true"/></w:settings>`
}

function contentTypesXml() {
  return `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`
}

function rootRelsXml() {
  return `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`
}

function documentRelsXml(hasEr = false) {
  const erRels = hasEr
    ? '<Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/er.png"/><Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/er.svg"/>'
    : ''
  return `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/diagram.png"/><Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/diagram.svg"/>${erRels}</Relationships>`
}

function coreXml(model) {
  const created = isoTime(model.createdAt)
  const modified = isoTime(model.updatedAt)
  return `${XML_HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escapeXml(model.name)}｜业务流程需求说明</dc:title><dc:creator>DeepSeek Harness</dc:creator><cp:lastModifiedBy>DeepSeek Harness</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${escapeXml(created)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${escapeXml(modified)}</dcterms:modified></cp:coreProperties>`
}

function appXml() {
  return `${XML_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>DeepSeek Harness BPMN Studio</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>1.0</AppVersion></Properties>`
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xEDB88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
})()

function crc32(data) {
  let crc = 0xFFFFFFFF
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xFF] ^ (crc >>> 8)
  return (crc ^ 0xFFFFFFFF) >>> 0
}

function zip(files) {
  const now = new Date()
  const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((Math.floor(now.getSeconds() / 2)) & 0x1F)
  const dosDate = (((now.getFullYear() - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F)
  const localParts = []
  const centralParts = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8')
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data, 'utf8')
    const compressed = deflateRawSync(data)
    const checksum = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034B50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    localParts.push(local, name, compressed)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014B50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt16LE(dosTime, 12)
    central.writeUInt16LE(dosDate, 14)
    central.writeUInt32LE(checksum, 16)
    central.writeUInt32LE(compressed.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centralParts.push(central, name)
    offset += local.length + name.length + compressed.length
  }
  const centralDirectory = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054B50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralDirectory.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return Buffer.concat([...localParts, centralDirectory, eocd])
}

function loadSharp() {
  const tryRequire = (base) => {
    try {
      const require = createRequire(base)
      const sharp = require('sharp')
      return typeof sharp === 'function' ? sharp : undefined
    } catch {
      return undefined
    }
  }
  const own = tryRequire(import.meta.url)
  if (own !== undefined) return own
  const starts = [process.cwd()]
  if (process.argv[1] !== undefined) starts.push(path.dirname(path.resolve(process.argv[1])))
  for (const start of starts) {
    let directory = path.resolve(start)
    for (let depth = 0; depth < 8; depth += 1) {
      for (const candidate of [
        path.join(directory, 'node_modules', 'sharp', 'package.json'),
        path.join(directory, 'node_modules', '.pnpm', 'node_modules', 'sharp', 'package.json'),
        path.join(directory, 'node_modules', '.pnpm', 'node_modules', '@deepseek-ai', 'dsh-attachment-local', 'package.json'),
      ]) {
        if (!existsSync(candidate)) continue
        const sharp = tryRequire(candidate)
        if (sharp !== undefined) return sharp
      }
      const parent = path.dirname(directory)
      if (parent === directory) break
      directory = parent
    }
  }
  return undefined
}

function fallbackPng() {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const chunk = (type, data) => {
    const typeBuffer = Buffer.from(type, 'ascii')
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length, 0)
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)
    return Buffer.concat([length, typeBuffer, data, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(1, 0)
  header.writeUInt32BE(1, 4)
  header[8] = 8
  header[9] = 2
  const pixels = Buffer.from([0, 255, 255, 255])
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateRawSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

async function renderSvgImage(diagram) {
  const sharp = loadSharp()
  if (sharp !== undefined) {
    try {
      const png = await sharp(Buffer.from(diagram.svg), { density: 144 }).png().toBuffer()
      return { svg: Buffer.from(diagram.svg), png, width: diagram.width, height: diagram.height }
    } catch {
      // Fall through to the SVG-only image with a blank PNG fallback.
    }
  }
  return { svg: Buffer.from(diagram.svg), png: fallbackPng(), width: diagram.width, height: diagram.height }
}

async function renderDiagramImage(model, layout) {
  return renderSvgImage(toDiagramSvg(model, layout))
}

/**
 * Render the requirement document as a Word .docx archive.
 * @param model - normalized process document.
 * @param report - value from `evaluate(model)`.
 * @param layout - geometry from `computeLayout(model)`.
 * @param erDiagram - optional value from `toErSvg(model)`.
 * @returns the .docx bytes.
 */
export async function toWordDocument(model, report, layout, erDiagram) {
  const diagram = await renderDiagramImage(model, layout)
  const hasEr = (model.entities ?? []).length > 0
  const erImage = hasEr ? await renderSvgImage(erDiagram ?? toErSvg(model)) : undefined
  const files = [
    { name: '[Content_Types].xml', data: contentTypesXml() },
    { name: '_rels/.rels', data: rootRelsXml() },
    { name: 'docProps/core.xml', data: coreXml(model) },
    { name: 'docProps/app.xml', data: appXml() },
    { name: 'word/document.xml', data: documentXml(model, report, layout, diagram, erImage) },
    { name: 'word/styles.xml', data: stylesXml() },
    { name: 'word/settings.xml', data: settingsXml() },
    { name: 'word/footer1.xml', data: footerXml() },
    { name: 'word/header1.xml', data: headerXml(model) },
    { name: 'word/media/diagram.png', data: diagram.png },
    { name: 'word/media/diagram.svg', data: diagram.svg },
    ...(erImage === undefined ? [] : [
      { name: 'word/media/er.png', data: erImage.png },
      { name: 'word/media/er.svg', data: erImage.svg },
    ]),
    { name: 'word/_rels/document.xml.rels', data: documentRelsXml(hasEr) },
  ]
  return zip(files)
}
