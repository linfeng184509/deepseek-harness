/**
 * Closed-loop checks for a process document: structural BPMN validity plus the
 * requirement facts a complete hand-over needs (roles, departments, positions,
 * platforms, forms, documents, business rules, conditions, groups, ER entities,
 * fields, and relations).
 *
 * Every finding names the entity it concerns so a model can repair it with one
 * `bpmn_edit` call and the panel can point at the node.
 */

import { DATA_TYPES, HUMAN_PLATFORM_KINDS, RELATION_TYPES, SYSTEM_PLATFORM_KINDS } from './model.js'

const HUMAN_PLATFORMS = new Set(HUMAN_PLATFORM_KINDS)
const SYSTEM_PLATFORMS = new Set(SYSTEM_PLATFORM_KINDS)
const INTERACTIVE_PLATFORMS = new Set(['pc-browser', 'mobile', 'pda', 'phone', 'kiosk', 'wechat'])
const PATH_CAP = 200

function nameOf(entry) {
  return entry?.name ?? entry?.id ?? '?'
}

function label(entry) {
  return entry === undefined ? '' : nameOf(entry)
}

function reachableFrom(nodes, flows, startIds) {
  const outgoing = new Map()
  for (const flow of flows) {
    const list = outgoing.get(flow.from) ?? []
    list.push(flow.to)
    outgoing.set(flow.from, list)
  }
  const seen = new Set(startIds)
  const queue = [...startIds]
  while (queue.length > 0) {
    const current = queue.shift()
    for (const next of outgoing.get(current) ?? []) {
      if (seen.has(next)) continue
      seen.add(next)
      queue.push(next)
    }
  }
  return seen
}

function reachableTo(nodes, flows, endIds) {
  const incoming = new Map()
  for (const flow of flows) {
    const list = incoming.get(flow.to) ?? []
    list.push(flow.from)
    incoming.set(flow.to, list)
  }
  const seen = new Set(endIds)
  const queue = [...endIds]
  while (queue.length > 0) {
    const current = queue.shift()
    for (const previous of incoming.get(current) ?? []) {
      if (seen.has(previous)) continue
      seen.add(previous)
      queue.push(previous)
    }
  }
  return seen
}

function countPaths(nodes, flows, startIds, endIds) {
  const outgoing = new Map()
  for (const flow of flows) {
    const list = outgoing.get(flow.from) ?? []
    list.push(flow.to)
    outgoing.set(flow.from, list)
  }
  const ends = new Set(endIds)
  let total = 0
  for (const start of startIds) {
    const stack = [[start, new Set([start])]]
    while (stack.length > 0 && total < PATH_CAP) {
      const [current, visited] = stack.pop()
      if (ends.has(current)) {
        total += 1
        continue
      }
      for (const next of outgoing.get(current) ?? []) {
        if (visited.has(next)) continue
        const copy = new Set(visited)
        copy.add(next)
        stack.push([next, copy])
      }
    }
  }
  return total
}

/**
 * Evaluate one process document.
 * @param model - normalized process document.
 * @returns findings, coverage score, statistics, and whether the model is closed.
 */
