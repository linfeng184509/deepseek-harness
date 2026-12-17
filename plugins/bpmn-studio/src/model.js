/**
 * Process model for the BPMN studio: the JSON document a model edits, plus the
 * operation applier that turns one `bpmn_edit` call into a consistent document.
 *
 * Ids are ASCII slugs supplied by the model or generated (`node-3`). References
 * (role, channel, system, form) are stored verbatim; validation reports missing
 * referents instead of failing the edit, so a model may create nodes before the
 * roles they will use.
 */

export const SCHEMA_VERSION = 3

export const NODE_KINDS = ['start', 'task', 'decision', 'parallel', 'timer', 'message', 'subprocess', 'end']
export const PLATFORM_KINDS = [
  'third-party', 'internal-system', 'offline', 'pc-browser', 'mobile', 'pda',
  'phone', 'kiosk', 'wechat', 'api', 'other',
]
export const SYSTEM_PLATFORM_KINDS = ['third-party', 'internal-system', 'api']
export const HUMAN_PLATFORM_KINDS = ['offline', 'pc-browser', 'mobile', 'pda', 'phone', 'kiosk', 'wechat']
export const INTEGRATIONS = ['api', 'webhook', 'db', 'rpa', 'file', 'manual', 'message', 'other']
export const ROLE_KINDS = ['internal', 'external', 'customer', 'supplier', 'system', 'device', 'other']
export const RULE_KINDS = [
  'validation', 'permission', 'approval', 'calculation', 'sla',
  'notification', 'exception', 'data-sync', 'assignment', 'other',
]
export const FIELD_TYPES = [
  'string', 'text', 'number', 'date', 'datetime', 'boolean', 'enum',
  'file', 'image', 'signature', 'reference', 'table', 'other',
]
export const FIELD_SOURCES = ['user', 'system', 'api', 'device']
export const DOCUMENT_CATEGORIES = ['management', 'operation', 'financial', 'other']
export const AUTOMATION = ['manual', 'semi-auto', 'auto', 'rpa', 'batch']
export const GROUP_KINDS = ['phase', 'subprocess', 'loop', 'exception', 'parallel', 'optional']
export const TRIGGER_KINDS = ['event', 'schedule', 'manual', 'api', 'message', 'device', 'other']
export const DATA_TYPES = [
  'string', 'text', 'integer', 'decimal', 'number', 'boolean', 'date', 'datetime',
  'enum', 'reference', 'file', 'json', 'other',
]
export const RELATION_TYPES = ['1:1', '1:N', 'N:1', 'N:M']

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const LIMITS = { name: 80, description: 2000, notes: 600, rule: 600, field: 200, duty: 400 }

const NODE_ALIASES = {
  startevent: 'start', endevent: 'end', usertask: 'task', servicetask: 'task',
  manualtask: 'task', sendtask: 'task', receivetask: 'message', gateway: 'decision',
  exclusivegateway: 'decision', parallelgateway: 'parallel', subprocess: 'subprocess',
  intermediatecatchevent: 'message',
}
const PLATFORM_ALIASES = {
  pc: 'pc-browser', web: 'pc-browser', browser: 'pc-browser', 'pc-browser': 'pc-browser',
  app: 'mobile', mobileapp: 'mobile', 'mobile-app': 'mobile',
  handheld: 'pda', scanner: 'pda', 'industrial-pda': 'pda', device: 'pda',
  paper: 'offline', 'off-line': 'offline', manual: 'offline',
  system: 'internal-system', internal: 'internal-system', 'internal-systems': 'internal-system',
  third_party: 'third-party', thirdparty: 'third-party', '3rd-party': 'third-party',
  saas: 'third-party', 'on-prem': 'internal-system', onsite: 'internal-system',
}

function fail(message) {
  throw new Error(message)
}

function text(value, max, field) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') fail(`${field} must be a string`)
  const trimmed = value.trim()
  if (trimmed.length > max) fail(`${field} is longer than ${max} characters`)
  return trimmed
}

function requiredText(value, max, field) {
  const out = text(value, max, field)
  if (out === undefined || out === '') fail(`${field} is required`)
  return out
}

function enumValue(value, allowed, field) {
  const raw = String(value ?? '').trim().toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-')
  if (allowed.includes(raw)) return raw
  fail(`${field} must be one of ${allowed.join(', ')} (received ${JSON.stringify(value)})`)
}

