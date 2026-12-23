import { evaluatePlan } from './evaluate.js'
import { planHash, readPlan, readPlanBaseline, validatePlanShape } from './plan.js'

/** Verify a validated plan against the current code and test evidence. */
export async function verifyPlan(analyzer, planPath, evidence = []) {
  const { plan, planRel } = await readPlan(analyzer, planPath)
  const baseline = await readPlanBaseline(analyzer, planRel)
  if (baseline === undefined) throw new Error(`No baseline for ${planRel}. Run tree_sitter_dev plan_validate first.`)
  if (baseline.planHash !== planHash(plan)) {
    return {
      verified: false,
      planRel,
      plan,
      planChanged: true,
      blocking: ['The plan changed after validation. Run tree_sitter_dev plan_validate again before verifying.'],
      acceptance: [],
      files: [],
      tasks: [],
      diagnostics: [],
      validation: { ok: false, errors: ['Plan changed after validation'], warnings: [] },
    }
  }
  const validation = await validatePlanShape(plan, analyzer, { skipFileExistence: true })
  const evaluation = await evaluatePlan(analyzer, {
    plan,
    baseline,
    evidence: Array.isArray(evidence) ? evidence : [],
    mode: 'verify',
    planChanged: false,
  })
  const blocking = []
  if (!validation.ok) blocking.push(...validation.errors)
  for (const ac of evaluation.acceptance) {
    if (ac.status !== 'pass') {
      const failed = ac.checks.filter(check => check.status !== 'pass').map(check => `${check.checkId} ${check.status}: ${check.message}`)
      blocking.push(`AC ${ac.id} is ${ac.status}: ${failed.join('; ') || ac.text}`)
    }
  }
  for (const file of evaluation.files) {
    if (file.status !== 'done') blocking.push(`File ${file.path} is ${file.status} (planned ${file.change})`)
  }
  for (const diagnostic of evaluation.diagnostics) {
    blocking.push(`Syntax error ${diagnostic.file}:${diagnostic.range.startLine}:${diagnostic.range.startColumn}: ${diagnostic.message}`)
  }
  for (const task of evaluation.tasks) {
    if (!task.verified) blocking.push(`Task ${task.id} is not verified (status ${task.status})`)
  }
  for (const carrier of evaluation.model?.missingCarriers ?? []) {
    blocking.push(`Goal-graph carrier not found: ${carrier.file} ${carrier.kind} ${carrier.name} (role ${carrier.role})`)
  }
  for (const method of evaluation.model?.missingMethods ?? []) {
    blocking.push(`Goal-graph method not found: ${method.file} ${method.name} (interaction ${method.interaction})`)
  }
  if (evaluation.drift.removedSymbols.length > 0) {
    blocking.push(`Baseline symbols were removed: ${evaluation.drift.removedSymbols.slice(0, 10).map(symbol => `${symbol.file}:${symbol.name}`).join(', ')}`)
  }
  return {
    verified: blocking.length === 0,
    planRel,
    plan,
    planChanged: false,
    validation,
    ...evaluation,
    blocking,
  }
}

/** Format a verification report. */
export function formatVerification(report) {
  const lines = []
  lines.push(`Verified: ${report.verified ? 'YES' : 'NO'}`)
  if (report.planChanged) lines.push('Plan changed after validation.')
  if (report.plan?.requirement !== undefined) lines.push(`Requirement: ${report.plan.requirement}`)
  if (report.blocking?.length > 0) {
    lines.push('Blocking:')
    for (const item of report.blocking.slice(0, 40)) lines.push(`- ${item}`)
  }
  if (report.acceptance?.length > 0) {
    lines.push('Acceptance:')
    for (const ac of report.acceptance) {
      lines.push(`- ${ac.id} [${ac.status}] ${ac.text}`)
      for (const check of ac.checks) lines.push(`    ${check.checkId} [${check.status}] ${check.message}`)
    }
  }
  if (report.files?.length > 0) {
    lines.push('Files:')
    for (const file of report.files) lines.push(`- [${file.status}] ${file.change} ${file.path}`)
  }
  if (report.tasks?.length > 0) {
    lines.push('Tasks:')
    for (const task of report.tasks) lines.push(`- ${task.id} [${task.status}] verified=${task.verified} ${task.title}`)
  }
  if (report.model !== undefined && ((report.model.carriers?.length ?? 0) + (report.model.methods?.length ?? 0) > 0)) {
    lines.push(`Goal graph: carriers ${report.model.carriers.length - report.model.missingCarriers.length}/${report.model.carriers.length}; methods ${report.model.methods.length - report.model.missingMethods.length}/${report.model.methods.length}`)
    for (const carrier of report.model.missingCarriers.slice(0, 20)) lines.push(`- missing carrier: ${carrier.file} ${carrier.kind} ${carrier.name}`)
    for (const method of report.model.missingMethods.slice(0, 20)) lines.push(`- missing method: ${method.file} ${method.name}`)
  }
  if (report.diagnostics?.length > 0) {
    lines.push('Syntax diagnostics:')
    for (const diagnostic of report.diagnostics.slice(0, 20)) lines.push(`- ${diagnostic.file}:${diagnostic.range.startLine}:${diagnostic.range.startColumn} ${diagnostic.message}`)
  }
  return lines.join('\n')
}
