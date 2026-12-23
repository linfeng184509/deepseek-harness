import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { LANGUAGES } from './languages.js'
import { compileQuery } from './query.js'
import { extractOutline } from './outline.js'
import { getBaseline, saveBaseline } from './state.js'
import { hashText, nowIso, stableStringify } from './util.js'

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

  return { ok: errors.length === 0, errors, warnings }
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