function nodeKind(value) {
  const raw = String(value ?? '').trim().toLowerCase().replace(/[\s_-]/g, '')
  const mapped = NODE_ALIASES[raw] ?? raw
  return enumValue(mapped, NODE_KINDS, 'kind')
}

function platformKind(value) {
  const raw = String(value ?? '').trim()
  const mapped = PLATFORM_ALIASES[raw.toLowerCase()] ?? raw.toLowerCase().replace(/\s+/g, '-')
  return enumValue(mapped, PLATFORM_KINDS, 'platform kind')
}

function idList(value, field) {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) fail(`${field} must be an array of ids`)
  return value.map((entry, index) => id(entry, `${field}[${index}]`))
}

function id(value, field) {
  const out = requiredText(value, 64, field)
  if (!ID_PATTERN.test(out)) fail(`${field} must match ${ID_PATTERN.source} (received ${JSON.stringify(value)})`)
  return out
}

function optionalId(value, field) {
  return value === undefined || value === null || value === '' ? undefined : id(value, field)
}

function stringArray(value, field, max = LIMITS.rule) {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) fail(`${field} must be an array of strings`)
  return value.map((entry, index) => requiredText(entry, max, `${field}[${index}]`)).filter(Boolean)
}

function byId(list, idValue) {
  return list.find(entry => entry.id === idValue)
}

function nextId(model, kind) {
  const counters = model.counters ?? (model.counters = {})
  for (;;) {
    counters[kind] = (counters[kind] ?? 0) + 1
    const candidate = `${kind}-${counters[kind]}`
    if (!allEntities(model).some(entry => entry.id === candidate)) return candidate
  }
}

function allEntities(model) {
  const list = [
    ...model.triggers, ...model.roles, ...model.departments, ...model.positions,
    ...model.platforms, ...model.forms, ...model.nodes, ...model.flows, ...model.groups,
    ...model.entities, ...model.relations,
  ]
  for (const form of model.forms) for (const field of form.fields ?? []) list.push(field)
  for (const node of model.nodes) {
    for (const rule of node.rules ?? []) list.push(rule)
    for (const document of node.documents ?? []) {
      list.push(document)
      for (const field of document.fields ?? []) list.push(field)
    }
  }
  for (const entity of model.entities) for (const field of entity.fields ?? []) list.push(field)
  return list
}

function normalizeTrigger(input, index) {
  return {
    id: optionalId(input.id, `triggers[${index}].id`),
    name: requiredText(input.name, LIMITS.name, `triggers[${index}].name`),
    kind: input.kind === undefined ? 'event' : enumValue(input.kind, TRIGGER_KINDS, `triggers[${index}].kind`),
    detail: text(input.detail, LIMITS.description, `triggers[${index}].detail`) ?? '',
  }
}

function normalizeRule(input, index) {
  return {
    id: optionalId(input.id, `rules[${index}].id`),
    name: requiredText(input.name, LIMITS.name, `rules[${index}].name`),
    kind: input.kind === undefined ? 'other' : enumValue(input.kind, RULE_KINDS, `rules[${index}].kind`),
    condition: text(input.condition, LIMITS.rule, `rules[${index}].condition`) ?? '',
    action: requiredText(input.action, LIMITS.rule, `rules[${index}].action`),
    exception: text(input.exception, LIMITS.rule, `rules[${index}].exception`) ?? '',
    notes: text(input.notes, LIMITS.rule, `rules[${index}].notes`) ?? '',
  }
}

function normalizeField(input, index, prefix) {
  const where = `${prefix}[${index}]`
  const type = enumValue(input.type, FIELD_TYPES, `${where}.type`)
  const out = {
    id: optionalId(input.id, `${where}.id`),
    label: requiredText(input.label, LIMITS.name, `${where}.label`),
    type,
    required: input.required === undefined ? false : Boolean(input.required),
    source: input.source === undefined ? 'user' : enumValue(input.source, FIELD_SOURCES, `${where}.source`),
    rules: text(input.rules, LIMITS.field, `${where}.rules`) ?? '',
    options: stringArray(input.options, `${where}.options`, LIMITS.name) ?? [],
  }
  if (out.type === 'enum' && out.options.length === 0) {
    fail(`${where}.options is required for an enum field`)
  }
  return out
}

