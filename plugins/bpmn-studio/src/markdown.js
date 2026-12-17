/**
 * Requirement document export: the human-readable counterpart of the BPMN
 * diagram, covering roles, departments, positions, platforms, forms, documents,
 * node rules, routing, the ER model, data dictionary, and the remaining
 * closed-loop gaps.
 */

import { toErMermaid } from './er.js'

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

function cell(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim()
  return text === '' ? '—' : text.replace(/\|/g, '\\|')
}

function list(items) {
  return items.length === 0 ? '（暂无）' : items.map(item => `- ${item}`).join('\n')
}

/**
 * Render the requirement document.
 * @param model - normalized process document.
 * @param report - value from `evaluate(model)`.
 * @param layout - geometry from `computeLayout(model)`.
 * @returns Markdown text.
 */
export function toRequirementMarkdown(model, report, layout) {
  const roles = model.roles ?? []
  const departments = model.departments ?? []
  const positions = model.positions ?? []
  const platforms = model.platforms ?? []
  const forms = model.forms ?? []
  const nodes = model.nodes ?? []
  const flows = model.flows ?? []
  const groups = model.groups ?? []
  const roleById = new Map(roles.map(role => [role.id, role]))
  const departmentById = new Map(departments.map(department => [department.id, department]))
  const positionById = new Map(positions.map(position => [position.id, position]))
  const platformById = new Map(platforms.map(platform => [platform.id, platform]))
  const formById = new Map(forms.map(form => [form.id, form]))
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const ordered = [...nodes].sort((a, b) => {
    const rankA = layout.nodes.find(entry => entry.id === a.id)?.rank ?? 0
    const rankB = layout.nodes.find(entry => entry.id === b.id)?.rank ?? 0
    return rankA - rankB || String(a.name).localeCompare(String(b.name), 'zh-Hans-CN')
  })

  const lines = []
  lines.push(`# ${model.name}｜业务流程需求说明`)
  lines.push('')
  lines.push(`> 流程编号：\`${model.id}\`　更新时间：${model.updatedAt ?? ''}　闭环完成度：**${report.coverage}%**${report.closed ? '（已闭环）' : '（未闭环）'}`)
  lines.push('')
  if (model.description) lines.push(`**业务描述**：${model.description}`, '')
  if (model.goal) lines.push(`**业务目标**：${model.goal}`, '')
  if (model.domain) lines.push(`**业务域**：${model.domain}`, '')
  if (model.notes) lines.push(`**补充说明**：${model.notes}`, '')

  lines.push('## 1. 触发方式', '')
  if ((model.triggers ?? []).length === 0) {
    lines.push('（尚未声明触发方式）')
  } else {
    for (const trigger of model.triggers) {
      lines.push(`- **${trigger.name}**（${trigger.kind ?? 'event'}）${trigger.detail ? `：${trigger.detail}` : ''}`)
    }
  }
  lines.push('')

  lines.push('## 2. 参与角色与职责', '')
  if (roles.length === 0) {
    lines.push('（尚未定义角色）')
  } else {
    lines.push('| 角色 | 类型 | 职责 | 职位数 |')
    lines.push('| --- | --- | --- | --- |')
    for (const role of roles) {
      const count = positions.filter(position => position.role === role.id).length
      lines.push(`| ${cell(role.name)} | ${cell(role.kind)} | ${cell(role.duties)} | ${count} |`)
    }
  }
  lines.push('')

  lines.push('## 3. 部门与职位', '')
  if (departments.length === 0 || positions.length === 0) {
    lines.push('（尚未定义部门或职位）')
  } else {
    lines.push('| 部门 | 职位 | 角色 | 职责 | 节点数 |')
    lines.push('| --- | --- | --- | --- | --- |')
    for (const position of positions) {
      const department = departmentById.get(position.department)
      const role = roleById.get(position.role)
      const count = nodes.filter(node => node.position === position.id).length
      lines.push(`| ${cell(department?.name ?? position.department)} | ${cell(position.name)} | ${cell(role?.name ?? position.role)} | ${cell(position.duties)} | ${count} |`)
    }
  }
  lines.push('')

  lines.push('## 4. 平台', '')
  if (platforms.length === 0) {
    lines.push('（尚未定义平台）')
  } else {
    lines.push('| 平台 | 类型 | 集成方式 | 说明 | 使用节点 |')
    lines.push('| --- | --- | --- | --- | --- |')
    for (const platform of platforms) {
      const usage = nodes.filter(node => node.platform === platform.id).map(node => node.name)
      const integration = platform.integration ? `${platform.integration}${platform.endpoint ? `（${platform.endpoint}）` : ''}` : ''
      lines.push(`| ${cell(platform.name)} | ${cell(PLATFORM_KIND_LABELS[platform.kind] ?? platform.kind)} | ${cell(integration)} | ${cell(platform.description)} | ${cell(usage.join('、'))} |`)
    }
  }
  lines.push('')

  lines.push('## 5. 表单信息', '')
  if (forms.length === 0) {
    lines.push('（尚未定义表单）')
  } else {
    for (const form of forms) {
      lines.push(`### ${form.name}（\`${form.id}\`）`, '')
      if (form.notes) lines.push(`${form.notes}`, '')
      if ((form.fields ?? []).length === 0) {
        lines.push('（尚未定义字段）', '')
        continue
      }
      lines.push('| 字段 | 类型 | 必填 | 来源 | 规则 | 选项 |')
      lines.push('| --- | --- | --- | --- | --- | --- |')
      for (const field of form.fields) {
        lines.push(`| ${cell(field.label)} | ${cell(field.type)} | ${field.required ? '是' : '否'} | ${cell(field.source)} | ${cell(field.rules)} | ${cell((field.options ?? []).join('/'))} |`)
      }
      lines.push('')
    }
  }

  const documentRows = []
  for (const node of ordered) {
    for (const document of node.documents ?? []) {
      documentRows.push({ node, document })
    }
  }
  lines.push('## 6. 单据清单', '')
  if (documentRows.length === 0) {
    lines.push('（尚未登记管理单据、作业单据、财务单据）')
  } else {
    lines.push('| 产生节点 | 单据 | 类别 | 生成时机 | 编号规则 | 字段数 | 说明 |')
    lines.push('| --- | --- | --- | --- | --- | --- | --- |')
    for (const row of documentRows) {
      lines.push(`| ${cell(row.node.name)} | ${cell(row.document.name)} | ${cell(DOCUMENT_CATEGORY_LABELS[row.document.category] ?? row.document.category)} | ${cell(row.document.timing)} | ${cell(row.document.code)} | ${(row.document.fields ?? []).length} | ${cell(row.document.notes)} |`)
    }
    const fieldRows = documentRows.flatMap(row => (row.document.fields ?? []).map(field => ({ row, field })))
    if (fieldRows.length > 0) {
      lines.push('', '### 6.1 单据字段', '')
      lines.push('| 产生节点 | 单据 | 字段 | 类型 | 必填 | 来源 | 规则 | 选项 |')
      lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |')
      for (const { row, field } of fieldRows) {
        lines.push(`| ${cell(row.node.name)} | ${cell(row.document.name)} | ${cell(field.label)} | ${cell(field.type)} | ${field.required ? '是' : '否'} | ${cell(field.source)} | ${cell(field.rules)} | ${cell((field.options ?? []).join('/'))} |`)
      }
    }
  }
  lines.push('')

  lines.push('## 7. 流程节点', '')
  if (nodes.length === 0) {
    lines.push('（尚未定义节点）')
  } else {
    lines.push('| # | 节点 | 类型 | 平台 | 部门 | 职位 | 角色 | 表单 | 规则数 | 时限 |')
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    ordered.forEach((node, index) => {
      const platform = platformById.get(node.platform)
      const position = positionById.get(node.position)
      const department = position === undefined ? undefined : departmentById.get(position.department)
      const role = position === undefined ? undefined : roleById.get(position.role)
      lines.push(`| ${index + 1} | ${cell(node.name)} | ${cell(NODE_KIND_LABELS[node.kind] ?? node.kind)} | ${cell(platform?.name)} | ${cell(department?.name)} | ${cell(position?.name)} | ${cell(role?.name)} | ${cell(formById.get(node.form)?.name)} | ${(node.rules ?? []).length} | ${cell(node.sla)} |`)
    })
  }
  lines.push('')

  const withRules = ordered.filter(node => (node.rules ?? []).length > 0)
  lines.push('## 8. 节点场景业务逻辑处理规则', '')
  if (withRules.length === 0) {
    lines.push('（尚未登记节点级业务规则；建议补充校验、权限、审批、计算、时限、通知、异常与数据同步规则）')
  } else {
    for (const node of withRules) {
      lines.push(`### ${node.name}`, '')
      if (node.description) lines.push(node.description, '')
      for (const rule of node.rules) {
        const kind = RULE_KIND_LABELS[rule.kind] ?? rule.kind
        const when = rule.condition ? `当 ${rule.condition} 时，` : ''
        lines.push(`- **${rule.name}**（${kind}）：${when}${rule.action}${rule.exception ? `；异常处理：${rule.exception}` : ''}`)
      }
      lines.push('')
    }
  }

  lines.push('## 9. 条件路由', '')
  if (flows.length === 0) {
    lines.push('（尚未定义连线）')
  } else {
    lines.push('| 起点 | 终点 | 条件 | 说明 |')
    lines.push('| --- | --- | --- | --- |')
    for (const flow of flows) {
      const from = nodeById.get(flow.from)?.name ?? flow.from
      const to = nodeById.get(flow.to)?.name ?? flow.to
      const condition = flow.condition
        ? (flow.isDefault ? `${flow.condition}（默认分支）` : flow.condition)
        : (flow.isDefault ? '默认分支' : '')
      lines.push(`| ${cell(from)} | ${cell(to)} | ${cell(condition)} | ${cell(flow.label)} |`)
    }
  }
  lines.push('')

  lines.push('## 10. 分组与阶段', '')
  if (groups.length === 0) {
    lines.push('（尚未定义分组）')
  } else {
    for (const group of groups) {
      const members = (group.nodeIds ?? []).map(nodeId => nodeById.get(nodeId)?.name ?? nodeId)
      lines.push(`- **${group.name}**（${group.kind}）：${members.join('、')}${group.notes ? `｜${group.notes}` : ''}`)
    }
  }
  lines.push('')

  lines.push('## 11. 闭环校验与待确认事项', '')
  lines.push(`- 错误 ${report.stats.errors} 项、警告 ${report.stats.warnings} 项、提示 ${report.stats.infos} 项。`)
  lines.push(`- 节点 ${report.stats.nodes} 个、连线 ${report.stats.flows} 条、单据 ${report.stats.documents} 份（字段 ${report.stats.documentFields} 个）、端到端路径约 ${report.stats.paths} 条。`)
  lines.push('')
  for (const severity of ['error', 'warning', 'info']) {
    const group = report.issues.filter(issue => issue.severity === severity)
    if (group.length === 0) continue
    lines.push(`### ${SEVERITY_LABELS[severity]}（${group.length}）`, '')
    lines.push(list(group.map(issue => issue.message + (issue.hint ? `（${issue.hint}）` : ''))))
    lines.push('')
  }

  lines.push('## 13. ER 关系与数据字典', '')
  const entities = model.entities ?? []
  const relations = model.relations ?? []
  const entityById = new Map(entities.map(entity => [entity.id, entity]))
  if (entities.length === 0) {
    lines.push('（尚未生成 ER 模型与数据字典）', '')
  } else {
    const mermaid = toErMermaid(model)
    if (mermaid !== '') lines.push('### ER 关系图', '', '```mermaid', mermaid, '```', '')
    lines.push('### 实体关系', '')
    if (relations.length === 0) {
      lines.push('（尚未定义实体关系）', '')
    } else {
      lines.push('| 起点实体 | 终点实体 | 关系 | 起点字段 | 终点字段 | 说明 |', '| --- | --- | --- | --- | --- | --- |')
      for (const relation of relations) {
        const from = entityById.get(relation.from)
        const to = entityById.get(relation.to)
        const fromField = from?.fields?.find(field => field.id === relation.fromField)
        const toField = to?.fields?.find(field => field.id === relation.toField)
        lines.push(`| ${cell(from?.name ?? relation.from)} | ${cell(to?.name ?? relation.to)} | ${cell(relation.type)} | ${cell(fromField?.name)} | ${cell(toField?.name)} | ${cell(relation.description)} |`)
      }
      lines.push('')
    }
    for (const entity of entities) {
      lines.push(`### ${entity.name}（${entity.tableName || entity.id}）`, '')
      if (entity.description) lines.push(entity.description, '')
      const fields = entity.fields ?? []
      if (fields.length === 0) {
        lines.push('（暂无字段）', '')
        continue
      }
      lines.push('| 字段名 | 中文名 | 类型 | 长度 | 必填 | 键 | 默认值 | 说明 |', '| --- | --- | --- | --- | --- | --- | --- | --- |')
      for (const field of fields) {
        lines.push(`| ${cell(field.name)} | ${cell(field.label ?? field.name)} | ${cell(field.type)} | ${cell(field.length)} | ${field.required ? '是' : '否'} | ${field.primaryKey ? 'PK' : field.foreignKey ? 'FK' : '—'} | ${cell(field.defaultValue)} | ${cell(field.description)} |`)
      }
      lines.push('')
    }
  }

  lines.push('## 14. 交付文件', '')
  lines.push(`- \`${model.id}.bpmn\`：BPMN 2.0 模型，可用 bpmn.io / Camunda Modeler 打开。`)
  lines.push(`- \`${model.id}.json\`：流程模型源数据，供插件继续维护。`)
  lines.push(`- \`${model.id}.md\`：本文档。`)
  lines.push(`- \`${model.id}.docx\`：Word 需求说明文档（含目录与页码）。`)
  lines.push(`- \`${model.id}-er.svg\`：ER 关系图。`)
  lines.push(`- \`${model.id}-data-dictionary.csv\`：数据字典。`)
  lines.push('')
  return lines.join('\n')
}
