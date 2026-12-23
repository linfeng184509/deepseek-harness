import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAnalyzer, writeFile } from './helpers.mjs'
import { validatePlanFile, validatePlanShape, planHash } from '../src/plan.js'
import { computeStatus } from '../src/status.js'
import { verifyPlan } from '../src/verify.js'
import { planDraft } from '../src/project.js'

function basePlan() {
  return {
    requirement: 'Add a greeting function and keep the app syntax clean',
    acceptance: [
      {
        id: 'AC-1',
        text: 'src/new.ts exists with function greet',
        checks: [
          { type: 'file', file: 'src/new.ts' },
          { type: 'symbol', file: 'src/new.ts', name: 'greet', kind: 'function' },
        ],
      },
      {
        id: 'AC-2',
        text: 'app.ts has no eval',
        checks: [
          { type: 'query', file: 'src/app.ts', language: 'typescript', query: '(call_expression function: (identifier) @fn (#eq? @fn "eval")) @call', min: 0, max: 0 },
        ],
      },
      { id: 'AC-3', text: 'tests pass', checks: [{ type: 'test', command: 'node -e "process.exit(0)"' }] },
    ],
    files: [
      { path: 'src/new.ts', change: 'create' },
      { path: 'src/app.ts', change: 'modify' },
    ],
    tasks: [
      { id: 'T1', title: 'create greet', files: ['src/new.ts'], acs: ['AC-1'], dependsOn: [] },
      { id: 'T2', title: 'remove eval', files: ['src/app.ts'], acs: ['AC-2'], dependsOn: ['T1'] },
      { id: 'T3', title: 'run tests', files: ['src/new.ts', 'src/app.ts'], acs: ['AC-3'], dependsOn: ['T2'] },
    ],
  }
}

test('plan validation, baseline, status, and verification form a complete loop', async () => {
  const fixture = await makeAnalyzer({
    'src/app.ts': 'export function login() {\n  eval("1")\n  console.log("login")\n}\n',
  })
  try {
    const plan = basePlan()
    await writeFile(fixture.root, '.tree-sitter/plan.json', JSON.stringify(plan, null, 2))
    const validation = await validatePlanFile(fixture.analyzer)
    assert.equal(validation.ok, true)
    assert.equal(Object.keys(validation.baseline.files).length, 2)

    const initial = await computeStatus(fixture.analyzer)
    assert.equal(initial.taskCounts.done, 0)
    assert.ok(initial.acCounts.fail >= 1)
    assert.ok(initial.files.some(file => file.path === 'src/new.ts' && file.status === 'not_started'))

    await writeFile(fixture.root, 'src/new.ts', 'export function greet(name: string) {\n  return `hello ${name}`\n}\n')
    await writeFile(fixture.root, 'src/app.ts', 'export function login() {\n  console.log("login")\n}\n')
    const implemented = await computeStatus(fixture.analyzer)
    assert.equal(implemented.taskCounts.done, 3)
    assert.equal(implemented.acCounts.pass, 2)
    assert.equal(implemented.acCounts.needsEvidence, 1)

    const withoutEvidence = await verifyPlan(fixture.analyzer, '.tree-sitter/plan.json', [])
    assert.equal(withoutEvidence.verified, false)
    assert.ok(withoutEvidence.blocking.some(item => item.includes('needs_evidence')))

    const withEvidence = await verifyPlan(fixture.analyzer, '.tree-sitter/plan.json', [
      { acId: 'AC-3', command: 'node -e "process.exit(0)"', exitCode: 0 },
    ])
    assert.equal(withEvidence.verified, true)
    assert.deepEqual(withEvidence.blocking, [])

    await writeFile(fixture.root, 'src/new.ts', 'export function greet(name: string {\n')
    const broken = await verifyPlan(fixture.analyzer, '.tree-sitter/plan.json', [
      { acId: 'AC-3', command: 'node -e "process.exit(0)"', exitCode: 0 },
    ])
    assert.equal(broken.verified, false)
    assert.ok(broken.blocking.some(item => item.includes('Syntax error')))

    plan.requirement = 'changed'
    await writeFile(fixture.root, '.tree-sitter/plan.json', JSON.stringify(plan, null, 2))
    const changed = await verifyPlan(fixture.analyzer, '.tree-sitter/plan.json', [])
    assert.equal(changed.verified, false)
    assert.equal(changed.planChanged, true)
    const statusChanged = await computeStatus(fixture.analyzer)
    assert.equal(statusChanged.planChanged, true)
  } finally {
    await fixture.cleanup()
  }
})

test('plan validation rejects inconsistent files, cycles, uncovered ACs, and bad queries', async () => {
  const fixture = await makeAnalyzer({
    'src/app.ts': 'export function login() { return 1 }\n',
  })
  try {
    const existing = {
      requirement: 'x',
      acceptance: [{ id: 'AC-1', text: 'x', checks: [{ type: 'symbol', file: 'src/app.ts', name: 'login' }] }],
      files: [{ path: 'src/app.ts', change: 'create' }],
      tasks: [{ id: 'T1', title: 'x', files: ['src/app.ts'], acs: ['AC-1'], dependsOn: [] }],
    }
    const result = await validatePlanShape(existing, fixture.analyzer)
    assert.equal(result.ok, false)
    assert.ok(result.errors.some(error => error.includes('create target already exists')))

    const cycle = basePlan()
    cycle.tasks[0].dependsOn = ['T2']
    cycle.tasks[1].dependsOn = ['T1']
    const cycleResult = await validatePlanShape(cycle, fixture.analyzer)
    assert.ok(cycleResult.errors.some(error => error.includes('cycle')))

    const uncovered = basePlan()
    uncovered.tasks = uncovered.tasks.filter(task => task.id !== 'T3')
    const uncoveredResult = await validatePlanShape(uncovered, fixture.analyzer)
    assert.ok(uncoveredResult.errors.some(error => error.includes('AC-3 is not covered')))

    const badQuery = basePlan()
    badQuery.acceptance[0].checks = [{ type: 'query', file: 'src/app.ts', language: 'typescript', query: '(bad' }]
    const badQueryResult = await validatePlanShape(badQuery, fixture.analyzer)
    assert.ok(badQueryResult.errors.some(error => error.includes('Invalid query')))
  } finally {
    await fixture.cleanup()
  }
})

test('plan_draft returns project-grounded candidates and an empty skeleton', async () => {
  const fixture = await makeAnalyzer({
    'src/app.ts': 'export function login() {\n  console.log("login")\n}\n',
    'README.md': '# Login app\n\nThe login page uses a form.\n',
  })
  try {
    const draft = await planDraft(fixture.analyzer, { requirement: 'login form validation' })
    assert.ok(draft.candidates.files.some(item => item.file === 'src/app.ts'))
    assert.ok(draft.candidates.symbols.some(item => item.name === 'login'))
    assert.equal(draft.skeleton.requirement, 'login form validation')
    assert.ok(Array.isArray(draft.skeleton.context) && draft.skeleton.context.length > 0)
    for (const key of ['clarifications', 'roles', 'dataStructures', 'interactions', 'files', 'execution', 'acceptance', 'tasks']) {
      assert.ok(Array.isArray(draft.skeleton[key]), `${key} should be an array`)
    }
    assert.ok(draft.keywords.includes('login'))
  } finally {
    await fixture.cleanup()
  }
})