function normalizeDocument(input, index, prefix) {
  const where = `${prefix}[${index}]`
  const fields = Array.isArray(input.fields)
    ? input.fields.map((field, i) => normalizeField(field, i, `${where}.fields`))
    : undefined
  return {
    id: optionalId(input.id, `${where}.id`),
    name: requiredText(input.name, LIMITS.name, `${where}.name`),
    category: input.category === undefined ? 'other' : enumValue(input.category, DOCUMENT_CATEGORIES, `${where}.category`),
    code: text(input.code, LIMITS.field, `${where}.code`) ?? '',
    timing: text(input.timing, LIMITS.field, `${where}.timing`) ?? '',
    notes: text(input.notes, LIMITS.notes, `${where}.notes`) ?? '',
    fields,
  }
}

function relationType(value) {
  const raw = String(value ?? '').trim().toLowerCase().replace(/\s+/g, '')
  const aliases = {
    '1:1': '1:1', '1-1': '1:1', 'one-to-one': '1:1',
    '1:n': '1:N', '1-n': '1:N', 'one-to-many': '1:N',
    'n:1': 'N:1', 'n-1': 'N:1', 'many-to-one': 'N:1',
    'n:m': 'N:M', 'n-m': 'N:M', 'many-to-many': 'N:M',
  }
  const mapped = aliases[raw]
  if (mapped === undefined) {
    fail(`relation type must be one of ${RELATION_TYPES.join(', ')} (received ${JSON.stringify(value)})`)
  }
  return mapped
}

function normalizeErField(input, index, prefix) {
  const where = `${prefix}[${index}]`
  const name = requiredText(input.name, LIMITS.name, `${where}.name`)
  return {
    id: optionalId(input.id, `${where}.id`),
    name,
    label: text(input.label, LIMITS.name, `${where}.label`) ?? name,
    type: enumValue(input.type, DATA_TYPES, `${where}.type`),
    length: text(input.length, LIMITS.field, `${where}.length`) ?? '',
    required: input.required === undefined ? false : Boolean(input.required),
    primaryKey: input.primaryKey === undefined ? false : Boolean(input.primaryKey),
    foreignKey: input.foreignKey === undefined ? false : Boolean(input.foreignKey),
    defaultValue: text(input.defaultValue, LIMITS.field, `${where}.defaultValue`) ?? '',
    description: text(input.description, LIMITS.rule, `${where}.description`) ?? '',
  }
}

function normalizeRelation(input, index, prefix) {
  const where = `${prefix}[${index}]`
  return {
    id: optionalId(input.id, `${where}.id`),
    from: id(input.from, `${where}.from`),
    to: id(input.to, `${where}.to`),
    type: input.type === undefined ? '1:N' : relationType(input.type),
    fromField: optionalId(input.fromField, `${where}.fromField`),
    toField: optionalId(input.toField, `${where}.toField`),
    description: text(input.description, LIMITS.rule, `${where}.description`) ?? '',
  }
}

