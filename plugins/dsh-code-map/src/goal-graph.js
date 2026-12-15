/**
 * Goal graph: the requirement converted into an implementable target state.
 *
 * A graph records acceptance criteria, roles and interactions, the files that
 * carry them, the methods that implement interactions, file dependencies, and
 * the ordered tasks. `check` validates the graph itself; `verify` checks the
 * graph against the indexed code (and the persisted syntax trees) so that
 * "the graph is implemented" is an evidence-backed claim rather than prose.
 */

import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { languageForPath } from './languages.js'

/** Graph document version. */
export const GRAPH_VERSION = 1

const ID_COLLECTIONS = ['acs', 'roles', 'interactions', 'files', 'methods', 'tasks']

/** File operations a target graph can request. */
export const FILE_CHANGES = ['create', 'modify', 'delete']

/**
 * Normalize a workspace-relative graph file path to POSIX separators.
 * @param {string} input Raw path from a graph.
 * @returns {string} Normalized path without leading `./` or duplicate slashes.
 */
export function normalizeGraphPath(input) {
  return String(input)
    .replaceAll('\\', '/')
    .split('/')
    .filter(part => part !== '' && part !== '.')
    .join('/')
}

/**
 * Whether a graph path names an absolute location or escapes the workspace.
 * @param {string} input Raw path from a graph.
 * @returns {boolean} True when the path is not workspace-relative.
 */
function isUnsafeGraphPath(input) {
  const value = String(input).replaceAll('\\', '/')
  if (isAbsolute(input) || value.startsWith('/') || /^[A-Za-z]:/.test(value)) return true
  return value.split('/').some(part => part === '..')
}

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
  for (const file of graph.files ?? []) {
    if (file.change === undefined) {
      for (const alias of ['changeType', 'op', 'operation', 'status']) {
        if (typeof file[alias] === 'string') {
          file.change = file[alias]
          break
        }
      }
    }
    if (file.change === undefined) file.change = 'modify'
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
    if (typeof file.path !== 'string' || file.path === '') {
      errors.push(`files[${index}].path must be a non-empty workspace-relative path`)
    } else if (isUnsafeGraphPath(file.path)) {
      errors.push(`files[${index}].path must stay inside the workspace; received ${JSON.stringify(file.path)}`)
    } else {
      file.path = normalizeGraphPath(file.path)
      if (file.path === '') errors.push(`files[${index}].path must name a file inside the workspace`)
    }
    if (!FILE_CHANGES.includes(file.change)) {
      errors.push(`files[${index}].change must be one of ${FILE_CHANGES.join(', ')}; received ${JSON.stringify(file.change)}`)
    }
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
    const implementing = methods.filter(method => method.implements === interaction.id)
    if (implementing.length === 0) {
      issues.push(`interaction "${interaction.name}" has no implementing method`)
      continue
    }
    // The interaction's exchanged data must land on the method's input/output.
    if (typeof interaction.data === 'string' && interaction.data.trim() !== ''
      && implementing.every(method => !method.input && !method.output)) {
      issues.push(`interaction "${interaction.name}" declares data but its method declares no input or output`)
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
    // Created and deleted files are explicit operations and must be scheduled;
    // a modify entry may only express a dependency on an unchanged file.
    if ((file.change === 'create' || file.change === 'delete') && !usedByTask) {
      issues.push(`file "${file.path}" (${file.change}) is not scheduled by any task.fileIds`)
    }
    if (file.change === 'delete' && usedByMethod) {
      issues.push(`file "${file.path}" is deleted but still declares methods`)
    }
  }
  const orders = (graph.tasks ?? []).map(task => task.order)
  if (new Set(orders).size !== orders.length) issues.push('task order values are not unique')
  const dependencyOrder = topologicalOrder(graph)
  if (dependencyOrder === undefined) issues.push('file dependencies contain a cycle')
  return { issues, ok: issues.length === 0 }
}

/**
 * Build a dependency-ordered execution plan.
 *
 * Files are emitted in dependency order (a file after everything it depends
 * on). Deletions are deferred until the end and emitted in reverse dependency
 * order, so dependents disappear before the file they depend on.
 * @param {object} graph Validated graph.
 * @returns {{steps: object[], order: string[], deletesDeferred: number} | undefined} Plan, or undefined on a cycle.
 */
