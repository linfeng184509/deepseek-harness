const CARRIER_KINDS = new Set([
  'class', 'interface', 'component', 'module', 'function', 'method',
  'type', 'enum', 'record', 'variable', 'file',
])

const CHECK_DEFS = [
  ['context', '需求澄清上下文'],
  ['roles', '角色与职责'],
  ['interactions', '交互与交互数据结构'],
  ['data-structures', '数据结构定义'],
  ['file-mapping', '角色/交互/文件载体映射'],
  ['dependencies', '文件依赖'],
  ['execution', '执行计划（文件操作顺序）'],
  ['model-coverage', '方案模型覆盖'],
]

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function refKey(value) {
  if (typeof value === 'string') return value
  if (isObject(value)) return typeof value.id === 'string' ? value.id : (typeof value.name === 'string' ? value.name : undefined)
  return undefined
}

function findEntry(map, ref) {
  const key = refKey(ref)
  if (key === undefined) return undefined
  if (map.has(key)) return [key, map.get(key)]
  for (const [id, item] of map) {
    if (isObject(item) && item.name === key) return [id, item]
  }
  return undefined
}

function resolveRel(analyzer, input) {
  try {
    return analyzer.resolveInput(input).rel
  } catch {
    return undefined
  }
}

function checkStatus(entry) {
  if (entry.skipped === true) return 'skipped'
  if (entry.errors.length > 0) return 'fail'
  if (entry.warnings.length > 0) return 'warn'
  return 'pass'
}

/**
 * Validate the role → interaction → data structure → file carrier/method model,
 * file dependencies, and the file-operation execution plan.
 * @returns {{errors: string[], warnings: string[], checks: object[]}}
 */