function blankModel(idValue, name) {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: idValue,
    name,
    description: '',
    goal: '',
    domain: '',
    notes: '',
    triggers: [],
    roles: [],
    departments: [],
    positions: [],
    platforms: [],
    forms: [],
    nodes: [],
    flows: [],
    groups: [],
    entities: [],
    relations: [],
    counters: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Create an empty process document.
 * @param idValue - ASCII slug identifying the process.
 * @param name - display name.
 * @returns a fresh model.
 */
export function createModel(idValue, name) {
  return blankModel(id(idValue, 'process'), requiredText(name, LIMITS.name, 'name'))
}

/**
 * Normalize a model read from disk so older or hand-edited documents still load.
 * @param raw - parsed JSON document.
 * @returns the normalized model.
 */
export function normalizeModel(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) fail('process document must be a JSON object')
  const model = blankModel(id(raw.id, 'id'), requiredText(raw.name, LIMITS.name, 'name'))
  model.description = text(raw.description, LIMITS.description, 'description') ?? ''
  model.goal = text(raw.goal, LIMITS.description, 'goal') ?? ''
  model.domain = text(raw.domain, LIMITS.name, 'domain') ?? ''
  model.notes = text(raw.notes, LIMITS.description, 'notes') ?? ''
  model.createdAt = typeof raw.createdAt === 'string' ? raw.createdAt : model.createdAt
  model.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : model.updatedAt
  model.counters = raw.counters !== null && typeof raw.counters === 'object' ? { ...raw.counters } : {}
  for (const key of ['triggers', 'roles', 'forms', 'flows', 'groups', 'entities', 'relations']) {
    if (!Array.isArray(raw[key])) continue
    model[key] = raw[key]
  }

  let systemMap = new Map()
  let channelMap = new Map()
  if (Array.isArray(raw.platforms)) {
    model.platforms = raw.platforms
  } else {
    const migrated = migratePlatforms(raw)
    model.platforms = migrated.platforms
    systemMap = migrated.systemMap
    channelMap = migrated.channelMap
  }

  if (Array.isArray(raw.departments)) model.departments = raw.departments
  const rolePosition = new Map()
  if (Array.isArray(raw.positions)) {
    model.positions = raw.positions
    for (const position of model.positions) {
      if (position !== null && typeof position === 'object' && typeof position.role === 'string') {
        rolePosition.set(position.role, position.id)
      }
    }
  } else if (model.roles.length > 0) {
    const deptId = model.departments[0]?.id ?? 'dept-default'
    if (model.departments.length === 0) {
      model.departments = [{ id: deptId, name: '默认部门', description: '', notes: '' }]
    }
    model.positions = model.roles.map((role, index) => {
      const positionId = `pos-${index + 1}`
      rolePosition.set(role.id, positionId)
      return {
        id: positionId,
        name: typeof role.name === 'string' ? role.name : role.id,
        department: deptId,
        role: role.id,
        duties: typeof role.duties === 'string' ? role.duties : '',
        notes: '',
      }
    })
  }

  if (Array.isArray(raw.nodes)) {
    model.nodes = raw.nodes.map(node => {
      if (node === null || typeof node !== 'object' || Array.isArray(node)) return node
      const copy = { ...node }
      const legacyPlatform = copy.platform
        ?? (typeof copy.system === 'string' ? systemMap.get(copy.system) : undefined)
        ?? (typeof copy.channel === 'string' ? channelMap.get(copy.channel) : undefined)
      if (legacyPlatform !== undefined) copy.platform = legacyPlatform
      if (copy.position === undefined && typeof copy.role === 'string') {
        copy.position = rolePosition.get(copy.role)
      }
      delete copy.channel
      delete copy.system
      delete copy.role
      delete copy.executor
      return copy
    })
  }
  return model
}

function migrateSystemKind(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw === 'third-party' || raw === 'third_party' || raw === 'saas') return 'third-party'
  if (raw === 'internal' || raw === 'on-prem' || raw === 'onprem') return 'internal-system'
  if (raw === 'device') return 'pda'
  if (raw === 'api') return 'api'
  return 'other'
}

function migrateChannelKind(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw === 'pc-browser' || raw === 'pc' || raw === 'web' || raw === 'browser') return 'pc-browser'
  if (raw === 'mobile' || raw === 'app' || raw === 'mobileapp') return 'mobile'
  if (raw === 'pda' || raw === 'handheld' || raw === 'scanner') return 'pda'
  if (raw === 'phone') return 'phone'
  if (raw === 'paper' || raw === 'offline') return 'offline'
  if (raw === 'kiosk' || raw === 'wechat' || raw === 'api') return raw
  return 'other'
}

function migratePlatforms(raw) {
  const platforms = []
  const systemMap = new Map()
  const channelMap = new Map()
  const usedIds = new Set()
  const uniqueId = (value, suffix) => {
    let candidate = value
    let index = 1
    while (usedIds.has(candidate)) candidate = `${value}-${suffix}${index++}`
    usedIds.add(candidate)
    return candidate
  }
  for (const system of Array.isArray(raw.systems) ? raw.systems : []) {
    if (system === null || typeof system !== 'object' || typeof system.id !== 'string') continue
    const platformId = uniqueId(system.id, 'sys')
    systemMap.set(system.id, platformId)
    platforms.push({
      id: platformId,
      name: typeof system.name === 'string' ? system.name : system.id,
      kind: migrateSystemKind(system.kind),
      integration: typeof system.integration === 'string' ? system.integration : '',
      endpoint: typeof system.endpoint === 'string' ? system.endpoint : '',
      description: typeof system.description === 'string' ? system.description : '',
      notes: '',
    })
  }
  for (const channel of Array.isArray(raw.channels) ? raw.channels : []) {
    if (channel === null || typeof channel !== 'object' || typeof channel.id !== 'string') continue
    const platformId = uniqueId(channel.id, 'ch')
    channelMap.set(channel.id, platformId)
    platforms.push({
      id: platformId,
      name: typeof channel.name === 'string' ? channel.name : channel.id,
      kind: migrateChannelKind(channel.kind),
      integration: '',
      endpoint: '',
      description: typeof channel.notes === 'string' ? channel.notes : '',
      notes: '',
    })
  }
  return { platforms, systemMap, channelMap }
}

