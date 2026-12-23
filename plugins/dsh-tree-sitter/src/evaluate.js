import { evaluateCheck } from './checks.js'
import { collectSyntaxDiagnostics } from './diagnostics.js'
import { extractOutline } from './outline.js'
import { planHash } from './plan.js'
import { hashText } from './util.js'
import { evaluatePlanModel } from './model-status.js'

const STATUS_ORDER = ['blocked', 'fail', 'not_started', 'needs_evidence', 'pass']

function aggregateStatus(statuses) {
  for (const status of STATUS_ORDER) {
    if (statuses.includes(status)) return status
  }
  return 'pass'
}

async function currentSymbols(analyzer, rel) {
  if (analyzer.languageFor(rel) === undefined) return []
  try {
    const doc = await analyzer.getDocument(rel)
    return extractOutline(doc).items
      .filter(item => item.kind !== 'section' && item.kind !== 'element' && item.kind !== 'heading' && item.kind !== 'code' && item.kind !== 'field')
      .map(item => ({ name: item.name, kind: item.kind }))
  } catch {
    return []
  }
}

async function evaluateFile(analyzer, item, baseline) {
  const rel = analyzer.resolveInput(item.path).rel
  const exists = await analyzer.isFile(rel)
  const base = baseline?.files?.[rel]
  let hash = null
  let symbols = []
  if (exists) {
    try {
      hash = hashText(await analyzer.readText(rel))
    } catch {
      hash = null
    }
    symbols = await currentSymbols(analyzer, rel)
  }
  let status
  if (item.change === 'create') {
    status = exists ? 'done' : 'not_started'
  } else if (item.change === 'modify') {
    if (!exists) status = 'missing'
    else if (base?.hash === null || base?.hash === undefined) status = 'unknown'
    else status = hash !== base.hash ? 'done' : 'not_started'
  } else if (item.change === 'delete') {
    status = exists ? 'not_started' : 'done'
  } else {
    status = 'unknown'
  }
  const baselineSymbols = base?.symbols ?? []
  const currentSet = new Set(symbols.map(symbol => `${symbol.kind}:${symbol.name}`))
  const baseSet = new Set(baselineSymbols.map(symbol => `${symbol.kind}:${symbol.name}`))
  return {
    path: rel,
    change: item.change,
    exists,
    status,
    hash,
    baselineHash: base?.hash ?? null,
    removedSymbols: baselineSymbols.filter(symbol => !currentSet.has(`${symbol.kind}:${symbol.name}`)),
    addedSymbols: symbols.filter(symbol => !baseSet.has(`${symbol.kind}:${symbol.name}`)),
    baselineSymbolCount: baselineSymbols.length,
    currentSymbolCount: symbols.length,
  }
}

async function evaluateAcceptance(analyzer, plan, baseline, evidence, mode) {
  const acceptance = []
  for (const ac of plan.acceptance ?? []) {
    const checks = []
    for (const [index, check] of (ac.checks ?? []).entries()) {
      const checkId = check.id ?? `${ac.id}:${index}`
      const result = await evaluateCheck(check, analyzer, {
        mode,
        evidence,
        baseline,
        acId: ac.id,
        checkId,
      })
      checks.push({ index, check, checkId, ...result })
    }
    acceptance.push({
      id: ac.id,
      text: ac.text,
      status: aggregateStatus(checks.map(check => check.status)),
      checks,
    })
  }
  return acceptance
}

function evaluateTasks(analyzer, plan, fileStates, acceptance, mode) {
  const fileMap = new Map(fileStates.map(file => [file.path, file]))
  const acMap = new Map(acceptance.map(ac => [ac.id, ac]))
  return (plan.tasks ?? []).map(task => {
    const files = (task.files ?? [])
      .map(file => {
        try { return analyzer.resolveInput(file).rel } catch { return file }
      })
      .map(file => fileMap.get(file))
      .filter(Boolean)
    const acs = (task.acs ?? []).map(id => acMap.get(id)).filter(Boolean)
    const allFilesDone = files.length === 0 ? true : files.every(file => file.status === 'done')
    const structuralAcsPass = acs.every(ac => ac.status === 'pass' || ac.status === 'needs_evidence')
    const allAcsPass = acs.every(ac => ac.status === 'pass')
    const blocked = files.some(file => file.status === 'missing' || file.status === 'unknown')
      || acs.some(ac => ac.status === 'blocked' || ac.status === 'fail')
    const progress = files.some(file => file.status === 'done')
      || acs.some(ac => ac.status !== 'not_started')
    let status
    if (blocked) status = 'blocked'
    else if (allFilesDone && structuralAcsPass) status = 'done'
    else if (progress) status = 'in_progress'
    else status = 'pending'
    return {
      id: task.id,
      title: task.title,
      declaredStatus: task.status,
      status,
      verified: allFilesDone && allAcsPass,
      files: files.map(file => file.path),
      acs: acs.map(ac => ac.id),
      dependsOn: task.dependsOn ?? [],
    }
  })
}

/** Evaluate plan files, acceptance checks, tasks, diagnostics, and drift. */
export async function evaluatePlan(analyzer, options) {
  const { plan, baseline, evidence = [], mode = 'status', planChanged = false } = options
  const fileStates = []
  for (const item of plan.files ?? []) fileStates.push(await evaluateFile(analyzer, item, baseline))
  const acceptance = await evaluateAcceptance(analyzer, plan, baseline, evidence, mode)
  const tasks = evaluateTasks(analyzer, plan, fileStates, acceptance, mode)
  const model = await evaluatePlanModel(analyzer, plan)
  const diagnostics = []
  for (const file of fileStates) {
    if (!file.exists || analyzer.languageFor(file.path) === undefined) continue
    try {
      const doc = await analyzer.getDocument(file.path)
      for (const diagnostic of collectSyntaxDiagnostics(doc, 20)) {
        if (diagnostics.length >= 100) break
        diagnostics.push({ file: file.path, ...diagnostic })
      }
    } catch {
      // Unsupported or unreadable files are already reflected in file state.
    }
  }
  const removedSymbols = []
  for (const file of fileStates) {
    for (const symbol of file.removedSymbols) removedSymbols.push({ file: file.path, ...symbol })
  }
  return {
    planHash: planHash(plan),
    planChanged,
    files: fileStates,
    acceptance,
    tasks,
    model,
    diagnostics,
    drift: {
      planChanged,
      removedSymbols,
      missingModifiedFiles: fileStates.filter(file => file.change === 'modify' && file.status === 'missing').map(file => file.path),
    },
  }
}