export async function validatePlanModel(plan, analyzer) {
  const errors = []
  const warnings = []
  const checks = new Map()
  for (const [id, label] of CHECK_DEFS) checks.set(id, { id, label, errors: [], warnings: [], skipped: false })
  const check = id => checks.get(id)
  const error = (id, message) => {
    errors.push(message)
    check(id).errors.push(message)
  }
  const warn = (id, message) => {
    warnings.push(message)
    check(id).warnings.push(message)
  }

  const files = Array.isArray(plan.files) ? plan.files : []
  const hasCarriers = files.some(file => isObject(file) && Array.isArray(file.carriers))
  const hasMethods = files.some(file => isObject(file) && Array.isArray(file.methods))
  const hasDependencies = files.some(file => isObject(file) && Array.isArray(file.dependsOn))
  const hasRoles = Array.isArray(plan.roles)
  const hasInteractions = Array.isArray(plan.interactions)
  const hasDataStructures = Array.isArray(plan.dataStructures)
  const hasExecution = Array.isArray(plan.execution)
  const rich = hasRoles || hasInteractions || hasDataStructures || hasCarriers || hasMethods || hasExecution

  validateClarification(plan, error, warn)

  if (!rich) {
    for (const id of ['roles', 'interactions', 'data-structures', 'file-mapping', 'dependencies', 'execution', 'model-coverage']) {
      check(id).skipped = true
    }
    return finalize(errors, warnings, checks)
  }

  if (!hasRoles) check('roles').skipped = true
  if (!hasInteractions) check('interactions').skipped = true
  if (!hasDataStructures) check('data-structures').skipped = true
  if (!hasCarriers && !hasMethods) check('file-mapping').skipped = true
  if (!hasDependencies) check('dependencies').skipped = true
  if (!hasExecution) check('execution').skipped = true

  const roleMap = new Map()
  for (const [index, role] of (Array.isArray(plan.roles) ? plan.roles : []).entries()) {
    if (!isObject(role)) {
      error('roles', `roles[${index}] must be an object`)
      continue
    }
    const id = refKey(role)
    if (id === undefined) {
      error('roles', `roles[${index}] needs id or name`)
      continue
    }
    if (roleMap.has(id)) error('roles', `duplicate role id: ${id}`)
    else roleMap.set(id, role)
    if (typeof role.responsibility !== 'string' || role.responsibility.trim() === '') {
      error('roles', `role ${id} needs responsibility`)
    }
    if (role.interactions !== undefined && !Array.isArray(role.interactions)) {
      error('roles', `role ${id}.interactions must be an array`)
    } else if ((role.interactions ?? []).length === 0) {
      warn('roles', `role ${id} has no interactions`)
    }
  }

  const dataStructures = Array.isArray(plan.dataStructures) ? plan.dataStructures : []
  const dsMap = new Map()
  for (const [index, item] of dataStructures.entries()) {
    if (!isObject(item)) {
      error('data-structures', `dataStructures[${index}] must be an object`)
      continue
    }
    const id = refKey(item)
    if (id === undefined) {
      error('data-structures', `dataStructures[${index}] needs id or name`)
      continue
    }
    if (dsMap.has(id)) error('data-structures', `duplicate data structure id: ${id}`)
    else dsMap.set(id, item)
    if (item.fields !== undefined) {
      if (!Array.isArray(item.fields)) error('data-structures', `data structure ${id}.fields must be an array`)
      else for (const [fieldIndex, field] of item.fields.entries()) {
        if (!isObject(field) || typeof field.name !== 'string' || field.name === '' || typeof field.type !== 'string' || field.type === '') {
          error('data-structures', `data structure ${id}.fields[${fieldIndex}] needs name and type`)
        }
      }
    }
  }

  const interactions = Array.isArray(plan.interactions) ? plan.interactions : []
  const interactionMap = new Map()
  for (const [index, interaction] of interactions.entries()) {
    if (!isObject(interaction)) {
      error('interactions', `interactions[${index}] must be an object`)
      continue
    }
    const id = refKey(interaction)
    if (id === undefined) {
      error('interactions', `interactions[${index}] needs id or name`)
      continue
    }
    if (interactionMap.has(id)) error('interactions', `duplicate interaction id: ${id}`)
    else interactionMap.set(id, interaction)
    if (typeof interaction.name !== 'string' || interaction.name === '') error('interactions', `interaction ${id} needs name`)
    for (const end of ['from', 'to']) {
      if (findEntry(roleMap, interaction[end]) === undefined) error('interactions', `interaction ${id}.${end} references an unknown role: ${refKey(interaction[end]) ?? 'missing'}`)
    }
    if (interaction.dataStructures !== undefined && !Array.isArray(interaction.dataStructures)) {
      error('interactions', `interaction ${id}.dataStructures must be an array`)
    } else {
      if ((interaction.dataStructures ?? []).length === 0) warn('interactions', `interaction ${id} has no data structures`)
      for (const dsRef of interaction.dataStructures ?? []) {
        if (findEntry(dsMap, dsRef) === undefined) error('data-structures', `interaction ${id} references an unknown data structure: ${refKey(dsRef) ?? 'missing'}`)
      }
    }
  }

  for (const [roleId, role] of roleMap) {
    for (const interactionRef of Array.isArray(role.interactions) ? role.interactions : []) {
      const found = findEntry(interactionMap, interactionRef)
      if (found === undefined) {
        error('roles', `role ${roleId} references an unknown interaction: ${refKey(interactionRef) ?? 'missing'}`)
        continue
      }
      const [interactionId, interaction] = found
      if (refKey(interaction.from) !== roleId && refKey(interaction.to) !== roleId) {
        error('roles', `role ${roleId} references interaction ${interactionId} but is neither from nor to`)
      }
    }
  }

  const planFileMap = new Map()
  for (const [index, file] of files.entries()) {
    if (!isObject(file) || typeof file.path !== 'string' || file.path === '') {
      error('file-mapping', `files[${index}] needs path`)
      continue
    }
    const rel = resolveRel(analyzer, file.path)
    if (rel === undefined) {
      error('file-mapping', `files[${index}].path escapes the workspace: ${file.path}`)
      continue
    }
    if (planFileMap.has(rel)) error('file-mapping', `duplicate plan file: ${rel}`)
    else planFileMap.set(rel, file)
  }

  const carrierRoles = new Set()
  const interactionMethods = new Map()
  for (const [rel, file] of planFileMap) {
    const carriers = Array.isArray(file.carriers) ? file.carriers : []
    const carrierMap = new Map()
    for (const [index, carrier] of carriers.entries()) {
      if (!isObject(carrier)) {
        error('file-mapping', `carrier[${index}] in ${rel} must be an object`)
        continue
      }
      const id = refKey(carrier)
      if (id === undefined) {
        error('file-mapping', `carrier[${index}] in ${rel} needs id or name`)
        continue
      }
      if (carrierMap.has(id)) error('file-mapping', `duplicate carrier id ${id} in ${rel}`)
      else carrierMap.set(id, carrier)
      if (!CARRIER_KINDS.has(carrier.kind)) error('file-mapping', `carrier ${id} in ${rel} has unsupported kind: ${String(carrier.kind)}`)
      if (typeof carrier.name !== 'string' || carrier.name === '') error('file-mapping', `carrier ${id} in ${rel} needs name`)
      const role = findEntry(roleMap, carrier.role)
      if (role === undefined) {
        error('file-mapping', `carrier ${id} in ${rel} references an unknown role: ${refKey(carrier.role) ?? 'missing'}`)
      } else {
        carrierRoles.add(role[0])
      }
    }
    for (const [index, method] of (Array.isArray(file.methods) ? file.methods : []).entries()) {
      if (!isObject(method)) {
        error('file-mapping', `method[${index}] in ${rel} must be an object`)
        continue
      }
      const id = refKey(method) ?? `method[${index}]`
      if (typeof method.name !== 'string' || method.name === '') error('file-mapping', `method ${id} in ${rel} needs name`)
      const interaction = findEntry(interactionMap, method.interaction)
      if (interaction === undefined) {
        error('file-mapping', `method ${id} in ${rel} references an unknown interaction: ${refKey(method.interaction) ?? 'missing'}`)
      } else {
        if (!interactionMethods.has(interaction[0])) interactionMethods.set(interaction[0], [])
        interactionMethods.get(interaction[0]).push({ rel, method, id })
      }
      if (findEntry(carrierMap, method.carrier) === undefined) {
        error('file-mapping', `method ${id} in ${rel} references an unknown carrier: ${refKey(method.carrier) ?? 'missing'}`)
      }
      for (const field of ['inputs', 'outputs']) {
        if (method[field] !== undefined && !Array.isArray(method[field])) {
          error('file-mapping', `method ${id}.${field} must be an array`)
          continue
        }
        for (const dsRef of method[field] ?? []) {
          if (findEntry(dsMap, dsRef) === undefined) error('data-structures', `method ${id} ${field} references an unknown data structure: ${refKey(dsRef) ?? 'missing'}`)
        }
      }
    }
  }

  for (const roleId of roleMap.keys()) {
    if (!carrierRoles.has(roleId)) error('model-coverage', `role ${roleId} has no file carrier`)
  }
  for (const interactionId of interactionMap.keys()) {
    if (!interactionMethods.has(interactionId)) {
      error('model-coverage', `interaction ${interactionId} has no method`)
      continue
    }
    const methods = interactionMethods.get(interactionId)
    const interaction = interactionMap.get(interactionId)
    for (const dsRef of interaction.dataStructures ?? []) {
      const ds = findEntry(dsMap, dsRef)
      if (ds === undefined) continue
      const mapped = methods.some(({ method }) => {
        const inputs = Array.isArray(method.inputs) ? method.inputs : []
        const outputs = Array.isArray(method.outputs) ? method.outputs : []
        return [...inputs, ...outputs].some(ref => findEntry(dsMap, ref)?.[0] === ds[0])
      })
      if (!mapped) error('model-coverage', `interaction ${interactionId} data structure ${ds[0]} is not mapped to any method input or output`)
    }
  }

  if (hasDependencies) {
    const graph = new Map()
    for (const [rel, file] of planFileMap) {
      graph.set(rel, [])
      for (const dependency of Array.isArray(file.dependsOn) ? file.dependsOn : []) {
        if (typeof dependency !== 'string' || dependency === '') {
          error('dependencies', `file ${rel} has an invalid dependsOn entry`)
          continue
        }
        const target = resolveRel(analyzer, dependency)
        if (target === undefined) {
          error('dependencies', `file ${rel} depends on a path outside the workspace: ${dependency}`)
          continue
        }
        if (target === rel) {
          error('dependencies', `file ${rel} depends on itself`)
          continue
        }
        if (!planFileMap.has(target) && !(await analyzer.isFile(target))) {
          error('dependencies', `file ${rel} depends on a missing file: ${target}`)
          continue
        }
        if (planFileMap.has(target)) graph.get(rel).push(target)
      }
    }
    const cycle = findCycle(graph)
    if (cycle !== undefined) error('dependencies', `file dependency cycle: ${cycle.join(' -> ')}`)
  }

  if (hasExecution) {
    const execution = plan.execution
    if (execution.length === 0 && planFileMap.size > 0) error('execution', 'execution plan is empty')
    const ordered = execution
      .map((item, index) => ({ item, index, order: isObject(item) && typeof item.order === 'number' ? item.order : index }))
      .sort((a, b) => a.order - b.order || a.index - b.index)
    const positions = new Map()
    for (const [index, entry] of ordered.entries()) {
      if (!isObject(entry.item) || typeof entry.item.file !== 'string' || entry.item.file === '') {
        error('execution', `execution[${index}] needs file`)
        continue
      }
      const rel = resolveRel(analyzer, entry.item.file)
      if (rel === undefined || !planFileMap.has(rel)) {
        error('execution', `execution references a file not in the plan: ${entry.item.file}`)
        continue
      }
      if (positions.has(rel)) {
        error('execution', `execution lists ${rel} more than once`)
        continue
      }
      positions.set(rel, index)
      const planFile = planFileMap.get(rel)
      if (entry.item.action !== undefined && entry.item.action !== planFile.change) {
        error('execution', `execution action ${entry.item.action} does not match files[].change ${planFile.change} for ${rel}`)
      }
    }
    for (const rel of planFileMap.keys()) {
      if (!positions.has(rel)) error('execution', `execution does not cover file: ${rel}`)
    }
    for (const [rel, file] of planFileMap) {
      for (const dependency of Array.isArray(file.dependsOn) ? file.dependsOn : []) {
        const target = resolveRel(analyzer, dependency)
        if (target === undefined || !planFileMap.has(target)) continue
        const a = positions.get(rel)
        const b = positions.get(target)
        if (a !== undefined && b !== undefined && b > a) {
          error('execution', `execution order violates file dependency: ${rel} depends on ${target} but ${target} comes later`)
        }
      }
    }
  }

  return finalize(errors, warnings, checks)
}