function upsert(list, incoming, kind, model) {
  const existing = incoming.id === undefined ? undefined : byId(list, incoming.id)
  if (existing === undefined) {
    const created = { ...(DEFAULTS[kind] ?? {}), ...incoming, id: incoming.id ?? nextId(model, kind) }
    list.push(created)
    return created
  }
  for (const [key, value] of Object.entries(incoming)) {
    if (key === 'id' || value === undefined) continue
    existing[key] = value
  }
  return existing
}

const DEFAULTS = {
  role: { kind: 'internal', duties: '', notes: '' },
  dept: { description: '', notes: '' },
  pos: { duties: '', notes: '' },
  platform: { kind: 'other', integration: '', endpoint: '', description: '', notes: '' },
  form: { fields: [], notes: '' },
  node: { kind: 'task', description: '', sla: '', inputs: [], outputs: [], rules: [], documents: [] },
  flow: { condition: '', label: '', isDefault: false },
  group: { kind: 'phase', nodeIds: [], notes: '' },
  entity: { tableName: '', description: '', source: '', fields: [] },
  relation: { type: '1:N', fromField: '', toField: '', description: '' },
}

function merge(list, idValue, patch) {
  const existing = byId(list, idValue)
  if (existing === undefined) fail(`${idValue} does not exist`)
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    existing[key] = value
  }
  return existing
}

function normalizeGroup(input, index) {
  return {
    id: optionalId(input.id, `ops[${index}].id`),
    name: requiredText(input.name, LIMITS.name, `ops[${index}].name`),
    kind: input.kind === undefined ? undefined : enumValue(input.kind, GROUP_KINDS, `ops[${index}].kind`),
    nodeIds: idList(input.nodeIds, `ops[${index}].nodeIds`),
    notes: text(input.notes, LIMITS.notes, `ops[${index}].notes`),
  }
}

const REMOVABLE = [
  'trigger', 'role', 'department', 'position', 'platform', 'form', 'field',
  'node', 'flow', 'group', 'document', 'document-field', 'entity', 'entity-field', 'relation',
]

/**
 * Apply one batch of operations to a model in place.
 * @param model - normalized process document.
 * @param ops - operation objects; every supported `op` is documented on the `bpmn_edit` tool.
 * @returns the same model after the batch.
 * @throws Error naming the failing operation when an argument is invalid.
 */
