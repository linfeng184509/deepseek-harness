/**
 * Goal graph: the requirement converted into an implementable target state.
 *
 * A graph records acceptance criteria, roles and interactions, the files that
 * carry them, the methods that implement interactions, file dependencies, and
 * the ordered tasks. `check` validates the graph itself; `verify` checks the
 * graph against the indexed code (and the persisted syntax trees) so that
 * "the graph is implemented" is an evidence-backed claim rather than prose.
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Graph document version. */
export const GRAPH_VERSION = 1

const ID_COLLECTIONS = ['acs', 'roles', 'interactions', 'files', 'methods', 'tasks']

/**
 * Read an array property, rejecting non-arrays.
 * @param {object} graph Graph document.
 * @param {string} key Collection name.
 * @param {string[]} errors Validation errors.
 * @returns {object[]} Collection.
 */
function collection(graph, key, errors) {
  const value = graph[key]
  if (!Array.isArray(value)) {
    errors.push(`${key} must be an array`)
    return []
  }
  return value
}

/**
 * Deep-copy a graph, folding the common field-name mistakes models make into
 * the canonical shape so validation errors name the real problem.
 * @param {object} input Candidate graph.
 * @returns {object} Normalized copy.
 */
function normalizeGraph(input) {
  const graph = structuredClone(input)
  for (const role of graph.roles ?? []) {
    const carrier = role.carrier
    if (carrier !== null && typeof carrier === 'object') {
      if (carrier.fileId === undefined && typeof carrier.file === 'string') carrier.fileId = carrier.file
      if (carrier.fileId === undefined && typeof carrier.id === 'string') carrier.fileId = carrier.id
    }
  }
  for (const method of graph.methods ?? []) {
    if (method.fileId === undefined && typeof method.file === 'string') method.fileId = method.file
    if (method.implements === undefined) {
      if (typeof method.interaction === 'string') method.implements = method.interaction
      else if (typeof method.interactionId === 'string') method.implements = method.interactionId
    }
    const carrier = method.carrier
    if (carrier !== null && typeof carrier === 'object') {
      if (method.fileId === undefined && typeof carrier.file === 'string') method.fileId = carrier.file
      if (method.fileId === undefined && typeof carrier.id === 'string') method.fileId = carrier.id
      if (method.carrier === undefined && typeof carrier.symbol === 'string') method.carrier = carrier.symbol
    }
  }
  for (const task of graph.tasks ?? []) {
    if (task.fileIds === undefined && Array.isArray(task.files)) task.fileIds = task.files
    if (task.methodIds === undefined && Array.isArray(task.methods)) task.methodIds = task.methods
  }
  return graph
}

/**
 * Validate the graph structure and its references. Errors name the JSON path,
 * the expected shape, and the received value so a model can fix the graph
 * without guessing.
 * @param {unknown} input Candidate graph.
 * @returns {{errors: string[], graph?: object}} Validation result.
 */