export function executionPlan(graph) {
  const order = topologicalOrder(graph)
  if (order === undefined) return undefined
  const fileById = new Map((graph.files ?? []).map(file => [file.id, file]))
  const methods = graph.methods ?? []
  const tasks = [...(graph.tasks ?? [])].sort((left, right) => left.order - right.order)
  const steps = []
  const emit = fileId => {
    const file = fileById.get(fileId)
    if (file === undefined) return
    const fileMethods = methods.filter(method => method.fileId === fileId)
    const fileTasks = tasks.filter(task => (task.fileIds ?? []).includes(fileId))
    const acs = [...new Set(fileTasks.flatMap(task => task.acs ?? []))]
    steps.push({
      order: steps.length + 1,
      fileId,
      path: file.path,
      change: file.change ?? 'modify',
      dependsOn: file.dependsOn ?? [],
      methods: fileMethods.map(method => ({
        id: method.id,
        name: method.name,
        carrier: method.carrier,
        implements: method.implements,
        input: method.input,
        output: method.output,
      })),
      tasks: fileTasks.map(task => ({ id: task.id, order: task.order, acs: task.acs ?? [] })),
      acs,
    })
  }
  const deletes = []
  for (const fileId of order) {
    if ((fileById.get(fileId)?.change ?? 'modify') === 'delete') deletes.push(fileId)
    else emit(fileId)
  }
  for (const fileId of deletes.slice().reverse()) emit(fileId)
  return { steps, order, deletesDeferred: deletes.length }
}

/**
 * Render an execution plan as text.
 * @param {{steps: object[], deletesDeferred: number}} plan Execution plan.
 * @returns {string} Text form.
 */
export function formatExecutionPlan(plan) {
  const lines = [`Execution plan: ${plan.steps.length} step(s)`]
  for (const step of plan.steps) {
    const suffix = step.change === 'modify' ? '' : ` [${step.change}]`
    lines.push(`${step.order}. ${step.path}${suffix}`)
    if (step.dependsOn.length > 0) lines.push(`   after: ${step.dependsOn.join(', ')}`)
    for (const method of step.methods) {
      const carrier = method.carrier === undefined ? '' : `${method.carrier}.`
      const inputs = method.input ?? '?'
      const outputs = method.output ?? '?'
      lines.push(`   method ${method.id}: ${carrier}${method.name} implements ${method.implements ?? '-'} (${inputs} -> ${outputs})`)
    }
    for (const task of step.tasks) lines.push(`   task ${task.id} (order ${task.order}) acs=[${task.acs.join(', ')}]`)
  }
  if (plan.deletesDeferred > 0) {
    lines.push(`Note: ${plan.deletesDeferred} deletion(s) are scheduled last, in reverse dependency order.`)
  }
  return lines.join('\n')
}

/**
 * Render a graph as a Mermaid flowchart.
 *
 * Roles point at their carrier files, files at their methods, methods at the
 * interactions they implement, and files at their dependencies. Node styling
 * marks create/modify/delete.
 * @param {object} graph Validated graph.
 * @returns {string} Mermaid document.
 */