export function applyOps(model, ops) {
  if (!Array.isArray(ops) || ops.length === 0) fail('ops must be a non-empty array')
  ops.forEach((rawOp, index) => {
    const where = `ops[${index}]`
    if (rawOp === null || typeof rawOp !== 'object') fail(`${where} must be an object`)
    const op = String(rawOp.op ?? '').trim()
    if (op === '') fail(`${where}.op is required`)

    switch (op) {
      case 'set-process': {
        const patch = {
          name: text(rawOp.name, LIMITS.name, `${where}.name`),
          description: text(rawOp.description, LIMITS.description, `${where}.description`),
          goal: text(rawOp.goal, LIMITS.description, `${where}.goal`),
          domain: text(rawOp.domain, LIMITS.name, `${where}.domain`),
          notes: text(rawOp.notes, LIMITS.description, `${where}.notes`),
        }
        for (const [key, value] of Object.entries(patch)) if (value !== undefined && value !== '') model[key] = value
        if (Array.isArray(rawOp.triggers)) {
          model.triggers = rawOp.triggers.map((trigger, i) => {
            const normalized = normalizeTrigger(trigger, i)
            if (normalized.id === undefined) normalized.id = nextId(model, 'trigger')
            return normalized
          })
        }
        break
      }
      case 'upsert-role': {
        const incoming = {
          id: optionalId(rawOp.id, `${where}.id`),
          name: requiredText(rawOp.name, LIMITS.name, `${where}.name`),
          kind: rawOp.kind === undefined ? undefined : enumValue(rawOp.kind, ROLE_KINDS, `${where}.kind`),
          duties: text(rawOp.duties, LIMITS.duty, `${where}.duties`),
          notes: text(rawOp.notes, LIMITS.notes, `${where}.notes`),
        }
        upsert(model.roles, incoming, 'role', model)
        break
      }
      case 'upsert-department': {
        const incoming = {
          id: optionalId(rawOp.id, `${where}.id`),
          name: requiredText(rawOp.name, LIMITS.name, `${where}.name`),
          description: text(rawOp.description, LIMITS.description, `${where}.description`),
          notes: text(rawOp.notes, LIMITS.notes, `${where}.notes`),
        }
        upsert(model.departments, incoming, 'dept', model)
        break
      }
      case 'upsert-position': {
        const incoming = {
          id: optionalId(rawOp.id, `${where}.id`),
          name: requiredText(rawOp.name, LIMITS.name, `${where}.name`),
          department: id(rawOp.department, `${where}.department`),
          role: id(rawOp.role, `${where}.role`),
          duties: text(rawOp.duties, LIMITS.duty, `${where}.duties`),
          notes: text(rawOp.notes, LIMITS.notes, `${where}.notes`),
        }
        upsert(model.positions, incoming, 'pos', model)
        break
      }
      case 'upsert-platform': {
        const incoming = {
          id: optionalId(rawOp.id, `${where}.id`),
          name: requiredText(rawOp.name, LIMITS.name, `${where}.name`),
          kind: rawOp.kind === undefined ? undefined : platformKind(rawOp.kind),
          integration: rawOp.integration === undefined ? undefined : enumValue(rawOp.integration, INTEGRATIONS, `${where}.integration`),
          endpoint: text(rawOp.endpoint, LIMITS.description, `${where}.endpoint`),
          description: text(rawOp.description, LIMITS.description, `${where}.description`),
          notes: text(rawOp.notes, LIMITS.notes, `${where}.notes`),
        }
        upsert(model.platforms, incoming, 'platform', model)
        break
      }
      case 'upsert-form': {
        const idValue = optionalId(rawOp.id, `${where}.id`)
        const existing = idValue === undefined ? undefined : byId(model.forms, idValue)
        const fields = Array.isArray(rawOp.fields)
          ? rawOp.fields.map((field, i) => normalizeField(field, i, `${where}.fields`))
          : existing?.fields ?? []
        const incoming = {
          id: idValue,
          name: requiredText(rawOp.name, LIMITS.name, `${where}.name`),
          fields,
          notes: text(rawOp.notes, LIMITS.notes, `${where}.notes`),
        }
        const saved = upsert(model.forms, incoming, 'form', model)
        for (const field of saved.fields) if (field.id === undefined) field.id = nextId(model, 'field')
        break
      }
      case 'upsert-form-field': {
        const formId = id(rawOp.form, `${where}.form`)
        const form = byId(model.forms, formId)
        if (form === undefined) fail(`${where}.form: form ${formId} does not exist`)
        const field = normalizeField(rawOp.field ?? {}, 0, `${where}.field`)
        const existing = field.id === undefined ? undefined : byId(form.fields, field.id)
        if (existing === undefined) {
          field.id = field.id ?? nextId(model, 'field')
          form.fields.push(field)
        } else {
          Object.assign(existing, field, { id: existing.id })
        }
        break
      }
      case 'upsert-entity': {
        const idValue = optionalId(rawOp.id, `${where}.id`)
        const existing = idValue === undefined ? undefined : byId(model.entities, idValue)
        const fields = Array.isArray(rawOp.fields)
          ? rawOp.fields.map((field, i) => normalizeErField(field, i, `${where}.fields`))
          : existing?.fields ?? []
        const incoming = {
          id: idValue,
          name: requiredText(rawOp.name, LIMITS.name, `${where}.name`),
          tableName: text(rawOp.tableName, LIMITS.name, `${where}.tableName`),
          description: text(rawOp.description, LIMITS.description, `${where}.description`),
          source: text(rawOp.source, LIMITS.field, `${where}.source`),
          fields,
        }
        const saved = upsert(model.entities, incoming, 'entity', model)
        for (const field of saved.fields) if (field.id === undefined) field.id = nextId(model, 'er-field')
        break
      }
      case 'upsert-entity-field': {
        const entityId = id(rawOp.entity, `${where}.entity`)
        const entity = byId(model.entities, entityId)
        if (entity === undefined) fail(`${where}.entity: entity ${entityId} does not exist`)
        entity.fields = entity.fields ?? []
        const field = normalizeErField(rawOp.field ?? {}, 0, `${where}.field`)
        const existing = field.id === undefined
          ? entity.fields.find(entry => entry.name === field.name)
          : byId(entity.fields, field.id)
        if (existing === undefined) {
          field.id = field.id ?? nextId(model, 'er-field')
          entity.fields.push(field)
        } else {
          Object.assign(existing, field, { id: existing.id })
        }
        break
      }
      case 'upsert-relation': {
        const incoming = normalizeRelation(rawOp, index, 'ops')
        if (incoming.from === incoming.to) fail(`${where}: a relation cannot connect an entity to itself`)
        const existing = incoming.id === undefined
          ? model.relations.find(relation => relation.from === incoming.from && relation.to === incoming.to && relation.type === incoming.type)
          : byId(model.relations, incoming.id)
        upsert(model.relations, { ...incoming, id: existing?.id ?? incoming.id }, 'relation', model)
        break
      }
      case 'upsert-node': {
        const rules = Array.isArray(rawOp.rules)
          ? rawOp.rules.map((rule, i) => {
            const normalized = normalizeRule(rule, i)
            if (normalized.id === undefined) normalized.id = nextId(model, 'rule')
            return normalized
          })
          : undefined
        const documents = Array.isArray(rawOp.documents)
          ? rawOp.documents.map((document, i) => {
            const normalized = normalizeDocument(document, i, `${where}.documents`)
            if (normalized.id === undefined) normalized.id = nextId(model, 'doc')
            normalized.fields = normalized.fields ?? []
            for (const field of normalized.fields) if (field.id === undefined) field.id = nextId(model, 'field')
            return normalized
          })
          : undefined
        const incoming = {
          id: optionalId(rawOp.id, `${where}.id`),
          name: requiredText(rawOp.name, LIMITS.name, `${where}.name`),
          kind: rawOp.kind === undefined ? undefined : nodeKind(rawOp.kind),
          platform: optionalId(rawOp.platform, `${where}.platform`),
          position: optionalId(rawOp.position, `${where}.position`),
          form: optionalId(rawOp.form, `${where}.form`),
          description: text(rawOp.description, LIMITS.description, `${where}.description`),
          automation: rawOp.automation === undefined ? undefined : enumValue(rawOp.automation, AUTOMATION, `${where}.automation`),
          sla: text(rawOp.sla, LIMITS.notes, `${where}.sla`),
          inputs: stringArray(rawOp.inputs, `${where}.inputs`),
          outputs: stringArray(rawOp.outputs, `${where}.outputs`),
          rules,
          documents,
        }
        upsert(model.nodes, incoming, 'node', model)
        break
      }
      case 'upsert-document': {
        const nodeId = id(rawOp.node, `${where}.node`)
        const node = byId(model.nodes, nodeId)
        if (node === undefined) fail(`${where}.node: node ${nodeId} does not exist`)
        node.documents = node.documents ?? []
        const document = normalizeDocument(rawOp.document ?? {}, 0, `${where}.document`)
        const existing = document.id === undefined ? undefined : byId(node.documents, document.id)
        if (existing === undefined) {
          document.id = document.id ?? nextId(model, 'doc')
          document.fields = document.fields ?? []
          for (const field of document.fields) if (field.id === undefined) field.id = nextId(model, 'field')
          node.documents.push(document)
        } else {
          Object.assign(existing, document, {
            id: existing.id,
            fields: document.fields ?? existing.fields ?? [],
          })
          for (const field of existing.fields) if (field.id === undefined) field.id = nextId(model, 'field')
        }
        break
      }
      case 'upsert-document-field': {
        const nodeId = id(rawOp.node, `${where}.node`)
        const node = byId(model.nodes, nodeId)
        if (node === undefined) fail(`${where}.node: node ${nodeId} does not exist`)
        const documentId = id(rawOp.document, `${where}.document`)
        const document = byId(node.documents ?? [], documentId)
        if (document === undefined) fail(`${where}.document: document ${documentId} does not exist on node ${nodeId}`)
        document.fields = document.fields ?? []
        const field = normalizeField(rawOp.field ?? {}, 0, `${where}.field`)
        const existing = field.id === undefined ? undefined : byId(document.fields, field.id)
        if (existing === undefined) {
          field.id = field.id ?? nextId(model, 'field')
          document.fields.push(field)
        } else {
          Object.assign(existing, field, { id: existing.id })
        }
        break
      }
      case 'upsert-flow': {
        const from = id(rawOp.from, `${where}.from`)
        const to = id(rawOp.to, `${where}.to`)
        if (from === to) fail(`${where}: a flow cannot connect a node to itself`)
        const existing = rawOp.id === undefined
          ? model.flows.find(flow => flow.from === from && flow.to === to)
          : byId(model.flows, id(rawOp.id, `${where}.id`))
        const incoming = {
          id: existing?.id,
          from,
          to,
          condition: text(rawOp.condition, LIMITS.rule, `${where}.condition`),
          label: text(rawOp.label, LIMITS.name, `${where}.label`),
          isDefault: rawOp.isDefault === undefined ? undefined : Boolean(rawOp.isDefault),
        }
        upsert(model.flows, incoming, 'flow', model)
        break
      }
      case 'upsert-group': {
        const incoming = normalizeGroup(rawOp, index)
        upsert(model.groups, incoming, 'group', model)
        break
      }
      case 'remove': {
        const entity = enumValue(rawOp.entity, REMOVABLE, `${where}.entity`)
        const target = id(rawOp.id, `${where}.id`)
        if (entity === 'field') {
          const formId = id(rawOp.form, `${where}.form`)
          const form = byId(model.forms, formId)
          if (form === undefined) fail(`${where}.form: form ${formId} does not exist`)
          form.fields = form.fields.filter(field => field.id !== target)
          break
        }
        if (entity === 'document') {
          const nodeId = id(rawOp.node, `${where}.node`)
          const node = byId(model.nodes, nodeId)
          if (node === undefined) fail(`${where}.node: node ${nodeId} does not exist`)
          const documents = node.documents ?? []
          const kept = documents.filter(document => document.id !== target)
          if (kept.length === documents.length) fail(`${where}: document ${target} does not exist on node ${nodeId}`)
          node.documents = kept
          break
        }
        if (entity === 'document-field') {
          const nodeId = id(rawOp.node, `${where}.node`)
          const node = byId(model.nodes, nodeId)
          if (node === undefined) fail(`${where}.node: node ${nodeId} does not exist`)
          const documentId = id(rawOp.document, `${where}.document`)
          const document = byId(node.documents ?? [], documentId)
          if (document === undefined) fail(`${where}.document: document ${documentId} does not exist`)
          const fields = document.fields ?? []
          const kept = fields.filter(field => field.id !== target)
          if (kept.length === fields.length) fail(`${where}: field ${target} does not exist on document ${documentId}`)
          document.fields = kept
          break
        }
        if (entity === 'entity') {
          const before = model.entities.length
          model.entities = model.entities.filter(entry => entry.id !== target)
          if (model.entities.length === before) fail(`${where}: entity ${target} does not exist`)
          model.relations = model.relations.filter(relation => relation.from !== target && relation.to !== target)
          break
        }
        if (entity === 'entity-field') {
          const entityId = id(rawOp.owner ?? rawOp.entityId, `${where}.owner`)
          const owner = byId(model.entities, entityId)
          if (owner === undefined) fail(`${where}.owner: entity ${entityId} does not exist`)
          const fields = owner.fields ?? []
          const kept = fields.filter(field => field.id !== target)
          if (kept.length === fields.length) fail(`${where}: field ${target} does not exist on entity ${entityId}`)
          owner.fields = kept
          for (const relation of model.relations) {
            if (relation.from === entityId && relation.fromField === target) relation.fromField = undefined
            if (relation.to === entityId && relation.toField === target) relation.toField = undefined
          }
          break
        }
        if (entity === 'relation') {
          const before = model.relations.length
          model.relations = model.relations.filter(entry => entry.id !== target)
          if (model.relations.length === before) fail(`${where}: relation ${target} does not exist`)
          break
        }
        const list = {
          trigger: model.triggers, role: model.roles, department: model.departments,
          position: model.positions, platform: model.platforms, form: model.forms,
          node: model.nodes, flow: model.flows, group: model.groups,
        }[entity]
        const before = list.length
        const kept = list.filter(entry => entry.id !== target)
        if (kept.length === before) fail(`${where}: ${entity} ${target} does not exist`)
        list.length = 0
        list.push(...kept)
        break
      }
      default:
        fail(`${where}.op: unsupported operation ${JSON.stringify(op)}`)
    }
  })
  model.updatedAt = new Date().toISOString()
  return model
}

/**
 * Apply operations to an existing document or create one first.
 * @param current - document read from disk, or undefined to create one.
 * @param processId - ASCII slug.
 * @param ops - operations for {@link applyOps}.
 * @param title - name used when creating a document.
 * @returns the updated document.
 */
export function editModel(current, processId, ops, title) {
  const model = current ?? createModel(processId, title ?? processId)
  if (current === undefined && typeof title === 'string' && title.trim() !== '') model.name = title.trim()
  return applyOps(model, ops)
}

/** Error message helper shared by the host half. */
export function isUserError(error) {
  return error instanceof Error
}