export function validateGraph(input) {
  const errors = []
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { errors: ['graph must be an object'] }
  }
  const graph = normalizeGraph(input)
  if (graph.version !== GRAPH_VERSION) errors.push(`version must be ${GRAPH_VERSION}`)
  if (typeof graph.requirement !== 'string' || graph.requirement.trim() === '') {
    errors.push('requirement must be a non-empty string')
  }
  const ids = {}
  for (const key of ID_COLLECTIONS) {
    const list = collection(graph, key, errors)
    const seen = new Set()
    for (const [index, item] of list.entries()) {
      if (item === null || typeof item !== 'object') {
        errors.push(`${key}[${index}] must be an object`)
        continue
      }
      if (typeof item.id !== 'string' || item.id === '') {
        errors.push(`${key}[${index}].id must be a non-empty string`)
        continue
      }
      if (seen.has(item.id)) errors.push(`${key} id "${item.id}" is duplicated`)
      seen.add(item.id)
    }
    ids[key] = seen
  }
  const assertRef = (itemId, field, reference, set, target) => {
    if (typeof reference === 'string' && set.has(reference)) return
    errors.push(`${itemId}.${field} must reference ${target}; received ${JSON.stringify(reference)}`)
  }
  for (const [index, ac] of (graph.acs ?? []).entries()) {
    if (typeof ac.text !== 'string' || ac.text.trim() === '') errors.push(`acs[${index}].text must be a non-empty string`)
  }
  for (const [index, role] of (graph.roles ?? []).entries()) {
    if (typeof role.name !== 'string' || role.name === '') errors.push(`roles[${index}].name must be a non-empty string`)
    const carrier = role.carrier
    if (carrier === undefined || carrier === null) {
      errors.push(`roles[${index}].carrier is required: {"fileId": "<files[].id>", "symbol": "<class or interface name>"}`)
    } else if (typeof carrier === 'string') {
      errors.push(`roles[${index}].carrier must be {"fileId": "<files[].id>", "symbol": "<class or interface name>"}; received the string "${carrier}"`)
    } else {
      assertRef(`roles[${index}] ("${role.id}")`, 'carrier.fileId', carrier.fileId, ids.files, 'files[].id')
      if (typeof carrier.symbol !== 'string' || carrier.symbol === '') {
        errors.push(`roles[${index}].carrier.symbol must be a non-empty string (the class or interface name); received ${JSON.stringify(carrier.symbol)}`)
      }
    }
    for (const [refIndex, interactionId] of (role.interactions ?? []).entries()) {
      assertRef(`roles[${index}] ("${role.id}")`, `interactions[${refIndex}]`, interactionId, ids.interactions, 'interactions[].id')
    }
  }
  for (const [index, interaction] of (graph.interactions ?? []).entries()) {
    if (typeof interaction.name !== 'string' || interaction.name === '') errors.push(`interactions[${index}].name must be a non-empty string`)
  }
  for (const [index, file] of (graph.files ?? []).entries()) {
    if (typeof file.path !== 'string' || file.path === '') errors.push(`files[${index}].path must be a non-empty workspace-relative path`)
    for (const [depIndex, dependency] of (file.dependsOn ?? []).entries()) {
      assertRef(`files[${index}] ("${file.id}")`, `dependsOn[${depIndex}]`, dependency, ids.files, 'files[].id')
    }
  }
  for (const [index, method] of (graph.methods ?? []).entries()) {
    if (typeof method.name !== 'string' || method.name === '') errors.push(`methods[${index}].name must be a non-empty string`)
    assertRef(`methods[${index}] ("${method.id}")`, 'fileId', method.fileId, ids.files, 'files[].id')
    if (method.implements !== undefined) {
      assertRef(`methods[${index}] ("${method.id}")`, 'implements', method.implements, ids.interactions, 'interactions[].id')
    }
    if (method.carrier !== undefined && (typeof method.carrier !== 'string' || method.carrier === '')) {
      errors.push(`methods[${index}].carrier must be a non-empty string (the class or interface name); received ${JSON.stringify(method.carrier)}`)
    }
  }
  const covered = new Set()
  for (const [index, task] of (graph.tasks ?? []).entries()) {
    if (typeof task.order !== 'number' || !Number.isInteger(task.order) || task.order < 1) {
      errors.push(`tasks[${index}].order must be a positive integer`)
    }
    for (const [refIndex, fileId] of (task.fileIds ?? []).entries()) {
      assertRef(`tasks[${index}] ("${task.id}")`, `fileIds[${refIndex}]`, fileId, ids.files, 'files[].id')
    }
    for (const [refIndex, methodId] of (task.methodIds ?? []).entries()) {
      assertRef(`tasks[${index}] ("${task.id}")`, `methodIds[${refIndex}]`, methodId, ids.methods, 'methods[].id')
    }
    for (const [refIndex, acId] of (task.acs ?? []).entries()) {
      assertRef(`tasks[${index}] ("${task.id}")`, `acs[${refIndex}]`, acId, ids.acs, 'acs[].id')
      covered.add(acId)
    }
  }
  for (const ac of graph.acs ?? []) {
    if (!covered.has(ac.id)) errors.push(`AC "${ac.id}" is not covered by any task.acs`)
  }
  if (errors.length === 0 && hasDependencyCycle(graph)) errors.push('file dependencies contain a cycle')
  return errors.length === 0 ? { errors, graph } : { errors }
}