export function formatGraphMermaid(graph) {
  const safe = value => String(value ?? '').replace(/"/g, '&quot;').replace(/\n/g, ' ').replace(/\|/g, '&#124;')
  const roles = graph.roles ?? []
  const files = graph.files ?? []
  const methods = graph.methods ?? []
  const interactions = graph.interactions ?? []
  const lines = ['flowchart LR']
  if (roles.length > 0) {
    lines.push('  subgraph roles["Roles"]')
    for (const role of roles) lines.push(`    ${nodeId('role', role.id)}["${safe(role.name)}<br/>${safe(role.responsibility ?? '')}"]`)
    lines.push('  end')
  }
  if (files.length > 0) {
    lines.push('  subgraph files["Files"]')
    for (const file of files) {
      lines.push(`    ${nodeId('file', file.id)}["${safe(file.path)}<br/>${safe(file.change ?? 'modify')}"]`)
    }
    lines.push('  end')
  }
  if (methods.length > 0) {
    lines.push('  subgraph methods["Methods"]')
    for (const method of methods) {
      const label = `${method.carrier === undefined ? '' : `${method.carrier}.`}${method.name}()`
      lines.push(`    ${nodeId('method', method.id)}["${safe(label)}"]`)
    }
    lines.push('  end')
  }
  if (interactions.length > 0) {
    lines.push('  subgraph interactions["Interactions"]')
    for (const interaction of interactions) {
      lines.push(`    ${nodeId('interaction', interaction.id)}["${safe(interaction.name)}<br/>${safe(interaction.data ?? '')}"]`)
    }
    lines.push('  end')
  }
  for (const role of roles) {
    if (role.carrier?.fileId !== undefined) {
      lines.push(`  ${nodeId('role', role.id)} -->|carrier| ${nodeId('file', role.carrier.fileId)}`)
    }
  }
  for (const file of files) {
    for (const dependency of file.dependsOn ?? []) {
      lines.push(`  ${nodeId('file', file.id)} -.->|depends on| ${nodeId('file', dependency)}`)
    }
  }
  for (const method of methods) {
    lines.push(`  ${nodeId('file', method.fileId)} -->|declares| ${nodeId('method', method.id)}`)
    if (method.implements !== undefined) {
      lines.push(`  ${nodeId('method', method.id)} -->|implements| ${nodeId('interaction', method.implements)}`)
    }
  }
  const style = node => {
    const file = files.find(candidate => nodeId('file', candidate.id) === node)
    if (file === undefined) return undefined
    return { create: 'fill:#d7f5dd,stroke:#1a7f37', delete: 'fill:#ffd7d5,stroke:#cf222e', modify: 'fill:#fff4d6,stroke:#9a6700' }[file.change]
  }
  for (const file of files) {
    const fill = style(nodeId('file', file.id))
    if (fill !== undefined) lines.push(`  style ${nodeId('file', file.id)} ${fill}`)
  }
  return lines.join('\n')
}

/**
 * Node id safe for Mermaid, namespaced per collection.
 * @param {string} kind Node kind.
 * @param {string} id Graph id.
 * @returns {string} Mermaid node id.
 */
function nodeId(kind, id) {
  return `${kind}_${String(id).replace(/[^A-Za-z0-9_]/g, '_')}`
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
 * Whether a workspace-relative file exists on disk as a regular file.
 * @param {string} workspaceRoot Absolute workspace directory.
 * @param {string} filePath Normalized workspace-relative path.
 * @returns {Promise<boolean>} True when the file exists.
 */
async function fileExists(workspaceRoot, filePath) {
  try {
    return (await stat(join(workspaceRoot, filePath))).isFile()
  } catch {
    return false
  }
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
    const filePath = normalizeGraphPath(file.path)
    const indexed = index.hasFile(filePath)
    const existsOnDisk = await fileExists(index.workspaceRoot, filePath)
    const isSource = languageForPath(filePath) !== undefined
    const change = file.change ?? 'modify'
    const existedBefore = graph.baseline?.files?.[filePath] ?? graph.baseline?.files?.[file.path]
    if (change === 'delete') {
      // A delete target is implemented only when the file is gone from both
      // disk and the index; still-present code contradicts the target.
      checks.push({
        node: `file ${filePath} (delete)`,
        state: indexed || existsOnDisk ? 'mismatch' : 'ok',
        detail: indexed
          ? 'file is still indexed after the graph deletes it'
          : existsOnDisk
            ? 'file still exists on disk after the graph deletes it'
            : 'file removed',
      })
      if (existedBefore === false) warnings.push(`${file.path} is marked delete but was not indexed when the graph was written`)
      continue
    }
    // A create target must be absent before the work starts and present after.
    if (change === 'create' && existedBefore === true) {
      checks.push({
        node: `file ${filePath} (create)`,
        state: 'mismatch',
        detail: 'file already existed when the graph was written; mark it modify',
      })
      continue
    }
    if (isSource) {
      checks.push({
        node: `file ${filePath} (${change})`,
        state: indexed ? 'ok' : existsOnDisk ? 'mismatch' : 'not_started',
        detail: indexed
          ? `indexed (${change})`
          : existsOnDisk
            ? 'file exists but is not indexed; check excludes, maxFiles, or .gitignore'
            : `not indexed yet (${change})`,
      })
    } else {
      checks.push({
        node: `file ${filePath} (${change})`,
        state: existsOnDisk ? 'ok' : 'not_started',
        detail: existsOnDisk ? `exists on disk (${change})` : `file not found yet (${change})`,
      })
    }
  }
  const deletedFileIds = new Set((graph.files ?? [])
    .filter(file => (file.change ?? 'modify') === 'delete')
    .map(file => file.id))
  for (const role of graph.roles ?? []) {
    const carrier = role.carrier
    if (carrier === undefined) continue
    const file = fileById.get(carrier.fileId)
    if (file === undefined) {
      checks.push({ node: `role ${role.name}`, state: 'mismatch', detail: 'unknown carrier file' })
      continue
    }
    if (deletedFileIds.has(carrier.fileId)) {
      checks.push({ node: `role ${role.name}`, state: 'mismatch', detail: `carrier file ${file.path} is marked for deletion` })
      continue
    }
    const symbols = symbolsFor(index, normalizeGraphPath(file.path))
    const named = symbols.filter(symbol => symbol.name === carrier.symbol)
    const found = named.find(symbol => ['class', 'interface', 'function', 'method'].includes(symbol.kind))
    checks.push({
      node: `role ${role.name}`,
      state: found !== undefined ? 'ok' : named.length > 0 ? 'mismatch' : 'not_started',
      detail: found !== undefined
        ? `${carrier.symbol} L${found.range.start.line + 1}`
        : named.length > 0
          ? `${carrier.symbol} exists in ${file.path} but is not a class, interface, function, or method`
          : `${carrier.symbol} is not declared in ${file.path} yet`,
    })
  }
  for (const method of graph.methods ?? []) {
    const file = fileById.get(method.fileId)
    if (file === undefined) {
      checks.push({ node: `method ${method.name}`, state: 'mismatch', detail: 'unknown file' })
      continue
    }
    if ((file.change ?? 'modify') === 'delete') {
      checks.push({
        node: `method ${method.name}`,
        state: 'mismatch',
        detail: `file ${file.path} is deleted but still declares this method`,
      })
      continue
    }
    const symbols = symbolsFor(index, normalizeGraphPath(file.path))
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
      const filePath = normalizeGraphPath(file.path)
      const targetPath = normalizeGraphPath(target.path)
      const imports = index.imports(filePath)
      const expected = targetPath.replace(/\.[^.]+$/, '')
      const linked = imports.some(item => {
        const source = item.source.replace(/\\/g, '/')
        return source === targetPath || expected.endsWith(source.replace(/^\.\//, '')) || source.endsWith(expected.split('/').pop() ?? expected)
      })
      if (!linked) warnings.push(`${filePath} declares a dependency on ${targetPath} but has no matching import`)
    }
  }
  // Interaction wiring: two roles that declare the same interaction must be
  // connected through call edges between their carrier members, within three
  // hops, as the reference checks structural interaction links.
  const carrierSymbols = new Map()
  for (const role of graph.roles ?? []) {
    if (role.carrier === undefined) continue
    const file = fileById.get(role.carrier.fileId)
    if (file === undefined || (file.change ?? 'modify') === 'delete') continue
    const symbols = symbolsFor(index, normalizeGraphPath(file.path))
    const carrier = symbols.find(symbol => symbol.name === role.carrier.symbol
      && (symbol.kind === 'class' || symbol.kind === 'interface'))
    if (carrier === undefined) continue
    carrierSymbols.set(role.id, {
      carrierId: carrier.id,
      memberIds: [carrier.id, ...symbols.filter(symbol => symbol.parent === carrier.id).map(symbol => symbol.id)],
    })
  }
  for (const interaction of graph.interactions ?? []) {
    const roles = (graph.roles ?? []).filter(role => (role.interactions ?? []).includes(interaction.id))
    for (let left = 0; left < roles.length; left++) {
      for (let right = left + 1; right < roles.length; right++) {
        const from = carrierSymbols.get(roles[left].id)
        const to = carrierSymbols.get(roles[right].id)
        if (from === undefined || to === undefined) continue
        const linked = index.reachable(from.memberIds, to.memberIds, 3)
          || index.reachable(to.memberIds, from.memberIds, 3)
        checks.push({
          node: `interaction ${interaction.name} (${roles[left].name} <-> ${roles[right].name})`,
          state: linked ? 'ok' : 'mismatch',
          detail: linked ? 'call path found' : 'no call path between the two carriers',
        })
      }
    }
    const implementing = (graph.methods ?? []).filter(method => method.implements === interaction.id)
    if (typeof interaction.data === 'string' && interaction.data.trim() !== ''
      && implementing.length > 0 && implementing.every(method => !method.input && !method.output)) {
      warnings.push(`interaction "${interaction.name}" declares data but its methods declare no input or output`)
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
  for (const file of graph.files ?? []) {
    lines.push(`  ${file.id} ${file.path} (${file.change ?? 'modify'}) depends on [${(file.dependsOn ?? []).join(', ')}]`)
  }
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
   * Path of one session's rendered graph image.
   * @param {string} sessionId Session id.
   * @param {string} [extension] File extension without a dot.
   * @returns {string} Absolute path.
   */
  graphPathFor(sessionId, extension = 'svg') {
    const directory = join(dirname(this.directory), 'graphs')
    return join(directory, `${sessionId.replace(/[^A-Za-z0-9._-]/g, '_')}.${extension}`)
  }

  /**
   * Read one session's graph.
   * @param {string} sessionId Session id.
   * @returns {Promise<object | undefined>} Stored graph.
   */
  async read(sessionId) {
    let text
    try {
      text = await readFile(this.pathFor(sessionId), 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') return undefined
      throw new Error(`code-map: cannot read goal graph for session ${sessionId}: ${String(error?.message ?? error)}`)
    }
    try {
      return JSON.parse(text)
    } catch (error) {
      throw new Error(`code-map: stored goal graph for session ${sessionId} is not valid JSON: ${String(error?.message ?? error)}`)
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