function validateClarification(plan, error, warn) {
  const context = plan.context
  const clarifications = plan.clarifications
  if (context !== undefined && !Array.isArray(context)) error('context', 'context must be an array')
  if (clarifications !== undefined && !Array.isArray(clarifications)) error('context', 'clarifications must be an array')
  for (const [index, item] of (Array.isArray(context) ? context : []).entries()) {
    if (!isObject(item) || typeof item.source !== 'string' || typeof item.text !== 'string' || item.text.trim() === '') {
      error('context', `context[${index}] needs source and text`)
      continue
    }
    if (item.files !== undefined && (!Array.isArray(item.files) || item.files.some(file => typeof file !== 'string'))) {
      error('context', `context[${index}].files must be an array of strings`)
    }
  }
  for (const [index, item] of (Array.isArray(clarifications) ? clarifications : []).entries()) {
    if (!isObject(item) || typeof item.question !== 'string' || typeof item.answer !== 'string') {
      error('context', `clarifications[${index}] needs question and answer`)
    } else if (item.assumption !== undefined && typeof item.assumption !== 'boolean') {
      error('context', `clarifications[${index}].assumption must be a boolean`)
    }
  }
  const hasContext = Array.isArray(context) && context.length > 0
  const hasClarifications = Array.isArray(clarifications) && clarifications.length > 0
  if (!hasContext && !hasClarifications) warn('context', 'No requirement context or clarification was recorded.')
}

function finalize(errors, warnings, checks) {
  const result = [...checks.values()].map(entry => {
    const status = checkStatus(entry)
    const messages = [...entry.errors, ...entry.warnings]
    return {
      id: entry.id,
      label: entry.label,
      status,
      detail: messages.length === 0 ? (status === 'skipped' ? 'Not provided (simple plan).' : '') : messages.join('; '),
    }
  })
  return { errors, warnings, checks: result }
}

function findCycle(graph) {
  const state = new Map()
  const stack = []
  const visit = node => {
    const current = state.get(node) ?? 0
    if (current === 1) {
      const start = stack.indexOf(node)
      return [...stack.slice(start), node]
    }
    if (current === 2) return undefined
    state.set(node, 1)
    stack.push(node)
    for (const next of graph.get(node) ?? []) {
      const cycle = visit(next)
      if (cycle !== undefined) return cycle
    }
    stack.pop()
    state.set(node, 2)
    return undefined
  }
  for (const node of graph.keys()) {
    const cycle = visit(node)
    if (cycle !== undefined) return cycle
  }
  return undefined
}