/**
 * Detect a cycle in file dependencies.
 * @param {object} graph Graph document.
 * @returns {boolean} True when a cycle exists.
 */
export function hasDependencyCycle(graph) {
  const dependencies = new Map((graph.files ?? []).map(file => [file.id, file.dependsOn ?? []]))
  const visiting = new Set()
  const done = new Set()
  const visit = id => {
    if (done.has(id)) return false
    if (visiting.has(id)) return true
    visiting.add(id)
    for (const next of dependencies.get(id) ?? []) {
      if (visit(next)) return true
    }
    visiting.delete(id)
    done.add(id)
    return false
  }
  for (const id of dependencies.keys()) if (visit(id)) return true
  return false
}

/**
 * Check graph completeness: every role has a carrier, every interaction is
 * implemented, and every task points at real nodes.
 * @param {object} graph Graph document.
 * @returns {{issues: string[], ok: boolean}} Check result.
 */
export function checkGraph(graph) {
  const issues = []
  const methods = graph.methods ?? []
  const files = graph.files ?? []
  for (const role of graph.roles ?? []) {
    if (role.carrier === undefined) issues.push(`role "${role.name}" has no file carrier`)
    if ((role.interactions ?? []).length === 0) issues.push(`role "${role.name}" declares no interaction`)
  }
  for (const interaction of graph.interactions ?? []) {
    if (!methods.some(method => method.implements === interaction.id)) {
      issues.push(`interaction "${interaction.name}" has no implementing method`)
    }
  }
  for (const file of files) {
    const usedByRole = (graph.roles ?? []).some(role => role.carrier?.fileId === file.id)
    const usedByMethod = methods.some(method => method.fileId === file.id)
    const usedByDependency = files.some(candidate => (candidate.dependsOn ?? []).includes(file.id))
    const usedByTask = (graph.tasks ?? []).some(task => (task.fileIds ?? []).includes(file.id))
    if (!usedByRole && !usedByMethod && !usedByDependency && !usedByTask) {
      issues.push(`file "${file.path}" is not referenced by any role, method, dependency, or task`)
    }
  }
  const orders = (graph.tasks ?? []).map(task => task.order)
  if (new Set(orders).size !== orders.length) issues.push('task order values are not unique')
  const dependencyOrder = topologicalOrder(graph)
  if (dependencyOrder === undefined) issues.push('file dependencies contain a cycle')
  return { issues, ok: issues.length === 0 }
}

/**
 * Topological order of files by dependency.
 * @param {object} graph Graph document.
 * @returns {string[] | undefined} File ids in dependency order.
 */
export function topologicalOrder(graph) {
  const dependencies = new Map((graph.files ?? []).map(file => [file.id, [...(file.dependsOn ?? [])]]))
  const order = []
  const done = new Set()
  let progress = true
  while (progress) {
    progress = false
    for (const [id, deps] of dependencies) {
      if (done.has(id)) continue
      if (deps.every(dep => done.has(dep))) {
        order.push(id)
        done.add(id)
        progress = true
      }
    }
  }
  return order.length === dependencies.size ? order : undefined
}

/**
 * Read one file's AST-derived symbols.
 * @param {import('./service.js').WorkspaceCodeMap} index Workspace index.
 * @param {string} file Workspace-relative path.
 * @returns {object[]} Symbols from the stored tree, or the symbol table.
 */
function symbolsFor(index, file) {
  const facts = index.factsFromStoredTree(file)
  return facts === undefined ? index.getSymbols(file) : facts.symbols
}

/**
 * Verify the graph against indexed code and persisted syntax trees.
 * @param {object} graph Validated graph.
 * @param {import('./service.js').WorkspaceCodeMap} index Workspace index.
 * @returns {Promise<object>} Verification result.
 */
