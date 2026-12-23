import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import { makeAnalyzer, writeFile } from './helpers.mjs'
import { buildExecutionPlan, formatReview, validatePlanFile, validatePlanShape } from '../src/plan.js'
import { verifyPlan } from '../src/verify.js'
import { computeStatus } from '../src/status.js'
import { buildGoalGraphMermaid } from '../src/goal-graph.js'

const JAVA = `package demo;
public class CustomersController {
  public FollowUpList listFollowUps(String id) {
    return null;
  }
}
class FollowUpList {}
`
const VUE = `<template><AppShell /></template>
<script setup lang="ts">
const x = 1
</script>
`

function goalGraph() {
  return {
    requirement: 'Show follow-ups for a customer',
    context: [{ source: 'user', text: 'The customer detail page needs follow-up records.' }],
    clarifications: [{ question: 'Which endpoint?', answer: 'GET /customers/{id}/follow-ups' }],
    roles: [
      { id: 'role-ui', name: 'Customer UI', responsibility: 'Display follow-up records', interactions: ['int-list'] },
      { id: 'role-api', name: 'Customer API', responsibility: 'Serve follow-up records', interactions: ['int-list'] },
    ],
    dataStructures: [
      { id: 'ds-id', name: 'CustomerId', fields: [{ name: 'value', type: 'string' }] },
      { id: 'ds-followups', name: 'FollowUpList', fields: [{ name: 'items', type: 'FollowUp[]' }] },
    ],
    interactions: [
      { id: 'int-list', name: 'list follow-ups', from: 'role-ui', to: 'role-api', dataStructures: ['ds-id', 'ds-followups'] },
    ],
    files: [
      {
        path: 'src/CustomersController.java',
        change: 'modify',
        dependsOn: [],
        carriers: [{ id: 'carrier-api', role: 'role-api', kind: 'class', name: 'CustomersController' }],
        methods: [{ id: 'method-list', interaction: 'int-list', carrier: 'carrier-api', name: 'listFollowUps', inputs: ['ds-id'], outputs: ['ds-followups'] }],
      },
      {
        path: 'src/App.vue',
        change: 'modify',
        dependsOn: ['src/CustomersController.java'],
        carriers: [{ id: 'carrier-ui', role: 'role-ui', kind: 'component', name: 'AppShell' }],
        methods: [],
      },
    ],
    execution: [
      { order: 1, file: 'src/CustomersController.java', action: 'modify' },
      { order: 2, file: 'src/App.vue', action: 'modify' },
    ],
    acceptance: [
      { id: 'AC-1', text: 'API carrier exists', checks: [{ type: 'symbol', file: 'src/CustomersController.java', name: 'CustomersController', kind: 'class' }] },
      { id: 'AC-2', text: 'UI carrier exists', checks: [{ type: 'component', file: 'src/App.vue', name: 'AppShell' }] },
    ],
    tasks: [
      { id: 'T1', title: 'API', files: ['src/CustomersController.java'], acs: ['AC-1'], dependsOn: [] },
      { id: 'T2', title: 'UI', files: ['src/App.vue'], acs: ['AC-2'], dependsOn: ['T1'] },
    ],
  }
}

test('goal graph validates roles, interactions, data structures, carriers, methods, and execution order', async () => {
  const fixture = await makeAnalyzer({ 'src/CustomersController.java': JAVA, 'src/App.vue': VUE })
  try {
    await writeFile(fixture.root, '.tree-sitter/plan.json', JSON.stringify(goalGraph(), null, 2))
    const validation = await validatePlanFile(fixture.analyzer)
    assert.equal(validation.ok, true, validation.errors.join('\n'))
    assert.equal(validation.review.aligned, true)
    for (const id of ['roles', 'interactions', 'data-structures', 'file-mapping', 'execution']) {
      const check = validation.review.checks.find(item => item.id === id)
      assert.equal(check.status, 'pass', `${id}: ${check.detail}`)
    }
    const execution = buildExecutionPlan(goalGraph(), fixture.analyzer)
    assert.equal(execution.ok, true)
    assert.deepEqual(execution.execution.map(item => item.file), ['src/CustomersController.java', 'src/App.vue'])
    const mermaid = buildGoalGraphMermaid(goalGraph())
    assert.match(mermaid, /flowchart LR/)
    assert.match(mermaid, /role_0/)
    assert.match(mermaid, /list follow-ups/)
    assert.match(mermaid, /CustomersController/)

    await fsp.appendFile(`${fixture.root}/src/CustomersController.java`, '\n')
    await fsp.appendFile(`${fixture.root}/src/App.vue`, '\n')
    const status = await computeStatus(fixture.analyzer)
    assert.equal(status.model.carriers.every(item => item.found), true)
    assert.equal(status.model.methods.every(item => item.found), true)
    const verified = await verifyPlan(fixture.analyzer, '.tree-sitter/plan.json', [])
    assert.equal(verified.verified, true, verified.blocking.join('\n'))
    assert.match(formatReview(validation.review), /aligned/)
  } finally {
    await fixture.cleanup()
  }
})

test('goal graph review rejects missing carriers, methods, data mappings, and bad execution order', async () => {
  const fixture = await makeAnalyzer({ 'src/CustomersController.java': JAVA, 'src/App.vue': VUE })
  try {
    const missingCarrier = goalGraph()
    missingCarrier.files[1].carriers = []
    let result = await validatePlanShape(missingCarrier, fixture.analyzer)
    assert.ok(result.errors.some(error => error.includes('role role-ui has no file carrier')))

    const missingMethod = goalGraph()
    missingMethod.files[0].methods = []
    result = await validatePlanShape(missingMethod, fixture.analyzer)
    assert.ok(result.errors.some(error => error.includes('interaction int-list has no method')))

    const unmapped = goalGraph()
    unmapped.interactions[0].dataStructures.push('ds-extra')
    unmapped.dataStructures.push({ id: 'ds-extra', name: 'Extra' })
    result = await validatePlanShape(unmapped, fixture.analyzer)
    assert.ok(result.errors.some(error => error.includes('ds-extra is not mapped')))

    const badOrder = goalGraph()
    badOrder.execution = [
      { order: 1, file: 'src/App.vue', action: 'modify' },
      { order: 2, file: 'src/CustomersController.java', action: 'modify' },
    ]
    result = await validatePlanShape(badOrder, fixture.analyzer)
    assert.ok(result.errors.some(error => error.includes('violates file dependency')))
  } finally {
    await fixture.cleanup()
  }
})