export function evaluate(model) {
  const issues = []
  const add = (severity, message, options = {}) => {
    issues.push({
      severity,
      message,
      entity: options.entity ?? 'process',
      entityId: options.entityId ?? '',
      hint: options.hint ?? '',
      code: options.code ?? '',
    })
  }

  const nodes = Array.isArray(model.nodes) ? model.nodes : []
  const flows = Array.isArray(model.flows) ? model.flows : []
  const roles = Array.isArray(model.roles) ? model.roles : []
  const departments = Array.isArray(model.departments) ? model.departments : []
  const positions = Array.isArray(model.positions) ? model.positions : []
  const platforms = Array.isArray(model.platforms) ? model.platforms : []
  const forms = Array.isArray(model.forms) ? model.forms : []
  const groups = Array.isArray(model.groups) ? model.groups : []
  const entities = Array.isArray(model.entities) ? model.entities : []
  const relations = Array.isArray(model.relations) ? model.relations : []

  const nodesById = new Map(nodes.map(node => [node.id, node]))
  const rolesById = new Map(roles.map(role => [role.id, role]))
  const departmentsById = new Map(departments.map(department => [department.id, department]))
  const positionsById = new Map(positions.map(position => [position.id, position]))
  const platformsById = new Map(platforms.map(platform => [platform.id, platform]))
  const entitiesById = new Map(entities.map(entity => [entity.id, entity]))
  const starts = nodes.filter(node => node.kind === 'start')
  const ends = nodes.filter(node => node.kind === 'end')

  if (nodes.length === 0) {
    add('error', '流程还没有任何节点，先补齐从触发到结束的主干。', { code: 'EMPTY' })
  }
  if (starts.length === 0) add('error', '缺少开始节点（kind: start），无法判断流程触发点。', { code: 'NO_START', hint: '加一个 start 节点，并说明触发方式。' })
  if (starts.length > 1) add('warning', `存在 ${starts.length} 个开始节点；一个业务场景通常只有一个入口，如果这是另一个业务场景，请为它单独建立流程图。`, { code: 'MULTI_START' })
  if (ends.length === 0) add('error', '缺少结束节点（kind: end），流程没有闭环。', { code: 'NO_END', hint: '至少补一个结束节点，并说明结束后的状态。' })

  const flowKeys = new Set()
  for (const flow of flows) {
    const from = nodesById.get(flow.from)
    const to = nodesById.get(flow.to)
    if (from === undefined) add('error', `连线 ${flow.id} 的起点 ${flow.from} 不存在。`, { entity: 'flow', entityId: flow.id, code: 'FLOW_FROM_MISSING' })
    if (to === undefined) add('error', `连线 ${flow.id} 的终点 ${flow.to} 不存在。`, { entity: 'flow', entityId: flow.id, code: 'FLOW_TO_MISSING' })
    const key = `${flow.from}->${flow.to}`
    if (flowKeys.has(key)) add('warning', `重复连线 ${flow.from} → ${flow.to}；删除多余的一条。`, { entity: 'flow', entityId: flow.id, code: 'DUPLICATE_FLOW' })
    flowKeys.add(key)
  }

  const validStartIds = starts.map(node => node.id)
  const validEndIds = ends.map(node => node.id)
  const forward = reachableFrom(nodes, flows, validStartIds)
  const backward = reachableTo(nodes, flows, validEndIds)

  for (const node of nodes) {
    if (!forward.has(node.id)) {
      add('error', `节点「${nameOf(node)}」从开始节点不可达。`, { entity: 'node', entityId: node.id, code: 'UNREACHABLE', hint: '补一条进入该节点的连线，或删除该节点。' })
    }
    if (!backward.has(node.id)) {
      add('error', `节点「${nameOf(node)}」无法到达任何结束节点。`, { entity: 'node', entityId: node.id, code: 'NOT_TERMINATING', hint: '补上后续连线，或让这个节点直接指向结束。' })
    }
    if (node.kind === 'start' && flows.some(flow => flow.to === node.id)) {
      add('error', `开始节点「${nameOf(node)}」不应有流入连线。`, { entity: 'node', entityId: node.id, code: 'START_INCOMING' })
    }
    if (node.kind === 'end' && flows.some(flow => flow.from === node.id)) {
      add('error', `结束节点「${nameOf(node)}」不应有流出连线。`, { entity: 'node', entityId: node.id, code: 'END_OUTGOING' })
    }
    if (node.description === undefined || node.description === '') {
      add('info', `节点「${nameOf(node)}」缺少业务说明。`, { entity: 'node', entityId: node.id, code: 'NO_DESCRIPTION' })
    }
    const platform = node.platform === undefined ? undefined : platformsById.get(node.platform)
    if (node.platform !== undefined && platform === undefined) {
      add('error', `节点「${nameOf(node)}」引用了未定义的平台 ${node.platform}。`, { entity: 'node', entityId: node.id, code: 'PLATFORM_MISSING' })
    }
    const humanPlatform = platform !== undefined && HUMAN_PLATFORMS.has(platform.kind)
    const systemPlatform = platform !== undefined && SYSTEM_PLATFORMS.has(platform.kind)
    if (humanPlatform && !node.position) {
      add('error', `节点「${nameOf(node)}」缺少部门职位。`, { entity: 'node', entityId: node.id, code: 'NO_POSITION', hint: '补 position，并在 positions 中定义部门与角色。' })
    }
    const executableTask = node.kind === 'task' || node.kind === 'subprocess'
    if (executableTask) {
      if (!node.platform) {
        add('error', `节点「${nameOf(node)}」缺少执行平台。`, { entity: 'node', entityId: node.id, code: 'NO_PLATFORM', hint: '补 platform，并在 platforms 中定义。' })
      }
      if (humanPlatform) {
        const rules = node.rules ?? []
        if (rules.length === 0) add('info', `节点「${nameOf(node)}」还没有业务逻辑处理规则。`, { entity: 'node', entityId: node.id, code: 'NO_RULES', hint: '补充校验、权限、时限、通知或异常处理规则。' })
        if (!node.form && INTERACTIVE_PLATFORMS.has(platform.kind)) {
          add('warning', `节点「${nameOf(node)}」没有关联表单；如无需录入可忽略。`, { entity: 'node', entityId: node.id, code: 'NO_FORM' })
        }
      } else if (systemPlatform) {
        const rules = node.rules ?? []
        if (rules.length === 0) add('info', `系统节点「${nameOf(node)}」还没有处理规则（触发、校验、异常、重试）。`, { entity: 'node', entityId: node.id, code: 'NO_RULES' })
      } else if (platform !== undefined) {
        add('warning', `节点「${nameOf(node)}」的平台「${nameOf(platform)}」未归类为系统或人工平台。`, { entity: 'node', entityId: node.id, code: 'PLATFORM_KIND_OTHER' })
      }
    } else if (!node.position && !systemPlatform && !humanPlatform) {
      add('warning', `节点「${nameOf(node)}」没有责任部门职位或系统平台；布局会从相邻节点推断。`, { entity: 'node', entityId: node.id, code: 'NO_OWNER' })
    }
    if (node.position !== undefined && !positionsById.has(node.position)) {
      add('error', `节点「${nameOf(node)}」引用了未定义的职位 ${node.position}。`, { entity: 'node', entityId: node.id, code: 'POSITION_MISSING' })
    }
    if (node.kind === 'decision' || node.kind === 'parallel') {
      const outgoing = flows.filter(flow => flow.from === node.id)
      const kindName = node.kind === 'decision' ? '条件网关' : '并行网关'
      if (outgoing.length < 2) add('error', `${kindName}「${nameOf(node)}」只有 ${outgoing.length} 条出线。`, { entity: 'node', entityId: node.id, code: 'GATEWAY_OUTGOING' })
      if (node.kind === 'decision') {
        if (!outgoing.some(flow => flow.isDefault)) {
          add('warning', `条件网关「${nameOf(node)}」没有默认分支；条件都不满足时会卡住。`, { entity: 'node', entityId: node.id, code: 'NO_DEFAULT' })
        }
        for (const flow of outgoing) {
          if (!flow.isDefault && (flow.condition === undefined || flow.condition === '')) {
            add('error', `条件网关「${nameOf(node)}」的出线 ${flow.id} 缺少条件表达式。`, { entity: 'flow', entityId: flow.id, code: 'NO_CONDITION' })
          }
        }
      }
    }
  }

  for (const form of forms) {
    const fields = form.fields ?? []
    if (fields.length === 0) {
      add('warning', `表单「${nameOf(form)}」没有字段。`, { entity: 'form', entityId: form.id, code: 'EMPTY_FORM' })
    }
    for (const field of fields) {
      if (!field.type) add('error', `表单「${nameOf(form)}」字段「${nameOf(field)}」缺少类型。`, { entity: 'field', entityId: field.id ?? '', code: 'NO_FIELD_TYPE' })
      if (field.required === undefined) add('info', `字段「${nameOf(field)}」未声明是否必填。`, { entity: 'field', entityId: field.id ?? '', code: 'NO_REQUIRED' })
    }
  }
  for (const node of nodes) {
    const documents = node.documents ?? []
    const names = new Set()
    for (const document of documents) {
      if (!document.name) {
        add('error', `节点「${nameOf(node)}」有单据缺少名称。`, { entity: 'node', entityId: node.id, code: 'NO_DOCUMENT_NAME' })
      }
      if (!document.category || document.category === 'other') {
        add('warning', `单据「${nameOf(document)}」未归入管理单据、作业单据或财务单据。`, { entity: 'node', entityId: node.id, code: 'DOCUMENT_CATEGORY' })
      }
      if (names.has(document.name)) {
        add('warning', `节点「${nameOf(node)}」重复登记单据「${nameOf(document)}」。`, { entity: 'node', entityId: node.id, code: 'DUPLICATE_DOCUMENT' })
      }
      names.add(document.name)
      const fields = document.fields ?? []
      if (fields.length === 0) {
        add('warning', `单据「${nameOf(document)}」没有字段。`, { entity: 'node', entityId: node.id, code: 'EMPTY_DOCUMENT' })
      }
      for (const field of fields) {
        if (!field.type) {
          add('error', `单据「${nameOf(document)}」字段「${nameOf(field)}」缺少类型。`, { entity: 'node', entityId: node.id, code: 'NO_DOCUMENT_FIELD_TYPE' })
        }
        if (field.required === undefined) {
          add('info', `单据字段「${nameOf(field)}」未声明是否必填。`, { entity: 'node', entityId: node.id, code: 'NO_DOCUMENT_FIELD_REQUIRED' })
        }
      }
    }
  }

  const roleIds = new Set(roles.map(role => role.id))
  const departmentIds = new Set(departments.map(department => department.id))
  const positionIds = new Set(positions.map(position => position.id))
  const platformIds = new Set(platforms.map(platform => platform.id))
  const formIds = new Set(forms.map(form => form.id))
  const usedRoles = new Set()
  const usedDepartments = new Set()
  const usedPositions = new Set()
  const usedPlatforms = new Set()
  const usedForms = new Set()

  for (const position of positions) {
    if (!position.department) {
      add('error', `职位「${nameOf(position)}」缺少所属部门。`, { entity: 'position', entityId: position.id, code: 'NO_POSITION_DEPARTMENT' })
    } else if (!departmentIds.has(position.department)) {
      add('error', `职位「${nameOf(position)}」引用了未定义的部门 ${position.department}。`, { entity: 'position', entityId: position.id, code: 'POSITION_DEPARTMENT_MISSING' })
    } else {
      usedDepartments.add(position.department)
    }
    if (!position.role) {
      add('error', `职位「${nameOf(position)}」缺少角色。`, { entity: 'position', entityId: position.id, code: 'NO_POSITION_ROLE' })
    } else if (!roleIds.has(position.role)) {
      add('error', `职位「${nameOf(position)}」引用了未定义的角色 ${position.role}。`, { entity: 'position', entityId: position.id, code: 'POSITION_ROLE_MISSING' })
    } else {
      usedRoles.add(position.role)
    }
  }

  for (const node of nodes) {
    if (node.position) usedPositions.add(node.position)
    if (node.platform) usedPlatforms.add(node.platform)
    if (node.form) {
      usedForms.add(node.form)
      if (!formIds.has(node.form)) add('error', `节点「${nameOf(node)}」引用了未定义的表单 ${node.form}。`, { entity: 'node', entityId: node.id, code: 'FORM_MISSING' })
    }
  }

  for (const role of roles) {
    if (!usedRoles.has(role.id)) add('warning', `角色「${nameOf(role)}」没有分配给任何职位。`, { entity: 'role', entityId: role.id, code: 'UNUSED_ROLE' })
  }
  for (const department of departments) {
    if (!usedDepartments.has(department.id)) add('warning', `部门「${nameOf(department)}」没有包含任何职位。`, { entity: 'department', entityId: department.id, code: 'UNUSED_DEPARTMENT' })
  }
  for (const position of positions) {
    if (!usedPositions.has(position.id)) add('warning', `职位「${nameOf(position)}」没有承担任何节点。`, { entity: 'position', entityId: position.id, code: 'UNUSED_POSITION' })
  }
  for (const platform of platforms) {
    if (!usedPlatforms.has(platform.id)) add('warning', `平台「${nameOf(platform)}」没有被任何节点使用。`, { entity: 'platform', entityId: platform.id, code: 'UNUSED_PLATFORM' })
    if (SYSTEM_PLATFORMS.has(platform.kind) && (platform.integration === undefined || platform.integration === '')) {
      add('warning', `平台「${nameOf(platform)}」没有说明集成方式（API/RPA/文件等）。`, { entity: 'platform', entityId: platform.id, code: 'NO_INTEGRATION' })
    }
  }
  for (const form of forms) {
    if (!usedForms.has(form.id)) add('info', `表单「${nameOf(form)}」没有被任何节点使用。`, { entity: 'form', entityId: form.id, code: 'UNUSED_FORM' })
  }

  const groupedNodes = new Map()
  for (const group of groups) {
    for (const nodeId of group.nodeIds ?? []) {
      if (!nodesById.has(nodeId)) add('error', `分组「${nameOf(group)}」引用了不存在的节点 ${nodeId}。`, { entity: 'group', entityId: group.id, code: 'GROUP_NODE_MISSING' })
      const owners = groupedNodes.get(nodeId) ?? []
      owners.push(group.id)
      groupedNodes.set(nodeId, owners)
    }
  }
  for (const [nodeId, owners] of groupedNodes) {
    if (owners.length > 1) add('info', `节点「${label(nodesById.get(nodeId))}」同时属于 ${owners.length} 个分组。`, { entity: 'node', entityId: nodeId, code: 'MULTI_GROUP' })
  }

  if (entities.length === 0) {
    add('info', '尚未生成 ER 关系模型与数据字典。', {
      code: 'NO_ER_MODEL',
      hint: '让模型分析表单、单据和业务对象，生成实体、字段、主键和关系。',
    })
  }
  const tableNames = new Map()
  for (const entity of entities) {
    const fields = Array.isArray(entity.fields) ? entity.fields : []
    if (fields.length === 0) {
      add('warning', `实体「${nameOf(entity)}」还没有字段。`, { entity: 'entity', entityId: entity.id, code: 'NO_ENTITY_FIELDS' })
    }
    if (!fields.some(field => field.primaryKey)) {
      add('warning', `实体「${nameOf(entity)}」没有声明主键。`, { entity: 'entity', entityId: entity.id, code: 'NO_PRIMARY_KEY' })
    }
    const tableName = entity.tableName || entity.id
    if (tableNames.has(tableName)) {
      add('warning', `实体表名「${tableName}」重复。`, { entity: 'entity', entityId: entity.id, code: 'DUPLICATE_TABLE_NAME' })
    }
    tableNames.set(tableName, entity)
    const fieldNames = new Map()
    let undocumented = 0
    for (const field of fields) {
      if (!field.name) add('error', `实体「${nameOf(entity)}」有字段缺少字段名。`, { entity: 'entity', entityId: entity.id, code: 'NO_ENTITY_FIELD_NAME' })
      if (!DATA_TYPES.includes(field.type)) add('error', `实体「${nameOf(entity)}」字段「${field.name ?? field.id ?? '?'}」数据类型无效。`, { entity: 'entity', entityId: entity.id, code: 'BAD_ENTITY_FIELD_TYPE' })
      if (field.name !== undefined && fieldNames.has(field.name)) {
        add('warning', `实体「${nameOf(entity)}」字段名「${field.name}」重复。`, { entity: 'entity', entityId: entity.id, code: 'DUPLICATE_ENTITY_FIELD' })
      }
      if (field.name !== undefined) fieldNames.set(field.name, field)
      if (!field.description) undocumented += 1
    }
    if (undocumented > 0) {
      add('info', `实体「${nameOf(entity)}」有 ${undocumented} 个字段缺少数据字典说明。`, { entity: 'entity', entityId: entity.id, code: 'FIELD_DESCRIPTION_MISSING' })
    }
  }
  if (entities.length > 0 && relations.length === 0) {
    add('warning', '还没有定义实体关系（1:1、1:N、N:1、N:M）。', { code: 'NO_RELATIONS', hint: '用 upsert-relation 补充实体之间的关系。' })
  }
  for (const relation of relations) {
    if (!RELATION_TYPES.includes(relation.type)) {
      add('error', `关系「${relation.id ?? '?'}」的类型无效。`, { entity: 'relation', entityId: relation.id ?? '', code: 'BAD_RELATION_TYPE' })
    }
    if (!entitiesById.has(relation.from)) {
      add('error', `关系「${relation.id ?? '?'}」引用了不存在的起点实体 ${relation.from}。`, { entity: 'relation', entityId: relation.id ?? '', code: 'RELATION_ENTITY_MISSING' })
    }
    if (!entitiesById.has(relation.to)) {
      add('error', `关系「${relation.id ?? '?'}」引用了不存在的终点实体 ${relation.to}。`, { entity: 'relation', entityId: relation.id ?? '', code: 'RELATION_ENTITY_MISSING' })
    }
    const fromEntity = entitiesById.get(relation.from)
    const toEntity = entitiesById.get(relation.to)
    if (relation.fromField && fromEntity !== undefined && !(fromEntity.fields ?? []).some(field => field.id === relation.fromField)) {
      add('error', `关系「${relation.id ?? '?'}」引用了起点实体不存在的字段 ${relation.fromField}。`, { entity: 'relation', entityId: relation.id ?? '', code: 'RELATION_FIELD_MISSING' })
    }
    if (relation.toField && toEntity !== undefined && !(toEntity.fields ?? []).some(field => field.id === relation.toField)) {
      add('error', `关系「${relation.id ?? '?'}」引用了终点实体不存在的字段 ${relation.toField}。`, { entity: 'relation', entityId: relation.id ?? '', code: 'RELATION_FIELD_MISSING' })
    }
  }

  if (!Array.isArray(model.triggers) || model.triggers.length === 0) {
    add('info', '还没有声明流程触发方式（事件/定时/人工/设备）。', { entity: 'process', code: 'NO_TRIGGER' })
  }
  if (!model.description) add('info', '流程缺少一句话描述。', { code: 'NO_PROCESS_DESCRIPTION' })
  if (!model.goal) add('info', '流程缺少业务目标。', { code: 'NO_GOAL' })

  const pathCount = starts.length > 0 && ends.length > 0 ? countPaths(nodes, flows, validStartIds, validEndIds) : 0
  if (starts.length > 0 && ends.length > 0 && pathCount === 0) {
    add('error', '从开始节点无法走到任何结束节点，流程未闭环。', { code: 'NO_PATH' })
  }

  const errors = issues.filter(issue => issue.severity === 'error').length
  const warnings = issues.filter(issue => issue.severity === 'warning').length
  const infos = issues.filter(issue => issue.severity === 'info').length
  const coverage = Math.max(0, Math.min(100, 100 - errors * 14 - warnings * 5 - infos * 1))

  const platformKindCounts = {}
  for (const node of nodes) {
    const platform = platformsById.get(node.platform)
    if (platform !== undefined) platformKindCounts[platform.kind] = (platformKindCounts[platform.kind] ?? 0) + 1
  }
  const rulesCount = nodes.reduce((sum, node) => sum + (node.rules ?? []).length, 0)
  const documentList = nodes.flatMap(node => node.documents ?? [])
  const documentsCount = documentList.length
  const documentFieldsCount = documentList.reduce((sum, document) => sum + (document.fields ?? []).length, 0)
  const documentCategories = { management: 0, operation: 0, financial: 0, other: 0 }
  for (const document of documentList) {
    if (documentCategories[document.category] !== undefined) documentCategories[document.category] += 1
  }
  const fieldsCount = forms.reduce((sum, form) => sum + (form.fields ?? []).length, 0)
  const entityFieldsCount = entities.reduce((sum, entity) => sum + (entity.fields ?? []).length, 0)

  return {
    issues,
    coverage,
    closed: errors === 0 && nodes.length > 0 && pathCount > 0,
    stats: {
      nodes: nodes.length,
      flows: flows.length,
      roles: roles.length,
      departments: departments.length,
      positions: positions.length,
      platforms: platforms.length,
      forms: forms.length,
      entities: entities.length,
      entityFields: entityFieldsCount,
      relations: relations.length,
      groups: groups.length,
      fields: fieldsCount,
      rules: rulesCount,
      documents: documentsCount,
      documentFields: documentFieldsCount,
      documentCategories,
      decisions: nodes.filter(node => node.kind === 'decision').length,
      paths: pathCount,
      platformKindCounts,
      errors,
      warnings,
      infos,
    },
  }
}