export async function verifyGraph(graph, index) {
  const checks = []
  const warnings = []
  const fileById = new Map((graph.files ?? []).map(file => [file.id, file]))
  // Each check resolves to ok, not_started (target state not implemented yet),
  // or mismatch (the code contradicts the graph). "Not started" never passes.
  for (const file of graph.files ?? []) {
    const indexed = index.hasFile(file.path)
    checks.push({
      node: `file ${file.path}`,
      state: indexed ? 'ok' : 'not_started',
      detail: indexed ? 'indexed' : 'not indexed',
    })
  }
  for (const role of graph.roles ?? []) {
    const carrier = role.carrier
    if (carrier === undefined) continue
    const file = fileById.get(carrier.fileId)
    if (file === undefined) {
      checks.push({ node: `role ${role.name}`, state: 'mismatch', detail: 'unknown carrier file' })
      continue
    }
    const symbols = symbolsFor(index, file.path)
    const named = symbols.filter(symbol => symbol.name === carrier.symbol)
    const found = named.find(symbol => symbol.kind === 'class' || symbol.kind === 'interface')
    checks.push({
      node: `role ${role.name}`,
      state: found !== undefined ? 'ok' : named.length > 0 ? 'mismatch' : 'not_started',
      detail: found !== undefined
        ? `${carrier.symbol} L${found.range.start.line + 1}`
        : named.length > 0
          ? `${carrier.symbol} exists in ${file.path} but is not a class/interface`
          : `${carrier.symbol} is not declared in ${file.path} yet`,
    })
  }
  for (const method of graph.methods ?? []) {
    const file = fileById.get(method.fileId)
    if (file === undefined) {
      checks.push({ node: `method ${method.name}`, state: 'mismatch', detail: 'unknown file' })
      continue
    }
    const symbols = symbolsFor(index, file.path)
    const named = symbols.filter(symbol => symbol.name === method.name && (symbol.kind === 'function' || symbol.kind === 'method'))
    let matches = named
    if (method.carrier !== undefined && named.length > 0) {
      const parents = new Map(symbols
        .filter(symbol => symbol.kind === 'class' || symbol.kind === 'interface')
        .map(symbol => [symbol.id, symbol.name]))
      matches = named.filter(symbol => parents.get(symbol.parent) === method.carrier)
    }
    const found = matches[0]
    checks.push({
      node: `method ${method.name}`,
      state: found !== undefined ? 'ok' : named.length > 0 ? 'mismatch' : 'not_started',
      detail: found !== undefined
        ? `${file.path}:${found.range.start.line + 1}`
        : named.length > 0
          ? `"${method.name}" exists in ${file.path} but not under ${method.carrier}`
          : `"${method.name}" is not declared in ${file.path} yet`,
    })
  }
  for (const file of graph.files ?? []) {
    for (const dependency of file.dependsOn ?? []) {
      const target = fileById.get(dependency)
      if (target === undefined) continue
      const imports = index.imports(file.path)
      const expected = target.path.replace(/\.[^.]+$/, '')
      const linked = imports.some(item => {
        const source = item.source.replace(/\\/g, '/')
        return source === target.path || expected.endsWith(source.replace(/^\.\//, '')) || source.endsWith(expected.split('/').pop() ?? expected)
      })
      if (!linked) warnings.push(`${file.path} declares a dependency on ${target.path} but has no matching import`)
    }
  }
  const mismatched = checks.some(check => check.state === 'mismatch')
  const notStarted = checks.some(check => check.state === 'not_started')
  const status = mismatched ? 'mismatch' : notStarted ? 'not_started' : 'verified'
  return { status, checks, warnings }
}

/**
 * Format a graph for reading.
 * @param {object} graph Graph document.
 * @returns {string} Text form.
 */
export function formatGraph(graph) {
  const lines = [`Requirement: ${graph.requirement}`]
  lines.push(`Acceptance criteria (${(graph.acs ?? []).length}):`)
  for (const ac of graph.acs ?? []) lines.push(`  ${ac.id}: ${ac.text}`)
  lines.push(`Roles (${(graph.roles ?? []).length}):`)
  for (const role of graph.roles ?? []) {
    const carrier = role.carrier === undefined ? 'no carrier' : `${role.carrier.fileId}#${role.carrier.symbol}`
    lines.push(`  ${role.id} ${role.name} -> ${carrier} [${(role.interactions ?? []).join(', ')}]`)
  }
  lines.push(`Interactions (${(graph.interactions ?? []).length}):`)
  for (const interaction of graph.interactions ?? []) lines.push(`  ${interaction.id} ${interaction.name}: ${interaction.data ?? ''}`)
  lines.push(`Files (${(graph.files ?? []).length}):`)
  for (const file of graph.files ?? []) lines.push(`  ${file.id} ${file.path} depends on [${(file.dependsOn ?? []).join(', ')}]`)
  lines.push(`Methods (${(graph.methods ?? []).length}):`)
  for (const method of graph.methods ?? []) {
    lines.push(`  ${method.id} ${method.fileId}${method.carrier === undefined ? '' : `#${method.carrier}`}.${method.name} implements ${method.implements ?? '-'} (${method.input ?? '?'} -> ${method.output ?? '?'})`)
  }
  lines.push(`Tasks (${(graph.tasks ?? []).length}):`)
  for (const task of [...(graph.tasks ?? [])].sort((left, right) => left.order - right.order)) {
    lines.push(`  ${task.order}. ${task.id} status=${task.status ?? 'pending'} files=[${(task.fileIds ?? []).join(', ')}] methods=[${(task.methodIds ?? []).join(', ')}] acs=[${(task.acs ?? []).join(', ')}]`)
  }
  return lines.join('\n')
}

/**
 * Format a graph check.
 * @param {{issues: string[], ok: boolean}} result Check result.
 * @returns {string} Text form.
 */
export function formatCheck(result) {
  if (result.ok) return 'Goal graph check: ok (roles, interactions, files, and tasks are complete and closed).'
  return ['Goal graph check: issues found', ...result.issues.map(issue => `  - ${issue}`)].join('\n')
}

/**
 * Format a graph verification.
 * @param {object} result Verification result.
 * @returns {string} Text form.
 */
export function formatVerify(result) {
  const lines = [`Goal graph verify: ${result.status}`]
  const marks = { ok: 'ok  ', not_started: 'TODO', mismatch: 'FAIL' }
  for (const check of result.checks) {
    lines.push(`  ${marks[check.state] ?? 'FAIL'} ${check.node}: ${check.detail}`)
  }
  for (const warning of result.warnings) lines.push(`  warn ${warning}`)
  return lines.join('\n')
}

/**
 * Per-session goal graph storage.
 */
export class GoalGraphStore {
  /**
   * @param {string} stateDir Code-map state directory.
   */
  constructor(stateDir) {
    this.directory = join(stateDir, 'plans')
  }

  /**
   * Path of one session's graph.
   * @param {string} sessionId Session id.
   * @returns {string} Absolute path.
   */
  pathFor(sessionId) {
    return join(this.directory, `${sessionId.replace(/[^A-Za-z0-9._-]/g, '_')}.json`)
  }

  /**
   * Read one session's graph.
   * @param {string} sessionId Session id.
   * @returns {Promise<object | undefined>} Stored graph.
   */
  async read(sessionId) {
    try {
      return JSON.parse(await readFile(this.pathFor(sessionId), 'utf8'))
    } catch {
      return undefined
    }
  }

  /**
   * Write one session's graph atomically.
   * @param {string} sessionId Session id.
   * @param {object} graph Graph document.
   * @returns {Promise<void>} Resolves after the rename.
   */
  async write(sessionId, graph) {
    const path = this.pathFor(sessionId)
    await mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(graph, null, 2)}\n`, 'utf8')
    await rename(temporary, path)
  }
}
