import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { LANGUAGES } from './languages.js'
import { compileQuery } from './query.js'
import { extractOutline } from './outline.js'
import { getBaseline, saveBaseline } from './state.js'
import { hashText, nowIso, stableStringify } from './util.js'
import { validatePlanModel } from './plan-model.js'

export const DEFAULT_PLAN_PATH = '.tree-sitter/plan.json'
const CHECK_TYPES = new Set(['file', 'symbol', 'annotation', 'component', 'query', 'syntax', 'test'])
const CHANGES = new Set(['create', 'modify', 'delete'])

/** Read a plan JSON file. */
export async function readPlan(analyzer, planPath = DEFAULT_PLAN_PATH) {
  const resolved = analyzer.resolveInput(planPath)
  let raw
  try {
    raw = await fsp.readFile(resolved.abs, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') throw new Error(`Plan file not found: ${resolved.rel}`)
    throw error
  }
  let plan
  try {
    plan = JSON.parse(raw)
  } catch (error) {
    throw new Error(`Plan is not valid JSON: ${error.message}`)
  }
  return { plan, planRel: resolved.rel, planAbs: resolved.abs }
}

/** Stable hash of a plan object. */
export function planHash(plan) {
  return hashText(stableStringify(plan))
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validateCheckShape(check, acId, index, analyzer, errors) {
  const where = `${acId}.checks[${index}]`
  if (!isPlainObject(check)) {
    errors.push(`${where} must be an object`)
    return
  }
  if (!CHECK_TYPES.has(check.type)) {
    errors.push(`${where}.type must be one of ${[...CHECK_TYPES].join(', ')}`)
    return
  }
  if (check.type === 'test') {
    if (check.command !== undefined && typeof check.command !== 'string') errors.push(`${where}.command must be a string`)
    return
  }
  if (typeof check.file !== 'string' || check.file.trim() === '') {
    errors.push(`${where}.file is required`)
    return
  }
  if (path.isAbsolute(check.file)) {
    errors.push(`${where}.file must be workspace-relative, got absolute path`)
    return
  }
  try {
    analyzer.resolveInput(check.file)
  } catch (error) {
    errors.push(`${where}.file: ${error.message}`)
    return
  }
  if (check.type === 'file') {
    if (check.exists !== undefined && typeof check.exists !== 'boolean') errors.push(`${where}.exists must be a boolean`)
    if (check.changed !== undefined && typeof check.changed !== 'boolean') errors.push(`${where}.changed must be a boolean`)
    return
  }
  if (check.type === 'symbol') {
    if (typeof check.name !== 'string' || check.name === '') errors.push(`${where}.name is required`)
    if (check.kind !== undefined && typeof check.kind !== 'string') errors.push(`${where}.kind must be a string`)
    if (check.exists !== undefined && typeof check.exists !== 'boolean') errors.push(`${where}.exists must be a boolean`)
    return
  }
  if (check.type === 'annotation') {
    if (typeof check.name !== 'string' || check.name === '') errors.push(`${where}.name is required`)
    if (check.argument !== undefined && typeof check.argument !== 'string') errors.push(`${where}.argument must be a string`)
    return
  }
  if (check.type === 'component') {
    if (typeof check.name !== 'string' || check.name === '') errors.push(`${where}.name is required`)
    return
  }
  if (check.type === 'query') {
    if (typeof check.query !== 'string' || check.query.trim() === '') errors.push(`${where}.query is required`)
    if (check.language !== undefined && LANGUAGES[check.language] === undefined) {
      errors.push(`${where}.language is not supported: ${check.language}`)
      return
    }
    if (check.min !== undefined && (typeof check.min !== 'number' || check.min < 0)) errors.push(`${where}.min must be a non-negative number`)
    if (check.max !== undefined && (typeof check.max !== 'number' || check.max < 0)) errors.push(`${where}.max must be a non-negative number`)
    return
  }
  if (check.type === 'syntax') return
}

async function validateQueryCompilation(check, where, analyzer, errors) {
  if (check.type !== 'query' || typeof check.query !== 'string') return
  let language = check.language
  if (language === undefined) {
    let rel
    try {
      rel = analyzer.resolveInput(check.file).rel
    } catch {
      return
    }
    const exists = await analyzer.isFile(rel)
    if (!exists) {
      errors.push(`${where}.language is required for a query check on a file that does not exist yet`)
      return
    }
    language = analyzer.languageFor(rel)
    if (language === undefined) {
      errors.push(`${where}.language is required for an unsupported file type`)
      return
    }
  }
  try {
    await compileQuery(language, check.query)
  } catch (error) {
    errors.push(`${where}.query: ${error.message}`)
  }
}

/** Validate plan shape and consistency with the current workspace. */
export async function validatePlanShape(plan, analyzer, options = {}) {
  const errors = []
  const warnings = []
  if (!isPlainObject(plan)) return { ok: false, errors: ['Plan must be a JSON object'], warnings }
  if (typeof plan.requirement !== 'string' || plan.requirement.trim() === '') errors.push('requirement must be a non-empty string')
  const acceptance = Array.isArray(plan.acceptance) ? plan.acceptance : []
  if (!Array.isArray(plan.acceptance)) errors.push('acceptance must be an array')
  const files = Array.isArray(plan.files) ? plan.files : []
  if (!Array.isArray(plan.files)) errors.push('files must be an array')
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : []
  if (!Array.isArray(plan.tasks)) errors.push('tasks must be an array')

  const acIds = new Set()
  for (const [index, ac] of acceptance.entries()) {
    const where = `acceptance[${index}]`
    if (!isPlainObject(ac)) {
      errors.push(`${where} must be an object`)
      continue
    }
    if (typeof ac.id !== 'string' || ac.id === '') errors.push(`${where}.id is required`)
    else if (acIds.has(ac.id)) errors.push(`${where}.id is duplicated: ${ac.id}`)
    else acIds.add(ac.id)
    if (typeof ac.text !== 'string' || ac.text.trim() === '') errors.push(`${where}.text is required`)
    if (!Array.isArray(ac.checks) || ac.checks.length === 0) {
      errors.push(`${where}.checks must be a non-empty array`)
      continue
    }
    for (const [checkIndex, check] of ac.checks.entries()) {
      validateCheckShape(check, `${ac.id ?? where}`, checkIndex, analyzer, errors)
      await validateQueryCompilation(check, `${ac.id ?? where}.checks[${checkIndex}]`, analyzer, errors)
    }
  }

  const fileSet = new Set()
  for (const [index, item] of files.entries()) {
    const where = `files[${index}]`
    if (!isPlainObject(item)) {
      errors.push(`${where} must be an object`)
      continue
    }
    if (typeof item.path !== 'string' || item.path === '') {
      errors.push(`${where}.path is required`)
      continue
    }
    if (path.isAbsolute(item.path)) {
      errors.push(`${where}.path must be workspace-relative`)
      continue
    }
    if (!CHANGES.has(item.change)) errors.push(`${where}.change must be create, modify, or delete`)
    let rel
    try {
      rel = analyzer.resolveInput(item.path).rel
    } catch (error) {
      errors.push(`${where}.path: ${error.message}`)
      continue
    }
    if (fileSet.has(rel)) errors.push(`${where}.path is duplicated: ${rel}`)
    fileSet.add(rel)
    if (options.skipFileExistence !== true) {
      const exists = await analyzer.isFile(rel)
      const isDirectory = await analyzer.isDirectory(rel)
      if (isDirectory) {
        errors.push(`${where}.path is a directory: ${rel}`)
        continue
      }
      if (item.change === 'create' && exists) errors.push(`${where}: create target already exists: ${rel}`)
      if ((item.change === 'modify' || item.change === 'delete') && !exists) errors.push(`${where}: ${item.change} target does not exist: ${rel}`)
    }
  }

  const taskIds = new Set()
  const taskFiles = new Set()
  const taskAcs = new Set()
  for (const [index, task] of tasks.entries()) {
    const where = `tasks[${index}]`
    if (!isPlainObject(task)) {
      errors.push(`${where} must be an object`)
      continue
    }
    if (typeof task.id !== 'string' || task.id === '') errors.push(`${where}.id is required`)
    else if (taskIds.has(task.id)) errors.push(`${where}.id is duplicated: ${task.id}`)
    else taskIds.add(task.id)
    if (typeof task.title !== 'string' || task.title.trim() === '') errors.push(`${where}.title is required`)
    if (!Array.isArray(task.files)) errors.push(`${where}.files must be an array`)
    else {
      if (task.files.length === 0) warnings.push(`${where}.files is empty`)
      for (const file of task.files) {
        let rel
        try {
          rel = analyzer.resolveInput(file).rel
        } catch (error) {
          errors.push(`${where}.files: ${error.message}`)
          continue
        }
        if (!fileSet.has(rel)) errors.push(`${where}.files references an unknown file: ${file}`)
        taskFiles.add(rel)
      }
    }
    if (!Array.isArray(task.acs)) errors.push(`${where}.acs must be an array`)
    else {
      if (task.acs.length === 0) warnings.push(`${where}.acs is empty`)
      for (const acId of task.acs) {
        if (!acIds.has(acId)) errors.push(`${where}.acs references an unknown AC: ${acId}`)
        taskAcs.add(acId)
      }
    }
    if (task.dependsOn !== undefined && !Array.isArray(task.dependsOn)) errors.push(`${where}.dependsOn must be an array`)
  }
  for (const task of tasks) {
    if (!isPlainObject(task) || !Array.isArray(task.dependsOn)) continue
    for (const dependency of task.dependsOn) {
      if (dependency === task.id) errors.push(`Task ${task.id} depends on itself`)
      else if (!taskIds.has(dependency)) errors.push(`Task ${task.id} depends on an unknown task: ${dependency}`)
    }
  }
  for (const acId of acIds) {
    if (!taskAcs.has(acId)) errors.push(`Acceptance criterion ${acId} is not covered by any task`)
  }
  for (const file of fileSet) {
    if (!taskFiles.has(file)) warnings.push(`File ${file} is not referenced by any task`)
  }
  const cycle = findCycle(tasks)
  if (cycle !== undefined) errors.push(`Task dependency cycle: ${cycle.join(' -> ')}`)

  const model = await validatePlanModel(plan, analyzer)
  errors.push(...model.errors)
  warnings.push(...model.warnings)
  const review = buildReview(plan, errors, warnings, model.checks)
  return { ok: errors.length === 0, errors, warnings, review }
}

function buildReview(plan, errors, warnings, modelChecks) {
  const acceptance = Array.isArray(plan.acceptance) ? plan.acceptance : []
  const tasks = Array.isArray(plan.tasks) ? plan.tasks : []
  const files = Array.isArray(plan.files) ? plan.files : []
  const taskAcs = new Set(tasks.flatMap(task => Array.isArray(task?.acs) ? task.acs : []))
  const taskFiles = new Set(tasks.flatMap(task => Array.isArray(task?.files) ? task.files : []))
  const basic = [
    {
      id: 'requirement',
      label: '需求澄清',
      status: typeof plan.requirement === 'string' && plan.requirement.trim() !== '' ? 'pass' : 'fail',
      detail: typeof plan.requirement === 'string' ? '' : 'requirement is missing',
    },
    {
      id: 'acceptance',
      label: '验收标准',
      status: acceptance.length > 0 && acceptance.every(ac => Array.isArray(ac?.checks) && ac.checks.length > 0) ? 'pass' : 'fail',
      detail: acceptance.length === 0 ? 'acceptance is empty' : '',
    },
    {
      id: 'acceptance-coverage',
      label: '验收标准与任务对齐',
      status: acceptance.length > 0 && acceptance.every(ac => taskAcs.has(ac.id)) ? 'pass' : 'fail',
      detail: acceptance.filter(ac => !taskAcs.has(ac.id)).map(ac => `uncovered AC: ${ac.id}`).join('; '),
    },
    {
      id: 'files',
      label: '文件规划',
      status: files.every(file => isPlainObject(file) && typeof file.path === 'string' && CHANGES.has(file.change)) ? 'pass' : 'fail',
      detail: files.filter(file => !(isPlainObject(file) && typeof file.path === 'string' && CHANGES.has(file.change))).length > 0
        ? 'some files lack path/change'
        : '',
    },
    {
      id: 'tasks',
      label: '任务规划',
      status: tasks.length > 0 || files.length === 0 ? 'pass' : 'warn',
      detail: tasks.length === 0 ? 'no tasks declared' : '',
    },
    {
      id: 'file-task-coverage',
      label: '文件与任务对齐',
      status: files.every(file => taskFiles.has(file.path)) ? 'pass' : 'warn',
      detail: files.filter(file => !taskFiles.has(file.path)).map(file => `file without task: ${file.path}`).join('; '),
    },
  ]
  return {
    aligned: errors.length === 0,
    checks: [...basic, ...modelChecks],
    findings: [
      ...errors.map(message => ({ severity: 'error', message })),
      ...warnings.map(message => ({ severity: 'warning', message })),
    ],
  }
}

/** Format a plan review. */
export function formatReview(review) {
  if (review === undefined) return 'No review available.'
  const lines = [`Review: ${review.aligned ? 'aligned' : 'NOT aligned'}`]
  for (const check of review.checks ?? []) {
    const detail = check.detail === undefined || check.detail === '' ? '' : ` — ${check.detail}`
    lines.push(`- [${check.status}] ${check.label}${detail}`)
  }
  const findings = review.findings ?? []
  if (findings.length > 0) {
    lines.push('Findings:')
    for (const finding of findings.slice(0, 40)) lines.push(`- [${finding.severity}] ${finding.message}`)
  }
  return lines.join('\n')
}

/** Build a dependency-sorted file-operation execution plan. */
export function buildExecutionPlan(plan, analyzer) {
  const files = Array.isArray(plan.files) ? plan.files : []
  const nodes = files
    .filter(file => isPlainObject(file) && typeof file.path === 'string')
    .map((file, index) => ({
      path: analyzer.resolveInput(file.path).rel,
      change: file.change,
      dependsOn: Array.isArray(file.dependsOn) ? file.dependsOn : [],
      index,
    }))
  const nodeMap = new Map(nodes.map(node => [node.path, node]))
  const edges = new Map(nodes.map(node => [node.path, []]))
  const incoming = new Map(nodes.map(node => [node.path, 0]))
  for (const node of nodes) {
    for (const dependency of node.dependsOn) {
      if (typeof dependency !== 'string') continue
      let target
      try {
        target = analyzer.resolveInput(dependency).rel
      } catch {
        continue
      }
      if (!nodeMap.has(target) || target === node.path) continue
      edges.get(target).push(node.path)
      incoming.set(node.path, incoming.get(node.path) + 1)
    }
  }
  const ready = nodes.filter(node => incoming.get(node.path) === 0).sort((a, b) => {
    const deleteOrder = (a.change === 'delete' ? 1 : 0) - (b.change === 'delete' ? 1 : 0)
    return deleteOrder !== 0 ? deleteOrder : a.index - b.index
  })
  const execution = []
  while (ready.length > 0) {
    const node = ready.shift()
    execution.push({ order: execution.length + 1, file: node.path, action: node.change })
    for (const next of edges.get(node.path)) {
      incoming.set(next, incoming.get(next) - 1)
      if (incoming.get(next) === 0) {
        ready.push(nodeMap.get(next))
        ready.sort((a, b) => {
          const deleteOrder = (a.change === 'delete' ? 1 : 0) - (b.change === 'delete' ? 1 : 0)
          return deleteOrder !== 0 ? deleteOrder : a.index - b.index
        })
      }
    }
  }
  if (execution.length !== nodes.length) {
    const remaining = nodes.filter(node => !execution.some(item => item.file === node.path)).map(node => node.path)
    return { ok: false, errors: [`File dependency cycle or unresolved order: ${remaining.join(', ')}`], execution: [] }
  }
  return { ok: true, errors: [], execution }
}

function findCycle(tasks) {
  const graph = new Map()
  for (const task of tasks) {
    if (!isPlainObject(task) || typeof task.id !== 'string' || !Array.isArray(task.dependsOn)) continue
    graph.set(task.id, task.dependsOn.filter(dependency => typeof dependency === 'string'))
  }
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

async function snapshotFiles(plan, analyzer) {
  const files = {}
  for (const item of plan.files ?? []) {
    const rel = analyzer.resolveInput(item.path).rel
    const exists = await analyzer.isFile(rel)
    if (!exists) {
      files[rel] = { exists: false, hash: null, symbols: [] }
      continue
    }
    let hash = null
    let symbols = []
    try {
      const text = await analyzer.readText(rel)
      hash = hashText(text)
      if (analyzer.languageFor(rel) !== undefined) {
        const doc = await analyzer.getDocument(rel)
        symbols = extractOutline(doc).items
          .filter(item => item.kind !== 'section' && item.kind !== 'element' && item.kind !== 'heading' && item.kind !== 'code' && item.kind !== 'field')
          .map(item => ({ name: item.name, kind: item.kind }))
      }
    } catch {
      // A file that cannot be read is still recorded as existing without a hash.
    }
    files[rel] = { exists: true, hash, symbols }
  }
  return files
}

/** Validate a plan and, when valid, record its baseline. */
export async function validateAndBaseline(plan, analyzer, planRel, options = {}) {
  const result = await validatePlanShape(plan, analyzer)
  let baseline
  if (result.ok && options.save !== false) {
    baseline = {
      planHash: planHash(plan),
      validatedAt: nowIso(),
      files: await snapshotFiles(plan, analyzer),
    }
    await saveBaseline(analyzer, planRel, baseline)
  }
  return { ...result, baseline }
}

/** Validate an existing plan file and record its baseline. */
export async function validatePlanFile(analyzer, planPath = DEFAULT_PLAN_PATH) {
  const { plan, planRel } = await readPlan(analyzer, planPath)
  return await validateAndBaseline(plan, analyzer, planRel)
}

/** Read the baseline for a plan file. */
export async function readPlanBaseline(analyzer, planRel) {
  return await getBaseline(analyzer, planRel)
}
