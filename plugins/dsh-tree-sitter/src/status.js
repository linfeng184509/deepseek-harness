import { evaluatePlan } from './evaluate.js'
import { planHash, readPlan, readPlanBaseline } from './plan.js'

/** Compute execution status for a plan file. */
export async function computeStatus(analyzer, planPath) {
  const { plan, planRel } = await readPlan(analyzer, planPath)
  const baseline = await readPlanBaseline(analyzer, planRel)
  if (baseline === undefined) throw new Error(`No baseline for ${planRel}. Run tree_sitter_dev plan_validate first.`)
  const planChanged = baseline.planHash !== planHash(plan)
  const evaluation = await evaluatePlan(analyzer, { plan, baseline, mode: 'status', evidence: [], planChanged })
  const taskCounts = { total: evaluation.tasks.length, done: 0, inProgress: 0, pending: 0, blocked: 0 }
  for (const task of evaluation.tasks) {
    if (task.status === 'done') taskCounts.done++
    else if (task.status === 'in_progress') taskCounts.inProgress++
    else if (task.status === 'blocked') taskCounts.blocked++
    else taskCounts.pending++
  }
  const acCounts = { total: evaluation.acceptance.length, pass: 0, fail: 0, notStarted: 0, needsEvidence: 0, blocked: 0 }
  for (const ac of evaluation.acceptance) {
    if (ac.status === 'pass') acCounts.pass++
    else if (ac.status === 'fail') acCounts.fail++
    else if (ac.status === 'not_started') acCounts.notStarted++
    else if (ac.status === 'needs_evidence') acCounts.needsEvidence++
    else acCounts.blocked++
  }
  return {
    plan,
    planRel,
    baseline,
    planChanged,
    taskCounts,
    acCounts,
    ...evaluation,
  }
}

/** Format execution status. */
export function formatStatus(status) {
  const lines = []
  lines.push(`Plan: ${status.planRel}`)
  lines.push(`Requirement: ${status.plan.requirement}`)
  lines.push(`Progress: tasks ${status.taskCounts.done}/${status.taskCounts.total} done, ${status.taskCounts.inProgress} in progress, ${status.taskCounts.pending} pending, ${status.taskCounts.blocked} blocked`)
  lines.push(`Acceptance: ${status.acCounts.pass}/${status.acCounts.total} pass, ${status.acCounts.fail} fail, ${status.acCounts.notStarted} not started, ${status.acCounts.needsEvidence} need evidence`)
  lines.push('Tasks are done when their files are complete and structural checks pass; runtime test evidence is tracked separately.')
  if (status.planChanged) lines.push('Warning: the plan changed after its baseline was recorded; run plan_validate again.')
  lines.push('Files:')
  for (const file of status.files) {
    const changed = file.status === 'done' ? 'done' : file.status
    lines.push(`- [${changed}] ${file.change} ${file.path} (baseline symbols ${file.baselineSymbolCount}, current ${file.currentSymbolCount})`)
    if (file.removedSymbols.length > 0) lines.push(`  removed: ${file.removedSymbols.map(symbol => symbol.name).join(', ')}`)
  }
  lines.push('Tasks:')
  for (const task of status.tasks) {
    const declared = task.declaredStatus === undefined ? '' : ` (declared ${task.declaredStatus})`
    lines.push(`- ${task.id} [${task.status}]${declared} ${task.title}`)
  }
  lines.push('Acceptance checks:')
  for (const ac of status.acceptance) {
    lines.push(`- ${ac.id} [${ac.status}] ${ac.text}`)
    for (const check of ac.checks) {
      if (check.status !== 'pass') lines.push(`    ${check.checkId} [${check.status}] ${check.message}`)
    }
  }
  if (status.diagnostics.length > 0) {
    lines.push('Syntax diagnostics:')
    for (const diagnostic of status.diagnostics.slice(0, 20)) {
      lines.push(`- ${diagnostic.file}:${diagnostic.range.startLine}:${diagnostic.range.startColumn} ${diagnostic.message}`)
    }
  }
  if (status.drift.removedSymbols.length > 0) {
    lines.push('Drift: baseline symbols removed:')
    for (const symbol of status.drift.removedSymbols.slice(0, 20)) lines.push(`- ${symbol.file} [${symbol.kind}] ${symbol.name}`)
  }
  if (status.drift.missingModifiedFiles.length > 0) {
    lines.push(`Drift: modified files missing: ${status.drift.missingModifiedFiles.join(', ')}`)
  }
  if (status.model !== undefined && ((status.model.carriers?.length ?? 0) + (status.model.methods?.length ?? 0) > 0)) {
    lines.push(`Goal graph: carriers ${status.model.carriers.length - status.model.missingCarriers.length}/${status.model.carriers.length}; methods ${status.model.methods.length - status.model.missingMethods.length}/${status.model.methods.length}`)
    for (const carrier of status.model.missingCarriers.slice(0, 20)) lines.push(`- missing carrier: ${carrier.file} ${carrier.kind} ${carrier.name}`)
    for (const method of status.model.missingMethods.slice(0, 20)) lines.push(`- missing method: ${method.file} ${method.name}`)
  }
  return lines.join('\n')
}
